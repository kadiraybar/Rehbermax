import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ABOUT_DESCRIPTION,
  buildFirmDetailSeo,
  buildHomeSeo,
  buildListPageSeo,
  buildStaticPageSeo,
  categoryHasPublishedFirms,
  clampSayfa,
  firmMetaDescription,
  firmTitle,
  listH1,
  listSeoText,
  parseSayfa,
} from "./seoBuild";
import type { PageSeo } from "./seoBuild";
import type { ListBreadcrumbPage } from "./seo";
import type { Company } from "./types";

const SITE = "https://rehbermax.net";

type Crumb = { "@type": string; position: number; name: string; item?: string };

function crumbs(seo: PageSeo, index = 0): Crumb[] {
  return seo.jsonLd[index]?.itemListElement as Crumb[];
}

describe("buildListPageSeo", () => {
  const prevLocation = globalThis.location;

  beforeAll(() => {
    // Node test ortamında location yok; siteUrl parametresinin tek mutlak URL
    // kaynağı olduğunu kanıtlamak için SAHTE bir origin tanımla — çıktılar
    // buna göre değil, siteUrl parametresine göre üretilmeli.
    globalThis.location = { origin: "https://yanlis-ornek.invalid" } as Location;
  });

  afterAll(() => {
    if (prevLocation) globalThis.location = prevLocation;
    else delete (globalThis as { location?: Location }).location;
  });

  it("/firmalar: lokasyonlu başlık + Ana Sayfa → Firmalar (Faz 2B)", () => {
    const seo = buildListPageSeo(SITE, { kind: "firmalar" }, 84);
    expect(seo.title).toBe("Türkiye'deki Tüm Firmalar | Rehbermax");
    expect(seo.description).toBe(
      "Türkiye genelinde 84 firmayı kategori, şehir ve ilçe filtreleriyle arayın; telefon, çalışma saatleri ve yol tarifi bilgilerine ulaşın.",
    );
    expect(seo.canonicalPath).toBe("/firmalar/");
    expect(seo.noindex).toBeUndefined();
    expect(crumbs(seo)).toEqual([
      { "@type": "ListItem", position: 1, name: "Ana Sayfa", item: `${SITE}/` },
      { "@type": "ListItem", position: 2, name: "Firmalar", item: `${SITE}/firmalar/` },
    ]);
  });

  it("/kategori/:catSlug: kategori adı + lokasyon + Kategoriler ara öğesi URL'siz (Faz 2B)", () => {
    const seo = buildListPageSeo(SITE, { kind: "kategori", name: "Kuyumculuk", slug: "kuyumculuk" }, 5);
    expect(seo.title).toBe("Kuyumculuk Firmaları | Rehbermax");
    // Kuyumculuk harita dışı → düşen açıklama: sayı parametre olarak görünür
    expect(seo.description).toBe(
      "Kuyumculuk kategorisinde 5 firma: telefon, adres, çalışma saatleri ve yol tarifi bilgileriyle.",
    );
    // Şehir genişlemesi: kategori metni tek bir ile sabitlenmez.
    expect(JSON.stringify(seo)).not.toContain("Afyonkarahisar");
    expect(seo.canonicalPath).toBe("/kategori/kuyumculuk/");
    const c = crumbs(seo);
    expect(c.map((x) => x.name)).toEqual(["Ana Sayfa", "Kategoriler", "Kuyumculuk"]);
    expect(c[1].item).toBeUndefined(); // /kategori indeks rotası yok — 404'e bağlanmaz
    expect(c[2].item).toBe(`${SITE}/kategori/kuyumculuk/`);
  });

  it("/sehir/:citySlug: şehir adı (Faz 2B)", () => {
    const seo = buildListPageSeo(SITE, { kind: "sehir", name: "Afyonkarahisar", slug: "afyonkarahisar" }, 84);
    expect(seo.title).toBe("Afyonkarahisar Firmaları | Rehbermax");
    expect(seo.description).toBe(
      "Afyonkarahisar genelinde 84 firma: kategori ve ilçelere göre filtreleyin; telefon ve yol tarifi bilgilerine kolayca ulaşın.",
    );
    expect(seo.canonicalPath).toBe("/sehir/afyonkarahisar/");
    const c = crumbs(seo);
    expect(c.map((x) => x.name)).toEqual(["Ana Sayfa", "Afyonkarahisar"]);
    expect(c[1].item).toBe(`${SITE}/sehir/afyonkarahisar/`);
  });

  it("/sehir/:citySlug/:district: slug slugify ile (İhsaniye → ihsaniye) (Faz 2B)", () => {
    const seo = buildListPageSeo(
      SITE,
      {
        kind: "ilce",
        cityName: "Afyonkarahisar",
        citySlug: "afyonkarahisar",
        districtName: "İhsaniye",
      },
      7,
    );
    expect(seo.title).toBe("Afyonkarahisar İhsaniye Firmaları | Rehbermax");
    expect(seo.description).toBe(
      "Afyonkarahisar İhsaniye bölgesinde 7 firma: telefon, adres ve çalışma saatleri bilgileriyle firmalara ulaşın.",
    );
    expect(seo.canonicalPath).toBe("/sehir/afyonkarahisar/ihsaniye/");
    const c = crumbs(seo);
    expect(c.map((x) => x.name)).toEqual(["Ana Sayfa", "Afyonkarahisar", "İhsaniye"]);
    expect(c[2].item).toBe(`${SITE}/sehir/afyonkarahisar/ihsaniye/`);
    // sahte origin asla sızmamalı — mutlak URL'ler yalnız siteUrl'den
    expect(JSON.stringify(seo)).not.toContain("yanlis-ornek.invalid");
  });

  it("siteUrl sondaki eğik çizgi normalize edilir (çift slash olmaz)", () => {
    const seo = buildListPageSeo(`${SITE}/`, { kind: "firmalar" }, 84);
    expect(crumbs(seo)[1].item).toBe(`${SITE}/firmalar/`);
  });
});

