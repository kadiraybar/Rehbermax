/*
 * PERFORMANS ÖLÇÜMÜ — istemci tarafı (eski mimari) maliyeti.
 *
 * Eski kamu yolu: tüm firma tablosu belleğe alınır, listCompanies() her
 * filtrede N satırı tarar + searchScore ile puanlar + sıralar. Bu betik
 * 5.000 / 20.000 / 50.000 satırlık sentetik veriyle o maliyeti ölçer.
 *
 * Çalıştırma: npx vite-node scripts/perf-bench.ts
 * NOT: Bu bir SİMÜLASYONDUR (sentetik satırlar); ağ süresi içermez.
 */

import { seedDB } from "../src/data/seed";
import { listCompanies, setDB } from "../src/lib/repo";
import type { Company, DB } from "../src/lib/types";

const SIZES = [1_000, 5_000, 20_000, 50_000];
const CATEGORIES = ["Kuafor", "Berber", "Restoran", "Kafe", "Oto Servis", "Emlak"];
const CITIES = ["Afyonkarahisar", "Istanbul", "Ankara", "Izmir", "Bursa"];
const NAMES = ["Ayse", "Mehmet", "Yildiz", "Gunes", "Inci", "Kardelen", "Ege", "Marmara"];

function syntheticCompanies(count: number): Company[] {
  const rows: Company[] = [];
  for (let i = 0; i < count; i++) {
    const category = CATEGORIES[i % CATEGORIES.length];
    const city = CITIES[i % CITIES.length];
    rows.push({
      id: `c-${i}`,
      name: `${category} ${NAMES[i % NAMES.length]} ${i}`,
      slug: `${category.toLowerCase()}-${i}`,
      categoryId: `kat-${i % CATEGORIES.length}`,
      cityId: `il-${i % CITIES.length}`,
      district: `Ilce ${i % 12}`,
      address: `Ornek Mahalle No ${i}`,
      phone: `0555 ${String(1000000 + i).slice(0, 7)}`,
      socials: {},
      description: `${city} bolgesinde ${category} hizmeti. ${i} numarali kayit.`.repeat(2),
      images: [],
      hours: { weekday: "09:00 - 19:00", saturday: "10:00 - 18:00", sunday: "" },
      featured: i % 17 === 0,
      published: true,
      latitude: 38.7 + (i % 100) / 1000,
      longitude: 30.5 + (i % 100) / 1000,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
  }
  return rows;
}

function dbWith(companies: Company[]): DB {
  const base = seedDB();
  return { ...base, companies };
}

function timeIt(fn: () => void, runs = 3): number {
  // Isınma (JIT) turu; ölçüme katılmaz.
  fn();
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

console.log("SİMÜLASYON — istemci tarafı eski yol (tüm tablo bellekte)");
console.log("satır | yerleşim(ms) | ilk liste(ms) | arama 'kuafor'(ms) | şehir filtresi(ms)");
for (const size of SIZES) {
  const companies = syntheticCompanies(size);
  const placeStart = performance.now();
  setDB(dbWith(companies));
  const first = listCompanies();
  const placeMs = performance.now() - placeStart;

  const firstListMs = timeIt(() => {
    listCompanies({ citySlug: "afyonkarahisar", district: "Ilce 0" });
  });
  const searchMs = timeIt(() => {
    listCompanies({ q: "kuafor" });
  });
  const cityMs = timeIt(() => {
    listCompanies({ citySlug: "istanbul" });
  });

  console.log(
    [
      String(size).padStart(5),
      placeMs.toFixed(1).padStart(12),
      firstListMs.toFixed(1).padStart(13),
      searchMs.toFixed(1).padStart(20),
      cityMs.toFixed(1).padStart(19),
    ].join(" | "),
  );
  void first;
}
