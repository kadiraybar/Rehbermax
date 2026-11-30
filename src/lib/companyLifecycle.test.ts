import { describe, expect, it } from "vitest";
import {
  companyDeletionImpact,
  createCompany,
  createSale,
  deleteCompany,
  getCompanyById,
  getDB,
  listCategories,
  listCities,
  listCompanies,
  listSales,
  resetDB,
  setCompanyArchived,
  setCompanyPublished,
  updateCompany,
} from "./repo";
import type { Actor } from "./types";
import type { CompanyDraft } from "./repo";

const admin: Actor = { userId: "admin-lifecycle", role: "admin" };
const rep: Actor = { userId: "rep-lifecycle", role: "temsilci", repId: "rep-1" };

let seq = 0;
function draft(): CompanyDraft {
  const category = listCategories()[0];
  const city = listCities()[0];
  seq += 1;
  return {
    name: `Yaşam Döngüsü Test ${seq}`,
    categoryId: category.id,
    cityId: city.id,
    district: city.districts[0] ?? "Merkez",
    address: "Test Mah.",
    phone: `0555 000 00 ${String(seq).padStart(2, "0")}`,
    description: "arşiv/silme testi",
    published: false,
  };
}

describe("firma arşivleme", () => {
  it("firmayı yayından çıkarır, varsayılan listeden gizler ve geri alınabilir", async () => {
    resetDB();
    const company = createCompany(draft(), admin);

    await setCompanyArchived(company.id, true, admin);

    expect(company.archivedAt).toBeTruthy();
    expect(company.published).toBe(false);
    expect(listCompanies().some((c) => c.id === company.id)).toBe(false);
    expect(listCompanies({ includeUnpublished: true }).some((c) => c.id === company.id)).toBe(
      true,
    );

    // Arşivli firma doğrudan yayına alınamaz.
    await expect(setCompanyPublished(company.id, true, admin)).rejects.toThrow(
      /arşivlenmiş firma/i,
    );
    expect(() => updateCompany(company.id, { published: true }, admin)).toThrow(
      /arşivlenmiş firma/i,
    );

    await setCompanyArchived(company.id, false, admin);
    expect(company.archivedAt).toBeUndefined();
    expect(company.published).toBe(false); // arşivden çıkmak otomatik yayınlamaz
    expect(listCompanies({ includeUnpublished: true }).some((c) => c.id === company.id)).toBe(
      true,
    );
  });

  it("satış kaydını silmez; arşivleme finansal geçmişe dokunmaz", async () => {
    resetDB();
    const company = createCompany(draft(), admin);
    const sale = createSale({ companyId: company.id, channel: "dogrudan" }, admin);

    await setCompanyArchived(company.id, true, admin);

    expect(listSales(admin).some((s) => s.id === sale.id)).toBe(true);
    expect(getCompanyById(company.id)?.archivedAt).toBeTruthy();
  });

  it("temsilci arşivleyemez (backend yetkisi)", async () => {
    resetDB();
    const company = createCompany(draft(), admin);
    await expect(setCompanyArchived(company.id, true, rep)).rejects.toThrow();
    expect(company.archivedAt).toBeUndefined();
  });
});

describe("kalıcı silme koruması", () => {
  it("finansal kaydı olan firmayı silmez, impact engelini raporlar", async () => {
    resetDB();
    const company = createCompany(draft(), admin);
    createSale({ companyId: company.id, channel: "dogrudan" }, admin);

    const impact = companyDeletionImpact(company.id);
    expect(impact.canDelete).toBe(false);
    expect(impact.financial).toBe(true);
    expect(impact.blockers.join(" ")).toMatch(/satış/i);

    await expect(deleteCompany(company.id, admin)).rejects.toThrow(/silinemez/i);
    expect(getCompanyById(company.id)).toBeDefined();
  });

  it("ilişkili kaydı olmayan firmayı siler", async () => {
    resetDB();
    const company = createCompany(draft(), admin);
    expect(companyDeletionImpact(company.id).canDelete).toBe(true);

    await deleteCompany(company.id, admin);
    expect(getCompanyById(company.id)).toBeUndefined();
  });

  it("yalnız etkileşim kaydı varsa siler; sayaç/bildirim firma ile birlikte gider", async () => {
    resetDB();
    const company = createCompany(draft(), admin);
    const db = getDB();
    db.engagementCounters = [
      { companyId: company.id, kind: "profil", count: 3, updatedAt: new Date().toISOString() },
    ];
    db.engagementNotifications = [
      {
        id: "eng-bildirim-1",
        companyId: company.id,
        kind: "profil",
        count: 3,
        threshold: 3,
        tier: 1,
        createdAt: new Date().toISOString(),
      },
    ];

    const impact = companyDeletionImpact(company.id);
    expect(impact.financial).toBe(false);
    expect(impact.canDelete).toBe(true);

    await deleteCompany(company.id, admin);
    expect(getCompanyById(company.id)).toBeUndefined();
    expect((db.engagementCounters ?? []).some((c) => c.companyId === company.id)).toBe(false);
    expect((db.engagementNotifications ?? []).some((n) => n.companyId === company.id)).toBe(
      false,
    );
  });

  it("temsilci kalıcı silemez (backend yetkisi)", async () => {
    resetDB();
    const company = createCompany(draft(), admin);
    await expect(deleteCompany(company.id, rep)).rejects.toThrow();
    expect(getCompanyById(company.id)).toBeDefined();
  });
});