describe("buildFirmDetailSeo", () => {
  const base: Company = {
    id: "co-1",
    slug: "ornek-firma",
    name: "Örnek Firma",
    categoryId: "cat-1",
    cityId: "city-afyon",
    district: "Merkez",
    address: "Cumhuriyet Cad.",
    phone: "0272 000 00 00",
    email: "",
    website: "",
    socials: {},
    description: "Test açıklaması",
    images: [],
    hours: { weekday: "08:00 - 19:00", saturday: "Kapalı", sunday: "Kapalı" },
    published: true,
    featured: false,
    createdAt: "",
    updatedAt: "",
  };
  const category = { name: "Kuyumculuk", slug: "kuyumculuk" };
  const city = { name: "Afyonkarahisar", slug: "afyonkarahisar" };

  it("başlık/açıklama/canonical FirmDetailPage kalıbıyla aynı", () => {
    const seo = buildFirmDetailSeo(SITE, { company: base, category, city });
    // GSC hedef biçim: "Ad – İlçe, İl | Marka"
    expect(seo.title).toBe("Örnek Firma – Merkez, Afyonkarahisar | Rehbermax");
    expect(seo.description).toBe(
      "Örnek Firma — Kuyumculuk, Afyonkarahisar / Merkez. Telefon: 0272 000 00 00. Adres: Cumhuriyet Cad. Test açıklaması",
    );
    expect(seo.canonicalPath).toBe("/firma/ornek-firma/");
    expect(seo.noindex).toBeUndefined();
  });

  it("description zamana bağlı açık/kapalı bilgisi İÇERMEZ (saat verisi olsa bile)", () => {
    // weekday "08:00 - 19:00" — canlı sayfa 'Şu an açık' gösterebilir;
    // build-time açıklama asla zaman iddiası taşımamalı.
    const seo = buildFirmDetailSeo(SITE, { company: base, category, city });
    expect(seo.description).not.toMatch(/Şu an (?:açık|kapalı)/);
  });

  it("telefon yoksa telefon cümlesi de yok", () => {
    const seo = buildFirmDetailSeo(SITE, {
      company: { ...base, phone: "" },
      category,
      city,
    });
    expect(seo.description).toBe(
      "Örnek Firma — Kuyumculuk, Afyonkarahisar / Merkez. Adres: Cumhuriyet Cad. Test açıklaması",
    );
  });

  it("şehir yoksa konum yalnız ilçe (FirmDetailPage locationText kalıbı)", () => {
    const seo = buildFirmDetailSeo(SITE, { company: { ...base, district: "İhsaniye" }, category });
    expect(seo.description).toContain("Kuyumculuk, İhsaniye.");
  });

  it("JSON-LD: LocalBusiness + BreadcrumbList, ikisi de mutlak URL'li", () => {
    const seo = buildFirmDetailSeo(SITE, { company: base, category, city });
    expect(seo.jsonLd).toHaveLength(2);

    const local = seo.jsonLd[0] as Record<string, unknown>;
    expect(local["@type"]).toBeTruthy();
    expect(local.url).toBe(`${SITE}/firma/ornek-firma/`);

    const c = crumbs(seo, 1);
    expect(c.map((x) => x.name)).toEqual(["Ana sayfa", "Afyonkarahisar", "Kuyumculuk", "Örnek Firma"]);
    expect(c.map((x) => x.item)).toEqual([
      `${SITE}/`,
      `${SITE}/sehir/afyonkarahisar/`,
      `${SITE}/kategori/kuyumculuk/`,
      `${SITE}/firma/ornek-firma/`,
    ]);
  });

  it("yayımlanmamış firma → noindex, canonical ve JSON-LD yok", () => {
    const seo = buildFirmDetailSeo(SITE, { company: { ...base, published: false }, category, city });
    expect(seo.noindex).toBe(true);
    expect(seo.title).toBe("Firma bulunamadı | Rehbermax");
    expect(seo.canonicalPath).toBeUndefined();
    expect(seo.jsonLd).toEqual([]);
  });

  /* Faz C — WhatsApp/sosyal paylaşım etiketleri. */
  it("og:title 'Ad – İlçe', og:description kısa açıklama ve Rehbermax görseli", () => {
    const seo = buildFirmDetailSeo(SITE, { company: base, category, city });
    expect(seo.ogTitle).toBe("Örnek Firma – Merkez");
    expect(seo.ogDescription).toBe("Test açıklaması");
    expect(seo.ogImage?.url).toBe(`${SITE}/og/rehbermax-og-v2.jpg`);
  });

  it("Rehbermax: mutlak HTTPS, 1200×630 marka görseli ve alt metin", () => {
    const seo = buildFirmDetailSeo("https://rehbermax.net", { company: base, category, city });
    expect(seo.ogImage).toEqual({
      url: "https://rehbermax.net/og/rehbermax-og-v2.jpg",
      width: 1200,
      height: 630,
      alt: "Rehbermax — yerel firmaları keşfet, telefon ve yol tarifiyle ulaş",
      type: "image/jpeg",
    });
    expect(seo.ogImage?.url.startsWith("https://")).toBe(true);
  });

  it("açıklama boşsa og:description meta açıklamasına düşer (boş önizleme olmaz)", () => {
    const seo = buildFirmDetailSeo(SITE, {
      company: { ...base, description: "" },
      category,
      city,
    });
    expect(seo.ogDescription).toBe(
      "Örnek Firma — Kuyumculuk, Afyonkarahisar / Merkez. Telefon: 0272 000 00 00. Adres: Cumhuriyet Cad.",
    );
    expect(seo.ogTitle).toBe("Örnek Firma – Merkez");
  });

  it("uzun açıklama 160 karaktere kısaltılır ve zaman iddiası taşımaz", () => {
    const long = `${"A".repeat(120)} ${"B".repeat(120)}`;
    const seo = buildFirmDetailSeo(SITE, {
      company: { ...base, description: long },
      category,
      city,
    });
    expect(seo.ogDescription!.length).toBeLessThanOrEqual(160);
    expect(seo.ogDescription).not.toMatch(/Şu an açık|Şu an kapalı/);
  });

  it("ana sayfa/liste sayfaları da markanın paylaşım görselini taşır", () => {
    expect(buildHomeSeo("https://rehbermax.net").ogImage?.url).toBe(
      "https://rehbermax.net/og/rehbermax-og-v2.jpg",
    );
    expect(
      buildListPageSeo("https://rehbermax.net", { kind: "firmalar" }, 3).ogImage?.width,
    ).toBe(1200);
  });
});

describe("buildStaticPageSeo", () => {
  it("statik sayfa metinleri StaticPages ile birebir aynı", () => {
    expect(buildStaticPageSeo("/iletisim")).toEqual({
      title: "İletişim | Rehbermax",
      description: "Firmanızı rehbere ekletmek veya destek için bize ulaşın.",
      canonicalPath: "/iletisim/",
      jsonLd: [],
    });
    expect(buildStaticPageSeo("/hakkimizda")).toEqual({
      title: "Hakkımızda | Rehbermax",
      description: ABOUT_DESCRIPTION,
      canonicalPath: "/hakkimizda/",
      jsonLd: [],
    });
    expect(buildStaticPageSeo("/kvkk")).toEqual({
      title: "KVKK Aydınlatma Metni | Rehbermax",
      canonicalPath: "/kvkk/",
      jsonLd: [],
    });
    expect(buildStaticPageSeo("/kullanim-kosullari")).toEqual({
      title: "Kullanım Koşulları | Rehbermax",
      canonicalPath: "/kullanim-kosullari/",
      jsonLd: [],
    });
    // /fiyatlar — Fiyatlar sayfası da statik SEO katmanında (indexable, noindex değil)
    expect(buildStaticPageSeo("/fiyatlar")).toEqual({
      title: "Fiyatlar | Rehbermax",
      description:
        "Üyelik paketleri ve fiyatları: Normal Paket, Öne Çıkan Paket ve işletmenize özel web sitesi içeren Web Sitesi Paketi.",
      canonicalPath: "/fiyatlar/",
      jsonLd: [],
    });
  });

  it("bilinmeyen yol (noindex utility sayfaları dahil) null döner", () => {
    expect(buildStaticPageSeo("/giris")).toBeNull();
    expect(buildStaticPageSeo("/")).toBeNull(); // ana sayfa buildHomeSeo ile üretilir
    expect(buildStaticPageSeo("/bilinmeyen")).toBeNull();
  });
});

describe("buildHomeSeo", () => {
  it("ana sayfa başlığı/açıklaması HomePage ile aynı; canonical /", () => {
    const seo = buildHomeSeo(SITE);
    expect(seo.title).toBe("Rehbermax | Türkiye'nin Dijital Firma Rehberi");
    expect(seo.description).toBe(
      "Şehir, ilçe ve kategori seçerek Türkiye'nin her yerindeki işletmeleri bulun. Rehbermax her firma için telefon, adres, çalışma saatleri ve yol tarifini tek sayfada toplar; aracıya gerek kalmadan doğrudan iletişim kurarsınız.",
    );
    expect(seo.canonicalPath).toBe("/");
    expect(seo.noindex).toBeUndefined();
  });

  it("WebSite JSON-LD url ve SearchAction siteUrl parametresinden üretilir", () => {
    const seo = buildHomeSeo(SITE);
    const web = seo.jsonLd[0] as {
      url: string;
      potentialAction: { target: { urlTemplate: string } };
    };
    expect(web.url).toBe(SITE);
    expect(web.potentialAction.target.urlTemplate).toBe(`${SITE}/firmalar?q={search_term_string}`);
  });
});

describe("tek marka (Rehbermax)", () => {
  const MAX = "https://rehbermax.net";

  it("Rehbermax adresinde başlık ve JSON-LD adı Rehbermax olur", () => {
    expect(buildListPageSeo(MAX, { kind: "firmalar" }, 10).title).toBe(
      "Türkiye'deki Tüm Firmalar | Rehbermax",
    );
    expect(buildStaticPageSeo("/hakkimizda", MAX)?.title).toBe("Hakkımızda | Rehbermax");
    const home = buildHomeSeo(MAX);
    expect(home.title).toBe("Rehbermax | Türkiye'nin Dijital Firma Rehberi");
    expect(home.description).toBe(
      "Şehir, ilçe ve kategori seçerek Türkiye'nin her yerindeki işletmeleri bulun. Rehbermax her firma için telefon, adres, çalışma saatleri ve yol tarifini tek sayfada toplar; aracıya gerek kalmadan doğrudan iletişim kurarsınız.",
    );
    expect((home.jsonLd[0] as { name: string }).name).toBe("Rehbermax");
  });

  it("farklı bir host veya siteUrl markayı değiştirmez", () => {
    expect(buildListPageSeo("https://rehbermax.netlify.app", { kind: "firmalar" }, 10).title).toBe(
      "Türkiye'deki Tüm Firmalar | Rehbermax",
    );
    expect(buildHomeSeo("https://yanlis-ornek.invalid").title).toBe(
      "Rehbermax | Türkiye'nin Dijital Firma Rehberi",
    );
  });
});

describe("DOM'suz ortam", () => {
  it("hiçbir üretici location/window/document'e bakmaz (Node'da mutlak URL üretir)", () => {
    // Bu describe boyunca location TANIMLI DEĞİL — çıktılar yine de siteUrl
    // parametresiyle mutlak üretiliyorsa katman bağımsızdır.
    const seo = buildListPageSeo(SITE, { kind: "firmalar" }, 84);
    expect(crumbs(seo)[1].item).toBe(`${SITE}/firmalar/`);
    expect(typeof document).toBe("undefined");
    expect(typeof window).toBe("undefined");
  });
});

describe("categoryHasPublishedFirms (Faz 1)", () => {
  it("yalnız yayın=true firmayı sayar; başka kategori sayılmaz", () => {
    expect(categoryHasPublishedFirms([], "cat-1")).toBe(false);
    expect(categoryHasPublishedFirms([{ published: false, categoryId: "cat-1" }], "cat-1")).toBe(false);
    expect(categoryHasPublishedFirms([{ published: true, categoryId: "cat-1" }], "cat-1")).toBe(true);
    // Yayınlanmamış firma + başka kategori → yine false
    expect(categoryHasPublishedFirms([{ published: false, categoryId: "cat-2" }], "cat-1")).toBe(false);
    expect(categoryHasPublishedFirms([{ published: true, categoryId: "cat-2" }], "cat-1")).toBe(false);
    // Karışık liste: tek yayın yeterli
    expect(
      categoryHasPublishedFirms(
        [
          { published: false, categoryId: "cat-1" },
          { published: true, categoryId: "cat-1" },
        ],
        "cat-1",
      ),
    ).toBe(true);
  });
});

describe("Faz 2B: 15 indekslenebilir liste sayfası metinleri", () => {
  // Canlı veriyle birebir (Faz 2A sayımı): 84 firma; 11 kategori + 1 şehir + 2 ilçe.
  const SITES: Array<{ page: ListBreadcrumbPage; count: number }> = [
    { page: { kind: "firmalar" }, count: 84 },
    { page: { kind: "kategori", name: "Eczaneler", slug: "eczaneler" }, count: 19 },
    { page: { kind: "kategori", name: "Oto Tamir ve Servis", slug: "oto-tamir-ve-servis" }, count: 20 },
    { page: { kind: "kategori", name: "Fast Food", slug: "fast-food" }, count: 18 },
    { page: { kind: "kategori", name: "Kasaplar", slug: "kasaplar" }, count: 17 },
    { page: { kind: "kategori", name: "Emlak Ofisleri", slug: "emlak-ofisleri" }, count: 3 },
    { page: { kind: "kategori", name: "Nakliye ve Lojistik", slug: "nakliye-ve-lojistik" }, count: 2 },
    { page: { kind: "kategori", name: "Oto Kaporta ve Boya", slug: "oto-kaporta-ve-boya" }, count: 1 },
    { page: { kind: "kategori", name: "Manavlar", slug: "manavlar" }, count: 1 },
    { page: { kind: "kategori", name: "Tur ve Gezi Organizasyonları", slug: "tur-ve-gezi-organizasyonlari" }, count: 1 },
    { page: { kind: "kategori", name: "Restoranlar", slug: "restoranlar" }, count: 1 },
    { page: { kind: "kategori", name: "Güzellik Merkezleri", slug: "guzellik-merkezleri" }, count: 1 },
    { page: { kind: "sehir", name: "Afyonkarahisar", slug: "afyonkarahisar" }, count: 84 },
    { page: { kind: "ilce", cityName: "Afyonkarahisar", citySlug: "afyonkarahisar", districtName: "Merkez" }, count: 83 },
    { page: { kind: "ilce", cityName: "Afyonkarahisar", citySlug: "afyonkarahisar", districtName: "Sandıklı" }, count: 1 },
  ];

  it("15 description'ın tamamı tekil (şablon tekrarı yok)", () => {
    const descs = SITES.map(({ page, count }) => listSeoText(page, count).description);
    expect(descs).toHaveLength(15);
    expect(new Set(descs).size).toBe(15);
  });

  it("15 title'ın tamamı 60 karakter altında", () => {
    for (const { page, count } of SITES) {
      const { title } = listSeoText(page, count);
      expect(title.length, `${title} (${title.length})`).toBeLessThanOrEqual(60);
    }
    // Kategori başlığı şehirden bağımsızdır (şehir genişlemesi).
    expect(listSeoText({ kind: "kategori", name: "Tur ve Gezi Organizasyonları", slug: "tur-ve-gezi-organizasyonlari" }, 1).title).toBe(
      "Tur ve Gezi Organizasyonları Firmaları | Rehbermax",
    );
    expect(listSeoText({ kind: "kategori", name: "Spor ve Fitness Merkezleri ve Kursları", slug: "spor-ve-fitness" }, 1).title).toBe(
      "Spor ve Fitness Merkezleri ve Kursları Firmaları | Rehbermax",
    );
  });

  it("sayılar description'da görünür ve parametreden gelir", () => {
    expect(
      listSeoText({ kind: "kategori", name: "Eczaneler", slug: "eczaneler" }, 19).description,
    ).toContain("19 eczane");
    expect(
      listSeoText({ kind: "sehir", name: "Afyonkarahisar", slug: "afyonkarahisar" }, 84).description,
    ).toContain("84 firma");
    // Aynı sayfa farklı sayıyla farklı metin üretir (sayı sabit değil)
    expect(listSeoText({ kind: "sehir", name: "Afyonkarahisar", slug: "afyonkarahisar" }, 85).description).toContain("85 firma");
  });

  it("oto-tamir açıklaması adres iddiası İÇERMEZ (20 firmada 1'siz adres)", () => {
    const { description } = listSeoText(
      { kind: "kategori", name: "Oto Tamir ve Servis", slug: "oto-tamir-ve-servis" },
      20,
    );
    expect(description).not.toContain("adres");
    expect(description).toContain("20 oto tamir");
    expect(description).toContain("telefon");
    expect(description).toContain("yol tarifi");
  });

  it("tek firmalı sayfalarda abartılı/yanıltıcı ifade yok", () => {
    const singles = SITES.filter((s) => s.count === 1).map(
      ({ page, count }) => listSeoText(page, count).description,
    );
    expect(singles.length).toBeGreaterThanOrEqual(6);
    for (const d of singles) {
      expect(d).not.toMatch(/en güvenilir|en büyük|nöbetçi|7\/24|ücretsiz|her zaman/);
    }
  });
});

describe("firmTitle — GSC hedef biçimi", () => {
  const firm = { name: "Halkbank Ovacık Şubesi", district: "Keçiören" };

  it("ilçe + il → 'Ad – İlçe, İl | Marka'", () => {
    expect(firmTitle(firm, "Ankara", "Rehbermax")).toBe(
      "Halkbank Ovacık Şubesi – Keçiören, Ankara | Rehbermax",
    );
  });

  it("il var ama ilçe doğrulanmamışsa konum hiç yazılmaz (uydurma konum yok)", () => {
    expect(firmTitle({ name: "Örnek Ltd", district: "" }, "Ankara", "Rehbermax")).toBe(
      "Örnek Ltd | Rehbermax",
    );
    expect(firmTitle({ name: "Örnek Ltd", district: "   " }, undefined, "Rehbermax")).toBe(
      "Örnek Ltd | Rehbermax",
    );
  });

  it("ilçe var il yok → yalnız ilçe", () => {
    expect(firmTitle(firm, undefined, "Rehbermax")).toBe(
      "Halkbank Ovacık Şubesi – Keçiören | Rehbermax",
    );
  });

  it("buildFirmDetailSeo başlığı da bu fonksiyondan gelir (tek kaynak)", () => {
    const company: Company = {
      id: "c-x",
      slug: "halkbank-ovacik",
      name: firm.name,
      categoryId: "cat-1",
      cityId: "city-1",
      district: firm.district,
      address: "Ovacık Mah.",
      phone: "0312 000 00 00",
      socials: {},
      description: "",
      images: [],
      hours: { weekday: "", saturday: "", sunday: "" },
      published: true,
      featured: false,
      createdAt: "",
      updatedAt: "",
    };
    const seo = buildFirmDetailSeo(SITE, {
      company,
      city: { name: "Ankara", slug: "ankara" },
    });
    expect(seo.title).toBe(firmTitle(company, "Ankara", "Rehbermax"));
  });
});

describe("firmMetaDescription — adres/telefon önceliği", () => {
  const base = {
    name: "Örnek Firma",
    phone: "0272 000 00 00",
    district: "Merkez",
    address: "Cumhuriyet Cad.",
    description: "Test açıklaması",
  };

  it("adres 'Adres:' etiketiyle ve telefondan sonra gelir (NAP sırası)", () => {
    const d = firmMetaDescription(base, "Kuyumculuk", "Afyonkarahisar");
    expect(d).toBe(
      "Örnek Firma — Kuyumculuk, Afyonkarahisar / Merkez. Telefon: 0272 000 00 00. Adres: Cumhuriyet Cad. Test açıklaması",
    );
    expect(d.indexOf("Telefon:")).toBeLessThan(d.indexOf("Adres:"));
  });

  it("adres yoksa 'Adres:' cümlesi hiç yazılmaz (virgül artığı olmaz)", () => {
    const d = firmMetaDescription({ ...base, address: "" }, "Kuyumculuk", "Ankara");
    expect(d).not.toContain("Adres:");
    expect(d).not.toContain(", .");
  });

  it("aşırı uzun veride kırpma SONDAN gelir: telefon ve adres korunur", () => {
    const d = firmMetaDescription(
      { ...base, address: `Uzun adres ${"A".repeat(120)}`, description: "B".repeat(120) },
      "Kuyumculuk",
      "Afyonkarahisar",
    );
    expect(d.length).toBeLessThanOrEqual(160);
    expect(d).toContain("Telefon: 0272 000 00 00.");
    expect(d).toContain("Adres:");
    expect(d).not.toContain("BBBB"); // en düşük öncelik (açıklama) kırpılır
  });
});

describe("listH1 — FirmsPage H1 kalıbı (prerender/runtime çakışmaz)", () => {
  it("dört liste türü de sayfadaki H1 metniyle aynı", () => {
    expect(listH1({ kind: "firmalar" })).toBe("Tüm Firmalar");
    expect(listH1({ kind: "kategori", name: "Kuyumculuk", slug: "kuyumculuk" })).toBe(
      "Kuyumculuk — Firmalar",
    );
    expect(listH1({ kind: "sehir", name: "Ankara", slug: "ankara" })).toBe("Ankara Firmaları");
    expect(
      listH1({ kind: "ilce", cityName: "Ankara", citySlug: "ankara", districtName: "Keçiören" }),
    ).toBe("Ankara / Keçiören Firmaları");
  });
});

describe("statik gövde (ilk HTML içeriği)", () => {
  const company: Company = {
    id: "c-1",
    slug: "ornek-firma",
    name: "Örnek Firma <script>",
    categoryId: "cat-1",
    cityId: "city-1",
    district: "Merkez",
    address: "Cumhuriyet Cad.",
    phone: "0272 000 00 00",
    socials: {},
    description: "Açıklama metni",
    images: [],
    hours: { weekday: "", saturday: "", sunday: "" },
    published: true,
    featured: false,
    createdAt: "",
    updatedAt: "",
  };

  it("firma sayfası: seo-static bloğu, H1, künye ve il/kategori bağlantıları", () => {
    const seo = buildFirmDetailSeo(SITE, {
      company,
      category: { name: "Kuyumculuk", slug: "kuyumculuk" },
      city: { name: "Afyonkarahisar", slug: "afyonkarahisar" },
    });
    const body = seo.bodyHtml!;
    expect(body).toContain('id="seo-static"');
    expect(body).toContain("<h1>Örnek Firma &lt;script&gt;</h1>"); // kaçışlı
    expect(body).not.toContain("<script>");
    expect(body).toContain("Kuyumculuk");
    expect(body).toContain("Cumhuriyet Cad.");
    expect(body).toContain("Afyonkarahisar / Merkez");
    expect(body).toContain("Telefon: 0272 000 00 00");
    expect(body).toContain('href="/sehir/afyonkarahisar/"');
    expect(body).toContain('href="/kategori/kuyumculuk/"');
  });

  it("yayımlanmamış firmada gövde bloğu yok (noindex sayfaya içerik gömülmez)", () => {
    const seo = buildFirmDetailSeo(SITE, { company: { ...company, published: false } });
    expect(seo.bodyHtml).toBeUndefined();
  });

  it("liste sayfası: H1 + açıklama + firma profili bağlantıları (seoPath biçiminde)", () => {
    const firms = [
      { slug: "alpha", name: "Alpha" },
      { slug: "beta", name: "Beta" },
    ];
    const seo = buildListPageSeo(SITE, { kind: "sehir", name: "Ankara", slug: "ankara" }, 2, firms);
    const body = seo.bodyHtml!;
    expect(body).toContain("<h1>Ankara Firmaları</h1>");
    expect(body).toContain('href="/firma/alpha/"');
    expect(body).toContain('href="/firma/beta/"');
    expect(body).toContain(">Alpha</a>");
  });

  it("liste gövdesi 60 firma bağlantısında sınırlıdır (sayfa ağırlığı)", () => {
    const firms = Array.from({ length: 75 }, (_, i) => ({ slug: `f-${i}`, name: `F ${i}` }));
    const seo = buildListPageSeo(SITE, { kind: "firmalar" }, 75, firms);
    const links = seo.bodyHtml!.match(/\/firma\//g) ?? [];
    expect(links).toHaveLength(60);
  });

  it("firma adı HTML kaçışlı yazılır (bozuk veri sayfayı kirletmez)", () => {
    const seo = buildListPageSeo(
      SITE,
      { kind: "firmalar" },
      1,
      [{ slug: "x", name: 'X</a><img src=x onerror=1>' }],
    );
    expect(seo.bodyHtml).not.toContain("<img");
    expect(seo.bodyHtml).toContain("&lt;/a&gt;");
  });
});

describe("statik sayfalama (?sayfa=N) — Google keşif bağlantıları", () => {
  it("60 ve altında firmaya sayfalama linki eklenmez (tümü zaten bağlı)", () => {
    const firms = Array.from({ length: 60 }, (_, i) => ({ slug: `f-${i}`, name: `F ${i}` }));
    const seo = buildListPageSeo(SITE, { kind: "sehir", name: "Ankara", slug: "ankara" }, 60, firms);
    expect(seo.bodyHtml).not.toContain("?sayfa=");
    expect(seo.bodyHtml).not.toContain("seo-pages");
  });

  it("60 üstü listeye 2..K gerçek <a href> bağlantıları eklenir, mevcut 60 link korunur", () => {
    const firms = Array.from({ length: 75 }, (_, i) => ({ slug: `f-${i}`, name: `F ${i}` }));
    const seo = buildListPageSeo(SITE, { kind: "firmalar" }, 75, firms);
    const body = seo.bodyHtml!;
    // 75 firma → ceil(75/30) = 3 sayfa → bağlantılar 2 ve 3
    expect(body).toContain('href="/firmalar/?sayfa=2"');
    expect(body).toContain('href="/firmalar/?sayfa=3"');
    expect(body).not.toContain("sayfa=4");
    expect(body).toContain('class="seo-pages"');
    expect(body).toContain('aria-label="Sayfa bağlantıları"');
    // Doğrudan firma bağlantıları hâlâ ilk 60
    const firmLinks = body.match(/\/firma\//g) ?? [];
    expect(firmLinks).toHaveLength(60);
  });

  it("büyük listede K doğru hesaplanır (3140 firma → 105 sayfa, son sayfa dahil)", () => {
    const seo = buildListPageSeo(SITE, { kind: "sehir", name: "İstanbul", slug: "istanbul" }, 3140, []);
    const body = seo.bodyHtml!;
    expect(body).toContain('href="/sehir/istanbul/?sayfa=105"');
    expect(body).not.toContain("sayfa=106");
  });

  it("parseSayfa geçersiz/tanımsız değerleri 1'e çevirir", () => {
    expect(parseSayfa(null)).toBe(1);
    expect(parseSayfa("")).toBe(1);
    expect(parseSayfa("abc")).toBe(1);
    expect(parseSayfa("0")).toBe(1);
    expect(parseSayfa("-3")).toBe(1);
    expect(parseSayfa("2.5")).toBe(1);
    expect(parseSayfa("2")).toBe(2);
    expect(parseSayfa("105")).toBe(105);
  });
});

describe("clampSayfa — geçersiz sayfa kapsamı", () => {
  it("liste dışı tam sayı sayfa 1'e döner (toplamı aşan)", () => {
    expect(clampSayfa(999, 821)).toBe(1); // 821 sayfalık listede 999
    expect(clampSayfa(822, 24616 / 30)).toBe(1);
    expect(clampSayfa(2, 0)).toBe(1); // boş liste
    expect(clampSayfa(5, 30)).toBe(1); // tek sayfalık liste
  });
  it("geçerli aralıkta sayfa korunur", () => {
    expect(clampSayfa(1, 821)).toBe(1);
    expect(clampSayfa(821, 821 * 30)).toBe(821);
    expect(clampSayfa(2, 31)).toBe(2); // 31 firma → 2 sayfa
    expect(clampSayfa(3, 90)).toBe(3); // 90 firma → 3 sayfa
  });
});
