#!/usr/bin/env node
/**
 * REHBERMAX VERİ KALİTESİ DENETİMİ — SALT OKUNUR
 * ------------------------------------------------
 * Bu betik üretim veritabanına YAZMAZ. Yalnız GET istekleri ile veriyi okur
 * ve `reports/data-quality/` altına rapor + önizleme çıktıları üretir.
 *
 * Kullanım:
 *   node --env-file=.env scripts/data-quality-audit.mjs
 *   node scripts/data-quality-audit.mjs --snapshot /tmp/rehbermax-audit
 *
 * Not: Node 22+ (tercihen 26) TypeScript tip sıyırmayı destekler; bu yüzden
 * mevcut `trDistricts.ts` ve `companyContent.ts` doğrudan import edilir.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TR_ILCELERI } from "../src/data/trDistricts.ts";
import { buildCompanyContent, contentSimilarity } from "../src/lib/companyContent.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "reports/data-quality");
const SNAPSHOT = process.argv.includes("--snapshot")
  ? process.argv[process.argv.indexOf("--snapshot") + 1]
  : null;

/* =========================================================
   YARDIMCILAR
   ========================================================= */

function fold(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşü]/g, (ch) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" })[ch] ?? ch)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function digits(value) {
  return String(value ?? "").replace(/\D/g, "");
}

function median(values) {
  const sorted = [...values].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function haversineKm(a, b) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function writeCsv(file, headers, rows) {
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) lines.push(headers.map((h) => csvCell(row[h])).join(","));
  fs.writeFileSync(path.join(OUT, file), `\uFEFF${lines.join("\n")}\n`, "utf8");
}

function writeJson(file, value) {
  fs.writeFileSync(path.join(OUT, file), `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function mdText(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\n+/g, " ");
}

function mdTable(headers, rows) {
  const lines = [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(mdText).join(" | ")} |`),
  ];
  return lines.join("\n");
}

function sqlLiteral(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") return String(value);
  return `'${String(value).replace(/'/g, "''")}'`;
}

function fmtDate() {
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Istanbul",
  }).format(new Date());
}

/* =========================================================
   VERİ OKUMA (SALT OKUNUR)
   ========================================================= */

const envUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const envKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

async function fetchAll(table, select, order = "id.asc") {
  const out = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const response = await fetch(
      `${envUrl}/rest/v1/${table}?select=${encodeURIComponent(select)}&order=${encodeURIComponent(order)}`,
      {
        headers: {
          apikey: envKey,
          Authorization: `Bearer ${envKey}`,
          Range: `${from}-${from + size - 1}`,
        },
      },
    );
    if (!response.ok) {
      throw new Error(`${table} okunamadı (${response.status}): ${await response.text()}`);
    }
    const rows = await response.json();
    out.push(...rows);
    if (rows.length < size) break;
  }
  return out;
}

async function loadData() {
  if (SNAPSHOT) {
    const read = (name) => JSON.parse(fs.readFileSync(path.join(SNAPSHOT, name), "utf8"));
    return {
      categories: read("categories.json"),
      cities: read("cities.json"),
      companies: read("companies.json"),
      counters: read("counters.json"),
      source: `yerel anlık görüntü (${SNAPSHOT})`,
    };
  }
  if (!envUrl || !envKey) {
    throw new Error(
      "SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY (veya VITE_SUPABASE_*) tanımlı değil. `.env` ile çalıştırın.",
    );
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.warn(
      "UYARI: service_role anahtarı yok; anon anahtarla yalnız yayındaki firmalar okunur.",
    );
  }
  const [categories, cities, companies, counters] = await Promise.all([
    fetchAll("categories", "id,name,slug,icon"),
    fetchAll("cities", "id,name,slug"),
    fetchAll(
      "companies",
      "id,name,slug,category_id,city_id,district,address,phone,email,website,socials,description,description_source,services,hours,latitude,longitude,published,featured,created_at,updated_at",
    ),
    fetchAll("company_engagement_counters", "company_id,kind,count", "company_id.asc,kind.asc"),
  ]);
  return {
    categories,
    cities,
    companies,
    counters,
    source: "canlı Supabase (salt okunur REST)",
  };
}

/* =========================================================
   RESMÎ İL / İLÇE HARİTALARI
   ========================================================= */

const DISTRICT_BY_CITY = new Map();
const CITY_BY_KEY = new Map();
for (const [province, districts] of Object.entries(TR_ILCELERI)) {
  const cityKey = fold(province);
  CITY_BY_KEY.set(cityKey, province);
  DISTRICT_BY_CITY.set(cityKey, new Map(districts.map((district) => [fold(district), district])));
}

// Yaygın eski/yazım varyantları (yalnız adres sonundaki il eşleşmesi için).
const CITY_ALIASES = new Map([
  ["afyon", "Afyonkarahisar"],
  ["antep", "Gaziantep"],
  ["urfa", "Şanlıurfa"],
  ["maras", "Kahramanmaraş"],
  ["icel", "Mersin"],
]);
for (const [alias, city] of CITY_ALIASES) CITY_BY_KEY.set(alias, city);

function officialCityFor(cityName) {
  return CITY_BY_KEY.get(fold(cityName)) ?? cityName;
}

function officialDistrictsFor(cityName) {
  return DISTRICT_BY_CITY.get(fold(officialCityFor(cityName))) ?? new Map();
}

/**
 * Adresin sonundaki "İlçe/İl" ekini ayıklar.
 * Örn: "... 06280 Keçiören/Ankara" → { city: "Ankara", district: "Keçiören" }
 *      "... 15200 Burdur Merkez/Burdur" → { city: "Burdur", district: "Merkez" }
 * Adres sonunda tanınan bir il yoksa il/ilçe çıkarılmaz (yanlış pozitif olmasın).
 */
function parseAddressLocality(address, companyCityName) {
  const text = String(address ?? "").trim();
  if (!text) return { city: "", district: "", hasLocalitySuffix: false };
  const slash = text.lastIndexOf("/");
  if (slash < 0) return { city: "", district: "", hasLocalitySuffix: false };
  const right = text.slice(slash + 1).trim();
  const rightKey = fold(right).split(" ")[0] ?? "";
  const official = CITY_BY_KEY.get(rightKey) ?? CITY_BY_KEY.get(fold(right));
  if (!official) return { city: "", district: "", hasLocalitySuffix: false };

  let left = text.slice(0, slash).trim();
  const segments = left.split(",");
  let last = (segments[segments.length - 1] ?? "")
    .replace(/\b\d{5}\b/g, " ")
    .replace(/\bpk\s*:?\s*\d*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  // "Burdur Merkez", "Erzurum Merkez" gibi baştaki il adını at.
  const cityFold = fold(companyCityName);
  const lastTokens = last.split(/\s+/).filter(Boolean);
  if (lastTokens.length > 1 && fold(lastTokens[0]) === cityFold) {
    last = lastTokens.slice(1).join(" ");
  }
  // Parantezli ekleri ("Kemer (Gülpınar)") ayır; ana ad kalsın.
  last = last.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
  return {
    city: official,
    district: last,
    hasLocalitySuffix: Boolean(last),
  };
}

/* =========================================================
   KATEGORİ / ADRES BENZERLİĞİ
   ========================================================= */

const ADDRESS_STOP = new Set(
  "mah mahallesi mahalesi mh cad caddesi cd sok sokak sk sokagi bul bulvari blv no ic kapi daire kat d blok apt apartman sitesi".split(
    " ",
  ),
);

const NEIGHBORHOOD_REJECT =
  /\b(tower|plaza|avm|is merkezi|han|pasaj|blok|site|salon|restoran|magaza|otel|mah|cad|caddesi|sok|sokak|sokagi|bul|bulvari|bl|blv|no|kat|daire|ic|kapi)\b/;

/**
 * Adresin açık "Mah." eki yoksa virgülle ayrılmış parçalardan mahalle adını
 * güvenli biçimde çıkarır (cadde/sokak parçasından hemen önceki parça).
 * Emin olunmayan durumda boş döner; mahalle uydurulmaz.
 */
function extractNeighborhood(address, city, district) {
  let main = String(address ?? "").trim();
  if (!main) return "";
  const slash = main.lastIndexOf("/");
  if (slash > 0) main = main.slice(0, slash);
  const segments = main
    .split(",")
    .map((s) => s.replace(/\b\d{5}\b/g, "").trim())
    .filter(Boolean);
  if (!segments.length) return "";
  const streetRe = /\b(cad|caddesi|cd|sok|sokak|sokagi|sk|bul|bulvari|bl|blv|yol|yolu)\b/;
  const streetIdx = segments.findIndex((s) => streetRe.test(fold(s)));
  let candidate = "";
  if (streetIdx > 0) candidate = segments[streetIdx - 1];
  else if (streetIdx < 0) candidate = segments[0];
  else return "";
  candidate = candidate.replace(/\s+/g, " ").trim();
  if (!candidate || candidate.length > 40) return "";
  const words = candidate.split(/\s+/);
  if (words.length > 4 || /\d/.test(candidate)) return "";
  const cFolded = fold(candidate);
  if (NEIGHBORHOOD_REJECT.test(cFolded)) return "";
  if (["merkez", "turkiye", "istanbul", "ankara", "izmir"].includes(cFolded)) return "";
  if (cFolded === fold(city) || cFolded === fold(district)) return "";
  return candidate;
}

function addressTokens(address) {
  return fold(address)
    .split(" ")
    .filter((token) => token.length > 1 && !ADDRESS_STOP.has(token));
}

function nameTokens(name) {
  return fold(name)
    .split(" ")
    .filter((token) => token.length > 1);
}

function jaccard(aTokens, bTokens) {
  const a = new Set(aTokens);
  const b = new Set(bTokens);
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

function addressSimilarity(a, b) {
  return jaccard(addressTokens(a), addressTokens(b));
}

function nameSimilarity(a, b) {
  return jaccard(nameTokens(a), nameTokens(b));
}

/* =========================================================
   KATEGORİ UYUMSUZLUĞU SEZGİLERİ (yalnız manuel doğrulama)
   ========================================================= */

const CATEGORY_RULES = [
  {
    name: /\bziraat bankasi\b|\bhalkbank\b|\bakbank\b|\bis bankasi\b|\bturkiye is bankasi\b|\bgaranti bbva\b|\bvakifbank\b|\bvakif katilim\b|\byapi kredi\b|\bdenizbank\b|\bqnb\b|\bteb\b|\bsekerbank\b|\bkuveyt turk\b|\bemlak katilim\b|\bziraat katilim\b|\bturkiye finans\b|\baktif bank\b|\bhsbc\b|\bodeabank\b|\benpara\b|\bfibabanka\b|\balbaraka\b|\bmerkez bankasi\b|\bturk ekonomi bankasi\b|\bturk ticaret bankasi\b|\bbank\b|\bbankasi\b/,
    expected: /banka|finans|kredi/,
    suggestion: "Bankalar ve Banka Şubeleri",
  },
  { name: /\bnoter\b|\bnoterligi\b|\bnoterlik\b/, expected: /noter/, suggestion: "Noter ve Resmî İşlem Destek Hizmetleri" },
  { name: /\botel\b|\bpansiyon\b|\bhostel\b|\bapart otel\b/, expected: /otel|konaklama/, suggestion: "Otel ve Konaklama" },
  { name: /\bbelediyesi\b|\bbelediye\b/, expected: /belediye/, suggestion: "Belediyeler" },
  {
    name: /\bkaymakamligi\b|\bvaliligi\b|\bemniyet\b|\bjandarma\b|\bkarakol\b|\bnufus mudurlugu\b|\btapu mudurlugu\b|\bmilli egitim mudurlugu\b|\btarim ilce\b|\bmuftulugu\b|\bsosyal guvenlik\b|\bptt\b|\biskur\b|\bis kurumu\b|\bvergi dairesi\b|\badliyesi\b|\badalet sarayi\b|\bcezaevi\b|\bhukumet konagi\b/,
    expected: /kamu|belediye/,
    suggestion: "Kamu kurumları",
  },
  { name: /\beczane\b|\beczanesi\b/, expected: /eczane|saglik/, suggestion: "Eczaneler" },
  { name: /\bkuafor\b|\bberber\b/, expected: /kuafor|guzellik|masaj|spa/, suggestion: "Kuaförler ve Berberler" },
  { name: /\bfirin\b|\bpastane\b/, expected: /pastane|firin|restoran|fast food|kafe/, suggestion: "Pastane ve Fırınlar" },
  {
    name: /\brestoran\b|\bkebap\b|\blokanta\b|\bpide\b|\bdoner\b|\bkofte\b|\bbalik\b/,
    expected: /restoran|fast food|pastane|kafe/,
    suggestion: "Restoranlar",
  },
  { name: /\bkargo\b|\bkurye\b/, expected: /kargo|nakliye|lojistik/, suggestion: "Kargo ve Kurye" },
  { name: /\btaksi\b/, expected: /taksi|transfer/, suggestion: "Taksi ve Transfer Hizmetleri" },
  { name: /\bmobilya\b/, expected: /mobilya/, suggestion: "Mobilya Mağazaları" },
  { name: /\bemlak\b|\bgayrimenkul\b/, expected: /emlak/, suggestion: "Emlak Ofisleri" },
  { name: /\bavukat\b|\bhukuk burosu\b/, expected: /avukat|hukuk/, suggestion: "Avukatlar ve Hukuk Büroları" },
  { name: /\bmuhasebe\b|\bmali musavir\b/, expected: /muhasebe/, suggestion: "Muhasebe ve Mali Müşavirlik" },
  {
    name: /\benerya\b|\bdogalgaz\b|\bdogal gaz\b/,
    expected: /enerji|dogalgaz|kamu|kamu kurumlari/,
    suggestion: "Diğer Profesyonel Hizmetler (manuel doğrula)",
  },
];

function categoryMismatch(company, categoryName) {
  const foldedName = fold(company.name);
  const foldedCategory = fold(categoryName);
  for (const rule of CATEGORY_RULES) {
    // İlk eşleşen isim kuralı belirleyicidir: "Emlak Katılım" banka kuralına
    // uyduğunda sonraki "emlak" kuralına düşülmez.
    if (!rule.name.test(foldedName)) continue;
    if (rule.expected.test(foldedCategory)) return null;
    return { rule, foldedCategory };
  }
  return null;
}

/* =========================================================
   ANA DENETİM
   ========================================================= */

const data = await loadData();
fs.mkdirSync(OUT, { recursive: true });

const categoriesById = new Map(data.categories.map((c) => [c.id, c]));
const citiesById = new Map(data.cities.map((c) => [c.id, c]));
const categoryName = (id) => categoriesById.get(id)?.name ?? "";
const cityName = (id) => citiesById.get(id)?.name ?? "";

const viewsByCompany = new Map();
for (const counter of data.counters) {
  if (counter.kind === "profil") viewsByCompany.set(counter.company_id, Number(counter.count) || 0);
}
const views = (company) => viewsByCompany.get(company.id) ?? 0;
const priority = (company) => views(company) * 1000 + (company.featured ? 500 : 0);

const companies = data.companies;
const published = companies.filter((c) => c.published);
const total = companies.length;

/* ---------- 1) EKSİK ALANLAR ---------- */

const missing = {
  phone: companies.filter((c) => !String(c.phone ?? "").trim()),
  address: companies.filter((c) => !String(c.address ?? "").trim()),
  category: companies.filter((c) => !c.category_id),
  description: companies.filter((c) => !String(c.description ?? "").trim()),
  coordinates: companies.filter(
    (c) => !Number.isFinite(c.latitude) || !Number.isFinite(c.longitude),
  ),
};
const missingRows = companies
  .map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    category: categoryName(c.category_id),
    city: cityName(c.city_id),
    district: c.district ?? "",
    phone_empty: !String(c.phone ?? "").trim() ? "evet" : "hayır",
    address_empty: !String(c.address ?? "").trim() ? "evet" : "hayır",
    category_empty: !c.category_id ? "evet" : "hayır",
    description_empty: !String(c.description ?? "").trim() ? "evet" : "hayır",
    coordinates_empty:
      !Number.isFinite(c.latitude) || !Number.isFinite(c.longitude) ? "evet" : "hayır",
    published: c.published ? "evet" : "hayır",
    profile_views: views(c),
  }))
  .filter(
    (r) =>
      r.phone_empty === "evet" ||
      r.address_empty === "evet" ||
      r.category_empty === "evet" ||
      r.description_empty === "evet" ||
      r.coordinates_empty === "evet",
  )
  .sort((a, b) => b.profile_views - a.profile_views || a.name.localeCompare(b.name, "tr"));
writeCsv("eksik-alanlar.csv", Object.keys(missingRows[0] ?? {}), missingRows);

/* ---------- 2) KONUM / ADRES / KOORDİNAT TUTARLILIĞI ---------- */

// Şehir ve ilçe koordinat medyanları (yalnız aykırı değer tespiti için).
const validCoords = companies.filter(
  (c) => Number.isFinite(c.latitude) && Number.isFinite(c.longitude),
);
const byCity = new Map();
const byDistrict = new Map();
for (const c of validCoords) {
  if (!byCity.has(c.city_id)) byCity.set(c.city_id, []);
  byCity.get(c.city_id).push(c);
  const key = `${c.city_id}|${fold(c.district)}`;
  if (!byDistrict.has(key)) byDistrict.set(key, []);
  byDistrict.get(key).push(c);
}
const cityMedian = new Map();
for (const [cityId, list] of byCity) {
  if (list.length < 5) continue;
  cityMedian.set(cityId, {
    lat: median(list.map((c) => c.latitude)),
    lon: median(list.map((c) => c.longitude)),
  });
}
const districtMedian = new Map();
for (const [key, list] of byDistrict) {
  if (list.length < 10) continue;
  districtMedian.set(key, {
    lat: median(list.map((c) => c.latitude)),
    lon: median(list.map((c) => c.longitude)),
  });
}

const locationIssues = [];
const locationIssueKeys = new Set();
function addLocationIssue(company, type, detail, suggestion = "") {
  const key = `${company.id}|${type}`;
  if (locationIssueKeys.has(key)) return;
  locationIssueKeys.add(key);
  locationIssues.push({
    company_id: company.id,
    name: company.name,
    slug: company.slug,
    city: cityName(company.city_id),
    district: company.district ?? "",
    address: company.address ?? "",
    latitude: company.latitude ?? "",
    longitude: company.longitude ?? "",
    issue_type: type,
    detail,
    suggestion,
    profile_views: views(company),
    published: company.published ? "evet" : "hayır",
  });
}

const locationSummary = new Map();
for (const c of companies) {
  const city = cityName(c.city_id);
  const officialDistricts = officialDistrictsFor(city);
  const address = String(c.address ?? "").trim();
  const currentDistrict = String(c.district ?? "").trim();
  const currentDistrictOfficial = currentDistrict
    ? officialDistricts.get(fold(currentDistrict)) ?? ""
    : "";
  const parsed = parseAddressLocality(address, city);

  if (!address) {
    addLocationIssue(c, "adres_eksik", "Adres alanı boş.", "Adres manuel doğrulanmalı.");
  } else if (parsed.city) {
    if (fold(parsed.city) !== fold(city)) {
      addLocationIssue(
        c,
        "adres_ili_uyusmuyor",
        `Kayıtlı il: ${city}; adres sonu: ${parsed.city}.`,
        `İl kaydı adresle uyuşmuyor. Şehir: ${parsed.city} olabilir; doğrulanmalı.`,
      );
    }
    if (parsed.district) {
      const parsedOfficial = officialDistricts.get(fold(parsed.district)) ?? "";
      if (!parsedOfficial) {
        addLocationIssue(
          c,
          "adres_ilcesi_resmi_listede_yok",
          `Adres sonundaki ilçe "${parsed.district}" ${city} resmî ilçe listesinde yok.`,
          "Adres sonundaki ilçe adı manuel kontrol edilmeli.",
        );
      } else if (currentDistrict && fold(parsed.district) !== fold(currentDistrict)) {
        addLocationIssue(
          c,
          "adres_ilcesi_uyusmuyor",
          `Kayıtlı ilçe: ${currentDistrict}; adres sonu: ${parsedOfficial}.`,
          `İlçe kaydı adresle uyuşmuyor. Öneri: ${parsedOfficial} (manuel doğrulama gerekli).`,
        );
      }
    }
  }

  if (!currentDistrict) {
    addLocationIssue(c, "ilce_eksik", "İlçe alanı boş.", "İlçe manuel doğrulanmalı.");
  } else if (!currentDistrictOfficial) {
    addLocationIssue(
      c,
      "ilce_resmi_listede_yok",
      `Kayıtlı ilçe "${currentDistrict}" ${city} resmî ilçe listesinde yok.`,
      "İlçe alanı mahalle veya yanlış değer olabilir; manuel doğrulanmalı.",
    );
  }

  const hasLat = Number.isFinite(c.latitude);
  const hasLon = Number.isFinite(c.longitude);
  if (!hasLat || !hasLon) {
    addLocationIssue(c, "koordinat_eksik", "Enlem/boylam eksik.", "Konum manuel veya güvenilir kaynakla eklenmeli.");
  } else {
    const point = { lat: c.latitude, lon: c.longitude };
    if (c.latitude < 35.5 || c.latitude > 42.5 || c.longitude < 25.5 || c.longitude > 45.0) {
      addLocationIssue(
        c,
        "koordinat_turkiye_disi",
        `Koordinat Türkiye sınır kutusunun dışında: ${c.latitude}, ${c.longitude}.`,
        "Koordinat manuel doğrulanmalı.",
      );
    } else {
      const cityMedianPoint = cityMedian.get(c.city_id);
      if (cityMedianPoint) {
        const km = haversineKm(point, cityMedianPoint);
        if (km > 150) {
          addLocationIssue(
            c,
            "koordinat_il_disi",
            `Kayıtlı ile göre şehir medyanından ~${Math.round(km)} km uzak.`,
            "Koordinat veya il/ilçe kaydı yanlış olabilir; manuel doğrulanmalı.",
          );
        } else {
          const dKey = `${c.city_id}|${fold(c.district)}`;
          const dMedian = districtMedian.get(dKey);
          if (dMedian) {
            const dKm = haversineKm(point, dMedian);
            if (dKm > 50) {
              addLocationIssue(
                c,
                "koordinat_ilce_disi",
                `Kayıtlı ilçeye göre ilçe medyanından ~${Math.round(dKm)} km uzak.`,
                "İlçe veya koordinat kaydı yanlış olabilir; manuel doğrulanmalı.",
              );
            }
          }
        }
      }
    }
  }

  if (address && parsed.hasLocalitySuffix && !parsed.city) {
    // Adres sonu tanınan bir il değilse sessiz geç: "No:80/1" gibi parçalar yanlış pozitif üretmesin.
  }
}

for (const issue of locationIssues) {
  locationSummary.set(issue.issue_type, (locationSummary.get(issue.issue_type) ?? 0) + 1);
}

// Aynı koordinatı paylaşan farklı adresler (bilgi amaçlı; hata değildir).
const coordGroups = new Map();
for (const c of validCoords) {
  const key = `${c.latitude.toFixed(4)},${c.longitude.toFixed(4)}`;
  if (!coordGroups.has(key)) coordGroups.set(key, []);
  coordGroups.get(key).push(c);
}
const coordDuplicates = [];
for (const [key, list] of coordGroups) {
  if (list.length < 2) continue;
  const addresses = new Set(list.map((c) => fold(c.address)));
  if (addresses.size < 2) continue;
  coordDuplicates.push({
    coordinate: key,
    company_count: list.length,
    companies: list.map((c) => `${c.name} [${c.id}]`).join(" || "),
    addresses: list.map((c) => c.address || "(boş)").join(" || "),
  });
}
coordDuplicates.sort((a, b) => b.company_count - a.company_count);
writeCsv(
  "koordinat-tekrarlari.csv",
  ["coordinate", "company_count", "companies", "addresses"],
  coordDuplicates.slice(0, 2000),
);

locationIssues.sort(
  (a, b) =>
    b.profile_views - a.profile_views ||
    a.issue_type.localeCompare(b.issue_type, "tr") ||
    a.name.localeCompare(b.name, "tr"),
);
writeCsv(
  "konum-sorunlari.csv",
  [
    "company_id",
    "name",
    "slug",
    "city",
    "district",
    "address",
    "latitude",
    "longitude",
    "issue_type",
    "detail",
    "suggestion",
    "profile_views",
    "published",
  ],
  locationIssues,
);

/* ---------- 3) TEKRARLI KAYIT ADAYLARI ---------- */

const byNameCity = new Map();
for (const c of companies) {
  const key = `${fold(c.name)}|${c.city_id}`;
  if (!byNameCity.has(key)) byNameCity.set(key, []);
  byNameCity.get(key).push(c);
}

const duplicateRows = [];
const branchGroups = [];
let duplicatePairCount = 0;

for (const group of byNameCity.values()) {
  if (group.length < 2) continue;
  let hasDuplicatePair = false;
  for (let i = 0; i < group.length; i += 1) {
    for (let j = i + 1; j < group.length; j += 1) {
      const a = group[i];
      const b = group[j];
      const addrSim = addressSimilarity(a.address, b.address);
      const nameSim = nameSimilarity(a.name, b.name);
      const samePhone = digits(a.phone).length >= 10 && digits(a.phone) === digits(b.phone);
      const isCandidate = addrSim >= 0.5 || (samePhone && nameSim >= 0.7 && addrSim >= 0.3);
      if (isCandidate) {
        hasDuplicatePair = true;
        duplicatePairCount += 1;
        duplicateRows.push({
          kind: "aynı_isim_benzer_adres",
          record_a_id: a.id,
          record_a_name: a.name,
          record_a_slug: a.slug,
          record_a_address: a.address,
          record_a_phone: a.phone,
          record_b_id: b.id,
          record_b_name: b.name,
          record_b_slug: b.slug,
          record_b_address: b.address,
          record_b_phone: b.phone,
          name_similarity: nameSim.toFixed(2),
          address_similarity: addrSim.toFixed(2),
          same_phone: samePhone ? "evet" : "hayır",
          recommendation: "Tekrar adayı; birleştirmeden önce adres/telefon doğrulanmalı.",
          verification_status: "manuel_doğrulama",
        });
      }
    }
  }
  if (!hasDuplicatePair) {
    branchGroups.push({
      name: group[0].name,
      city: cityName(group[0].city_id),
      record_count: group.length,
      records: group
        .map((c) => `${c.name} [${c.id}] - ${c.district} - ${c.address || "(adres yok)"} - ${c.phone}`)
        .join(" || "),
      note: "Aynı isim, farklı adres/telefon: farklı şube olabilir; birleştirme yapılmadı.",
    });
  }
}
branchGroups.sort((a, b) => b.record_count - a.record_count);
writeCsv(
  "farkli-sube-gruplari.csv",
  ["name", "city", "record_count", "records", "note"],
  branchGroups,
);

// Aynı adres + benzer isim (farklı isim varyantı olabilir; otomatik birleştirme yok).
const byAddress = new Map();
for (const c of companies) {
  const key = fold(c.address);
  if (key.length < 15) continue;
  if (!byAddress.has(key)) byAddress.set(key, []);
  byAddress.get(key).push(c);
}
const sameAddressRows = [];
for (const group of byAddress.values()) {
  if (group.length < 2) continue;
  for (let i = 0; i < group.length; i += 1) {
    for (let j = i + 1; j < group.length; j += 1) {
      const a = group[i];
      const b = group[j];
      const nameSim = nameSimilarity(a.name, b.name);
      if (nameSim < 0.5) continue;
      // Bilinen farklı kurum türleri (ör. Ziraat vs Ziraat Katılım) yanlış pozitif olmasın:
      const aFold = fold(a.name);
      const bFold = fold(b.name);
      const differentBrand = /(katilim|yatirim|ozel bankacilik|ticari|ticaret)/.test(`${aFold} ${bFold}`);
      sameAddressRows.push({ a, b, nameSim, differentBrand });
      duplicateRows.push({
        kind: differentBrand ? "ayni_adres_benzer_isim_farkli_marka_olabilir" : "ayni_adres_benzer_isim",
        record_a_id: a.id,
        record_a_name: a.name,
        record_a_slug: a.slug,
        record_a_address: a.address,
        record_a_phone: a.phone,
        record_b_id: b.id,
        record_b_name: b.name,
        record_b_slug: b.slug,
        record_b_address: b.address,
        record_b_phone: b.phone,
        name_similarity: nameSim.toFixed(2),
        address_similarity: "1.00",
        same_phone: digits(a.phone).length >= 10 && digits(a.phone) === digits(b.phone) ? "evet" : "hayır",
        recommendation: differentBrand
          ? "Farklı marka/kurum olabilir; birleştirme yapılmadı, manuel inceleme."
          : "Aynı adres + benzer isim; isim varyantı veya tekrar olabilir; manuel doğrulanmalı.",
        verification_status: "manuel_doğrulama",
      });
    }
  }
}

// Aynı telefon + benzer isim (telefon paylaşımı tek başına tekrar kanıtı değildir).
const byPhone = new Map();
for (const c of companies) {
  const phone = digits(c.phone);
  if (phone.length < 10) continue;
  if (!byPhone.has(phone)) byPhone.set(phone, []);
  byPhone.get(phone).push(c);
}
for (const group of byPhone.values()) {
  if (group.length < 2) continue;
  for (let i = 0; i < group.length; i += 1) {
    for (let j = i + 1; j < group.length; j += 1) {
      const a = group[i];
      const b = group[j];
      const nameSim = nameSimilarity(a.name, b.name);
      if (nameSim < 0.5) continue;
      duplicateRows.push({
        kind: "ayni_telefon_benzer_isim",
        record_a_id: a.id,
        record_a_name: a.name,
        record_a_slug: a.slug,
        record_a_address: a.address,
        record_a_phone: a.phone,
        record_b_id: b.id,
        record_b_name: b.name,
        record_b_slug: b.slug,
        record_b_address: b.address,
        record_b_phone: b.phone,
        name_similarity: nameSim.toFixed(2),
        address_similarity: addressSimilarity(a.address, b.address).toFixed(2),
        same_phone: "evet",
        recommendation: "Aynı telefon + benzer isim; manuel doğrulanmalı.",
        verification_status: "manuel_doğrulama",
      });
    }
  }
}

duplicateRows.sort(
  (a, b) =>
    Number(b.name_similarity) +
    Number(b.address_similarity) -
    (Number(a.name_similarity) + Number(a.address_similarity)),
);
writeCsv(
  "tekrar-adaylari.csv",
  [
    "kind",
    "record_a_id",
    "record_a_name",
    "record_a_slug",
    "record_a_address",
    "record_a_phone",
    "record_b_id",
    "record_b_name",
    "record_b_slug",
    "record_b_address",
    "record_b_phone",
    "name_similarity",
    "address_similarity",
    "same_phone",
    "recommendation",
    "verification_status",
  ],
  duplicateRows,
);

/* ---------- 4) KATEGORİ KARŞILAŞTIRMA ---------- */

const catCountMap = new Map();
for (const c of companies) {
  if (c.category_id) catCountMap.set(c.category_id, (catCountMap.get(c.category_id) ?? 0) + 1);
}
const catKey = (name) =>
  fold(name)
    .replace(/\bve\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const catGroups = new Map();
for (const category of data.categories) {
  const key = catKey(category.name);
  if (!catGroups.has(key)) catGroups.set(key, []);
  catGroups.get(key).push(category);
}
const categoryComparison = [];
const categoryMergePlans = [];
for (const group of catGroups.values()) {
  if (group.length < 2) continue;
  const target = [...group].sort(
    (a, b) =>
      (catCountMap.get(b.id) ?? 0) - (catCountMap.get(a.id) ?? 0) ||
      a.slug.length - b.slug.length ||
      a.slug.localeCompare(b.slug),
  )[0];
  const targetCompanies = companies.filter((c) => c.category_id === target.id);
  const targetIds = new Set(targetCompanies.map((c) => c.id));
  const targetAddresses = new Set(targetCompanies.map((c) => fold(c.address)));
  const targetPhones = new Set(targetCompanies.map((c) => digits(c.phone)).filter((p) => p.length >= 10));

  for (const other of group) {
    if (other.id === target.id) continue;
    const otherCompanies = companies.filter((c) => c.category_id === other.id);
    const sameIdOverlap = otherCompanies.filter((c) => targetIds.has(c.id)).length;
    const sameAddressOverlap = otherCompanies.filter(
      (c) => fold(c.address).length > 15 && targetAddresses.has(fold(c.address)),
    ).length;
    const samePhoneOverlap = otherCompanies.filter(
      (c) => digits(c.phone).length >= 10 && targetPhones.has(digits(c.phone)),
    ).length;
    categoryComparison.push({
      group_key: catKey(target.name),
      category_id: other.id,
      category_name: other.name,
      category_slug: other.slug,
      record_count: catCountMap.get(other.id) ?? 0,
      target_id: target.id,
      target_name: target.name,
      target_slug: target.slug,
      target_record_count: catCountMap.get(target.id) ?? 0,
      same_id_overlap: sameIdOverlap,
      same_address_overlap: sameAddressOverlap,
      same_phone_overlap: samePhoneOverlap,
      recommendation:
        (catCountMap.get(other.id) ?? 0) === 0
          ? "Boş kategori; hedef kategoriye yönlendirilip kaldırılabilir (önce 301 yönlendirme)."
          : "Kategori birleştirmesi önerilir; kayıtlar aynen taşınır, firma URL'leri değişmez.",
      url_preservation: `/kategori/${other.slug} → 301 → /kategori/${target.slug}; eski slug yönlendirme tablosunda kalsın.`,
      verification_status: "önce_önizleme_ve_onay",
    });
  }
  categoryMergePlans.push({
    group_key: catKey(target.name),
    target: {
      id: target.id,
      name: target.name,
      slug: target.slug,
      record_count: catCountMap.get(target.id) ?? 0,
    },
    others: group
      .filter((c) => c.id !== target.id)
      .map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        record_count: catCountMap.get(c.id) ?? 0,
      })),
  });
}
// Anlamsal kategori örtüşmesi: belediye adlı kayıtlar Kamu kurumları içinde,
// banka adlı kayıtlar banka dışı kategorilerde ayrıca raporlanır.
const semanticOverlapRows = [];
const catCount = (id) => catCountMap.get(id) ?? 0;
const belediyeCats = data.categories
  .filter((c) => /belediye/.test(fold(c.name)))
  .sort((a, b) => catCount(b.id) - catCount(a.id));
const kamuCats = data.categories
  .filter((c) => /kamu/.test(fold(c.name)))
  .sort((a, b) => catCount(b.id) - catCount(a.id));
if (belediyeCats[0] && kamuCats[0]) {
  const inKamu = companies.filter(
    (c) => c.category_id === kamuCats[0].id && /belediye/.test(fold(c.name)),
  );
  semanticOverlapRows.push({
    overlap_type: "belediye_adli_kayitlar_kamu_kategorisinde",
    source_category: `${kamuCats[0].name} (${kamuCats[0].slug})`,
    source_record_count: catCount(kamuCats[0].id),
    matching_record_count: inKamu.length,
    target_category: `${belediyeCats[0].name} (${belediyeCats[0].slug})`,
    target_record_count: catCount(belediyeCats[0].id),
    recommendation:
      "Belediye adlı kayıtlar Belediyeler kategorisine taşınabilir; Kamu kurumlarındaki diğer kayıtlar kalır. Toplu taşıma öncesi örneklem doğrulanmalı.",
    sample_ids: inKamu.slice(0, 10).map((c) => c.id).join(";"),
  });
}
const bankCats = data.categories
  .filter((c) => /banka/.test(fold(c.name)))
  .sort((a, b) => catCount(b.id) - catCount(a.id));
if (bankCats[0]) {
  const bankNameRe = CATEGORY_RULES[0].name;
  const bankCategoryIds = new Set(bankCats.map((c) => c.id));
  const outside = companies.filter(
    (c) => !bankCategoryIds.has(c.category_id) && bankNameRe.test(fold(c.name)),
  );
  const byCat = new Map();
  for (const c of outside) {
    const name = categoryName(c.category_id);
    byCat.set(name, (byCat.get(name) ?? 0) + 1);
  }
  const topOthers = [...byCat.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => `${name} (${count})`)
    .join("; ");
  semanticOverlapRows.push({
    overlap_type: "banka_adli_kayitlar_diger_kategorilerde",
    source_category: topOthers || "(yok)",
    source_record_count: outside.length,
    matching_record_count: outside.length,
    target_category: `${bankCats[0].name} (${bankCats[0].slug})`,
    target_record_count: catCount(bankCats[0].id),
    recommendation:
      "Banka markası taşıyan kayıtlar önce manuel doğrulanmalı; banka şubesi ise Bankalar kategorisine taşınabilir.",
    sample_ids: outside.slice(0, 10).map((c) => c.id).join(";"),
  });
}
writeCsv(
  "kategori-ortusme.csv",
  [
    "overlap_type",
    "source_category",
    "source_record_count",
    "matching_record_count",
    "target_category",
    "target_record_count",
    "recommendation",
    "sample_ids",
  ],
  semanticOverlapRows,
);

writeCsv(
  "kategori-karsilastirma.csv",
  [
    "group_key",
    "category_id",
    "category_name",
    "category_slug",
    "record_count",
    "target_id",
    "target_name",
    "target_slug",
    "target_record_count",
    "same_id_overlap",
    "same_address_overlap",
    "same_phone_overlap",
    "recommendation",
    "url_preservation",
    "verification_status",
  ],
  categoryComparison,
);

// Kategori uyumsuzluğu adayları (isim ↔ kategori sezgisi; otomatik değişiklik yok).
const categoryMismatchRows = [];
for (const c of companies) {
  const currentCategory = categoryName(c.category_id);
  const mismatch = categoryMismatch(c, currentCategory);
  if (!mismatch) continue;
  categoryMismatchRows.push({
    company_id: c.id,
    name: c.name,
    slug: c.slug,
    city: cityName(c.city_id),
    district: c.district ?? "",
    current_category: currentCategory,
    suggested_category: mismatch.rule.suggestion,
    reason: `Firma adı "${c.name}" bu kategorinin dışında bir kurum türüne benziyor.`,
    profile_views: views(c),
    verification_status: "manuel_doğrulama",
  });
}
categoryMismatchRows.sort(
  (a, b) => b.profile_views - a.profile_views || a.name.localeCompare(b.name, "tr"),
);
writeCsv(
  "kategori-uyumsuzluklari.csv",
  [
    "company_id",
    "name",
    "slug",
    "city",
    "district",
    "current_category",
    "suggested_category",
    "reason",
    "profile_views",
    "verification_status",
  ],
  categoryMismatchRows,
);

/* ---------- 5) ÖNCELİKLİ KAYITLAR + AÇIKLAMA ÖNERİLERİ ---------- */

function findCompanyByQuery(query) {
  const q = fold(query);
  const matches = companies.filter((c) => fold(c.name).includes(q));
  if (!matches.length) return null;
  return matches.sort((a, b) => {
    const aExact = fold(a.name) === q ? 0 : 1;
    const bExact = fold(b.name) === q ? 0 : 1;
    return aExact - bExact || a.name.length - b.name.length || a.name.localeCompare(b.name, "tr");
  })[0];
}

const HIGH_TRAFFIC_QUERIES = [
  "Halkbank Ankara Ovacık Şubesi",
  "Öztaş Burdur",
  "Palandöken Döviz",
  "Enerya Aydın Kuşadası",
  "Emlak Katılım Sincan",
  "Ziraat Bankası Aslım Caddesi",
  "Halkbank Yeşilpınar",
  "Garanti BBVA Seyitnizam",
];

function parseHours(hours) {
  if (!hours || typeof hours !== "object") return "";
  const parts = [];
  if (hours.weekday) parts.push(`Hafta içi ${hours.weekday}`);
  if (hours.saturday) parts.push(`Cumartesi ${hours.saturday}`);
  if (hours.sunday) parts.push(`Pazar ${hours.sunday}`);
  return parts.join(" · ");
}

/**
 * Kaydın sorunlarını ve güvenli önerilerini hesaplar.
 * Açıklama yalnız:
 *  - açıklama boşsa,
 *  - adres/il/ilçe/konum güvenilirliği sorunlu değilse (veya adres kaynaklı
 *    açık ilçe düzeltmesi öneriliyorsa),
 *  - kategori uyumsuzluğu şüphesi yoksa,
 *  - motor mahalle veya doğrulanmış hizmet bilgisi kullanabiliyorsa üretilir.
 * Aksi halde "manuel doğrulama" olarak işaretlenir.
 */
function evaluateCompany(c, avoidTexts = []) {
  const city = cityName(c.city_id);
  const cat = categoryName(c.category_id);
  const currentDistrict = String(c.district ?? "").trim();
  const officialDistricts = officialDistrictsFor(city);
  const parsed = parseAddressLocality(c.address ?? "", city);
  const parsedOfficialDistrict = parsed.district ? officialDistricts.get(fold(parsed.district)) ?? "" : "";
  const currentDistrictOfficial = currentDistrict ? officialDistricts.get(fold(currentDistrict)) ?? "" : "";

  const issues = locationIssues
    .filter((issue) => issue.company_id === c.id)
    .map((issue) => issue.issue_type);
  const mismatch = categoryMismatch(c, cat);

  let proposedDistrict = "";
  let districtReason = "";
  if (
    parsed.city &&
    fold(parsed.city) === fold(city) &&
    parsedOfficialDistrict &&
    currentDistrict &&
    fold(parsed.district) !== fold(currentDistrict)
  ) {
    proposedDistrict = parsedOfficialDistrict;
    districtReason = `Adres sonu "${parsedOfficialDistrict}" diyor; kayıtlı ilçe "${currentDistrict}".`;
  }

  const locationUncertain =
    issues.includes("adres_eksik") ||
    issues.includes("adres_ili_uyusmuyor") ||
    issues.includes("adres_ilcesi_resmi_listede_yok") ||
    issues.includes("ilce_resmi_listede_yok") ||
    issues.includes("ilce_eksik") ||
    issues.includes("koordinat_il_disi") ||
    issues.includes("koordinat_ilce_disi") ||
    issues.includes("koordinat_turkiye_disi") ||
    (issues.includes("adres_ilcesi_uyusmuyor") && !proposedDistrict);

  const hasDescription = Boolean(String(c.description ?? "").trim());
  let descriptionProposal = null;
  let descriptionSkipReason = "";
  if (hasDescription) {
    descriptionSkipReason = "Açıklama zaten dolu; değiştirilmedi.";
  } else if (mismatch) {
    descriptionSkipReason = `Kategori uyumsuzluğu şüphesi var (${cat} → ${mismatch.rule.suggestion}); önce kategori doğrulanmalı.`;
  } else if (locationUncertain) {
    descriptionSkipReason = "Konum/ilçe verisi güvenilir değil; önce adres ve ilçe doğrulanmalı.";
  } else {
    const districtForText = proposedDistrict || currentDistrict;
    const baseInput = {
      name: c.name,
      categoryName: cat,
      cityName: city,
      district: districtForText,
      address: c.address ?? "",
      phone: c.phone ?? "",
      hours: c.hours ?? {},
      services: c.services ?? [],
      seed: c.id,
    };
    let proposal = buildCompanyContent(baseInput, { avoid: avoidTexts });
    // Açık "Mah./Mahallesi" eki olmayan adreslerde mahalleyi virgül
    // parçalarından güvenli biçimde çıkarıp motorun kullanmasını sağla.
    if (proposal && !proposal.used.includes("address") && !proposal.used.includes("services")) {
      const neighborhood = extractNeighborhood(c.address ?? "", city, districtForText);
      if (neighborhood) {
        const enriched = buildCompanyContent(
          { ...baseInput, address: `${neighborhood} Mah.` },
          { avoid: avoidTexts },
        );
        if (enriched?.used.includes("address")) proposal = enriched;
      }
    }
    if (!proposal) {
      descriptionSkipReason = "Motor için ad/kategori/konum yeterli değil.";
    } else if (!proposal.used.includes("address") && !proposal.used.includes("services")) {
      descriptionSkipReason =
        "Yalnız ad + kategori + il/ilçe ile genel cümle oluşuyor; özgün mahalle/hizmet bilgisi yok.";
    } else {
      descriptionProposal = proposal;
    }
  }

  const changes = [];
  if (proposedDistrict) {
    changes.push({
      field: "district",
      current: currentDistrict,
      proposed: proposedDistrict,
      reason: districtReason,
      verification: "adres_kaynakli_manuel_doğrulama",
    });
  }
  if (descriptionProposal) {
    changes.push({
      field: "description",
      current: "",
      proposed: descriptionProposal.text,
      reason:
        "Yalnız mevcut ad, kategori, il/ilçe, mahalle ve doğrulanmış hizmetlerden üretildi; saat/telefon/uydurma bilgi yok.",
      verification: proposedDistrict
        ? "ilçe_düzeltmesi_sonrası_önizleme"
        : "önizleme",
      used_fields: descriptionProposal.used,
    });
  }

  let status = "değişiklik_yok";
  if (changes.length && !proposedDistrict && !mismatch) status = "önizleme_hazır";
  if (proposedDistrict) status = "manuel_doğrulama_gerekli";
  if (!hasDescription && !descriptionProposal && !mismatch && !locationUncertain) {
    status = "manuel_doğrulama_gerekli";
  }
  if (mismatch || locationUncertain) status = "manuel_doğrulama_gerekli";

  return {
    company: c,
    city,
    category: cat,
    issues: [...new Set(issues)],
    categoryMismatch: mismatch
      ? { suggested: mismatch.rule.suggestion, reason: `Kategori: ${cat}` }
      : null,
    proposedDistrict,
    descriptionProposal,
    descriptionSkipReason,
    changes,
    status,
  };
}

const generatedTexts = [];
const highTrafficResults = [];
for (const query of HIGH_TRAFFIC_QUERIES) {
  const c = findCompanyByQuery(query);
  if (!c) {
    highTrafficResults.push({ query, missing: true });
    continue;
  }
  const result = evaluateCompany(c, generatedTexts);
  if (result.descriptionProposal) generatedTexts.push(result.descriptionProposal.text);
  highTrafficResults.push({ query, ...result });
}

const top50 = [...published]
  .sort(
    (a, b) =>
      views(b) - views(a) ||
      Number(b.featured) - Number(a.featured) ||
      a.name.localeCompare(b.name, "tr") ||
      a.id.localeCompare(b.id),
  )
  .slice(0, 50);

const top50Results = [];
for (const c of top50) {
  const result = evaluateCompany(c, generatedTexts);
  if (result.descriptionProposal) generatedTexts.push(result.descriptionProposal.text);
  top50Results.push(result);
}

function proposalSimilaritySummary(texts) {
  if (texts.length < 2) return { count: texts.length, max: 0, avg: 0 };
  let max = 0;
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < texts.length; i += 1) {
    for (let j = i + 1; j < texts.length; j += 1) {
      const score = contentSimilarity(texts[i], texts[j]);
      max = Math.max(max, score);
      sum += score;
      pairs += 1;
    }
  }
  return { count: texts.length, max, avg: pairs ? sum / pairs : 0 };
}
const allProposalTexts = generatedTexts;
const similarity = proposalSimilaritySummary(allProposalTexts);

/* ---------- 6) İLK 50 TASLAK CSV/JSON ---------- */

const draftRows = top50Results.map((result, index) => {
  const c = result.company;
  return {
    sira: index + 1,
    company_id: c.id,
    slug: c.slug,
    name: c.name,
    category: result.category,
    city: result.city,
    district: c.district ?? "",
    address: c.address ?? "",
    phone: c.phone ?? "",
    hours: parseHours(c.hours),
    current_description_length: String(c.description ?? "").trim().length,
    profile_views: views(c),
    featured: c.featured ? "evet" : "hayır",
    issues: result.issues.join("; "),
    category_mismatch: result.categoryMismatch?.suggested ?? "",
    proposed_district: result.proposedDistrict,
    proposed_description: result.descriptionProposal?.text ?? "",
    proposal_status: result.status,
    skip_reason: result.descriptionSkipReason,
    verification: result.proposedDistrict
      ? "Adres kaynaklı ilçe düzeltmesi + açıklama; manuel doğrulama gerekli"
      : result.descriptionProposal
        ? "Mevcut verilerle önizleme; toplu uygulama öncesi onay gerekli"
        : result.descriptionSkipReason || "Değişiklik yok",
  };
});
writeCsv("ilk-50-taslak.csv", Object.keys(draftRows[0] ?? {}), draftRows);
writeJson(
  "ilk-50-taslak.json",
  top50Results.map((result, index) => ({
    sira: index + 1,
    ...result,
    company: {
      id: result.company.id,
      name: result.company.name,
      slug: result.company.slug,
      category_id: result.company.category_id,
      city_id: result.company.city_id,
      district: result.company.district,
      address: result.company.address,
      phone: result.company.phone,
      description: result.company.description,
      hours: result.company.hours,
      services: result.company.services,
      latitude: result.company.latitude,
      longitude: result.company.longitude,
      published: result.company.published,
      featured: result.company.featured,
    },
    profile_views: views(result.company),
  })),
);

/* ---------- 7) YÜKSEK GÖSTERİMLİ 8 SAYFA (MD) ---------- */

const highTrafficMd = [];
highTrafficMd.push("# Yüksek Gösterimli 8 Sayfa Değerlendirmesi");
highTrafficMd.push("");
highTrafficMd.push(`Rapor zamanı: ${fmtDate()} · Kaynak: ${data.source}`);
highTrafficMd.push("");
highTrafficMd.push(
  "Her kayıtta mevcut veri, tespit edilen sorunlar, önerilen değişiklik ve doğrulama durumu gösterilir. Hiçbir değişiklik veritabanına uygulanmadı.",
);
highTrafficMd.push("");
for (const item of highTrafficResults) {
  highTrafficMd.push(`## ${item.query}`);
  highTrafficMd.push("");
  if (item.missing) {
    highTrafficMd.push("Bu sorguyla kayıt bulunamadı.");
    highTrafficMd.push("");
    continue;
  }
  const c = item.company;
  highTrafficMd.push(
    mdTable(
      ["Alan", "Mevcut değer"],
      [
        ["Firma", `${c.name} (${c.id})`],
        ["Slug", c.slug],
        ["Kategori", item.category],
        ["İl / İlçe", `${item.city} / ${c.district || "(boş)"}`],
        ["Adres", c.address || "(boş)"],
        ["Telefon", c.phone || "(boş)"],
        ["Çalışma saatleri", parseHours(c.hours) || "(boş)"],
        ["Koordinat", Number.isFinite(c.latitude) && Number.isFinite(c.longitude) ? `${c.latitude}, ${c.longitude}` : "(boş)"],
        ["Açıklama", c.description ? `${String(c.description).length} karakter` : "(boş)"],
        ["Profil görüntülenmesi", String(views(c))],
      ],
    ),
  );
  highTrafficMd.push("");
  highTrafficMd.push(`**Tespitler:** ${item.issues.length ? item.issues.join(", ") : "Konum alanlarında otomatik tespit yok."}`);
  if (item.categoryMismatch) {
    highTrafficMd.push(
      `**Kategori şüphesi:** Mevcut kategori "${item.category}" bu firma türüyle uyuşmuyor olabilir; öneri: ${item.categoryMismatch.suggested}. Otomatik değiştirilmedi.`,
    );
  }
  highTrafficMd.push("");
  if (item.changes.length) {
    highTrafficMd.push("**Önerilen değişiklikler (önizleme):**");
    highTrafficMd.push("");
    highTrafficMd.push(
      mdTable(
        ["Alan", "Mevcut", "Önerilen", "Gerekçe", "Doğrulama"],
        item.changes.map((ch) => [
          ch.field,
          ch.current || "(boş)",
          ch.proposed,
          ch.reason,
          ch.verification,
        ]),
      ),
    );
  } else {
    highTrafficMd.push("**Önerilen değişiklik:** Yok.");
  }
  if (item.descriptionSkipReason) {
    highTrafficMd.push("");
    highTrafficMd.push(`**Açıklama notu:** ${item.descriptionSkipReason}`);
  }
  highTrafficMd.push("");
  highTrafficMd.push(`**Durum:** ${item.status}`);
  highTrafficMd.push("");
}
fs.writeFileSync(path.join(OUT, "yuksek-gosterim-8.md"), `${highTrafficMd.join("\n")}\n`, "utf8");

/* ---------- 8) ÖNİZLEME DEĞİŞİKLİKLERİ + GERİ ALMA ---------- */

const previewChanges = [];
const seenChange = new Set();
function addPreviewChange(result, sourceLabel) {
  const c = result.company;
  for (const change of result.changes) {
    const key = `${c.id}|${change.field}`;
    if (seenChange.has(key)) continue;
    seenChange.add(key);
    previewChanges.push({
      company_id: c.id,
      company_name: c.name,
      company_slug: c.slug,
      city: result.city,
      category: result.category,
      field: change.field,
      current: change.current,
      proposed: change.proposed,
      reason: change.reason,
      verification: change.verification,
      source: sourceLabel,
      profile_views: views(c),
      rollback: { field: change.field, value: change.current },
    });
  }
}
for (const result of highTrafficResults) {
  if (!result.missing) addPreviewChange(result, "yüksek_gösterim_8");
}
for (const result of top50Results) addPreviewChange(result, "ilk_50");
previewChanges.sort(
  (a, b) => b.profile_views - a.profile_views || a.company_name.localeCompare(b.company_name, "tr"),
);
writeJson("onizleme-degisiklikleri.json", previewChanges);

const rollbackLines = [
  "-- REHBERMAX — ÖNİZLEME DEĞİŞİKLİKLERİ GERİ ALMA PLANI",
  "-- BU DOSYA ÇALIŞTIRILMADI. Yalnız önizleme amaçlıdır.",
  "-- Uygulama öncesi her satırı ve şirket kimliğini doğrulayın.",
  "-- Oluşturma: " + fmtDate(),
  "-- Kaynak: " + data.source,
  "",
  "begin;",
  "",
];
for (const change of previewChanges) {
  const value =
    change.field === "district"
      ? sqlLiteral(change.current)
      : change.field === "description"
        ? sqlLiteral(change.current)
        : sqlLiteral(change.current);
  rollbackLines.push(
    `-- ${change.company_name} (${change.company_slug}) — ${change.field} (${change.verification})`,
  );
  rollbackLines.push(
    `update public.companies set ${change.field} = ${value} where id = ${sqlLiteral(change.company_id)};`,
  );
  rollbackLines.push("");
}
rollbackLines.push("-- commit;  -- Geri alma onaylandıktan sonra açın.");
fs.writeFileSync(path.join(OUT, "geri-alma.sql"), `${rollbackLines.join("\n")}\n`, "utf8");

/* ---------- 9) MANUEL DOĞRULAMA LİSTESİ ---------- */

const manualRows = [];
for (const issue of locationIssues) {
  manualRows.push({
    priority_score: priority(
      companies.find((c) => c.id === issue.company_id) ?? { id: issue.company_id, featured: false },
    ),
    company_id: issue.company_id,
    name: issue.name,
    slug: issue.slug,
    issue_group: "konum",
    issue_type: issue.issue_type,
    current_value: `İl: ${issue.city}; İlçe: ${issue.district}; Adres: ${issue.address}; Koordinat: ${issue.latitude},${issue.longitude}`,
    suggested_value: issue.suggestion,
    detail: issue.detail,
    profile_views: issue.profile_views,
    verification_status: "manuel_doğrulama",
  });
}
for (const row of duplicateRows) {
  manualRows.push({
    priority_score: 0,
    company_id: row.record_a_id,
    name: row.record_a_name,
    slug: row.record_a_slug,
    issue_group: "tekrar",
    issue_type: row.kind,
    current_value: `${row.record_a_address} | ${row.record_a_phone}`,
    suggested_value: `Karşılaştır: ${row.record_b_name} (${row.record_b_id}) — ${row.record_b_address} | ${row.record_b_phone}`,
    detail: `İsim benzerliği ${row.name_similarity}, adres benzerliği ${row.address_similarity}. ${row.recommendation}`,
    profile_views: 0,
    verification_status: row.verification_status,
  });
}
for (const row of categoryMismatchRows) {
  manualRows.push({
    priority_score: row.profile_views * 1000,
    company_id: row.company_id,
    name: row.name,
    slug: row.slug,
    issue_group: "kategori",
    issue_type: "kategori_uyumsuzlugu_suphesi",
    current_value: row.current_category,
    suggested_value: row.suggested_category,
    detail: row.reason,
    profile_views: row.profile_views,
    verification_status: "manuel_doğrulama",
  });
}
for (const result of [...highTrafficResults, ...top50Results]) {
  if (result.missing) continue;
  if (result.status !== "manuel_doğrulama_gerekli") continue;
  const c = result.company;
  manualRows.push({
    priority_score: priority(c),
    company_id: c.id,
    name: c.name,
    slug: c.slug,
    issue_group: "aciklama",
    issue_type: "aciklama_onerisi_guvenli_degil",
    current_value: String(c.description ?? "").trim() ? "Açıklama dolu" : "(boş açıklama)",
    suggested_value: result.proposedDistrict
      ? `Önce ilçe düzeltmesi: ${result.proposedDistrict}`
      : result.categoryMismatch
        ? `Önce kategori doğrulaması: ${result.categoryMismatch.suggested}`
        : "Manuel inceleme",
    detail: result.descriptionSkipReason || result.issues.join("; "),
    profile_views: views(c),
    verification_status: "manuel_doğrulama",
  });
}
// Aynı firma + tür tekrarını kaldır.
const manualSeen = new Set();
const manualUnique = [];
for (const row of manualRows) {
  const key = `${row.company_id}|${row.issue_group}|${row.issue_type}`;
  if (manualSeen.has(key)) continue;
  manualSeen.add(key);
  manualUnique.push(row);
}
manualUnique.sort(
  (a, b) =>
    Number(b.profile_views || 0) - Number(a.profile_views || 0) ||
    a.name.localeCompare(b.name, "tr"),
);
writeCsv(
  "manuel-dogrulama.csv",
  [
    "priority_score",
    "company_id",
    "name",
    "slug",
    "issue_group",
    "issue_type",
    "current_value",
    "suggested_value",
    "detail",
    "profile_views",
    "verification_status",
  ],
  manualUnique,
);

/* ---------- 10) ANA RAPOR ---------- */

const uniqueLocationCompanies = new Set(locationIssues.map((i) => i.company_id)).size;
const missingDescriptionPct = ((missing.description.length / total) * 100).toFixed(1);
const top50Empty = top50Results.filter((r) => !String(r.company.description ?? "").trim()).length;
const top50WithProposal = top50Results.filter((r) => r.descriptionProposal).length;
const top50DistrictFix = top50Results.filter((r) => r.proposedDistrict).length;
const top50Manual = top50Results.filter((r) => r.status === "manuel_doğrulama_gerekli").length;
const high8Proposal = highTrafficResults.filter((r) => r.descriptionProposal).length;
const high8District = highTrafficResults.filter((r) => r.proposedDistrict).length;
const high8Manual = highTrafficResults.filter(
  (r) => !r.missing && r.status === "manuel_doğrulama_gerekli",
).length;

const bankGroup = categoryMergePlans.find((g) =>
  (g.target.name ?? "").toLocaleLowerCase("tr").includes("banka"),
);
const bankComparison = categoryComparison.filter(
  (r) => (r.target_name ?? "").toLocaleLowerCase("tr").includes("banka"),
);

const report = [];
report.push("# Rehbermax Veri Kalitesi ve Organik Arama Denetimi");
report.push("");
report.push(`Rapor zamanı: ${fmtDate()}`);
report.push(`Veri kaynağı: ${data.source}`);
report.push("");
report.push(
  "> Bu rapor salt okunur bir denetimdir. Üretim veritabanına hiçbir kayıt yazılmadı, güncellenmedi veya silinmedi. Tüm öneriler önizleme ve manuel doğrulama içindir.",
);
report.push("");
report.push("## 1. Genel Bakış");
report.push("");
report.push(
  mdTable(
    ["Ölçüm", "Değer"],
    [
      ["Toplam firma", total.toLocaleString("tr-TR")],
      ["Yayında firma", published.length.toLocaleString("tr-TR")],
      ["Kategori", data.categories.length.toLocaleString("tr-TR")],
      ["Şehir", data.cities.length.toLocaleString("tr-TR")],
      ["Profil görüntülenme sayacı olan firma", viewsByCompany.size.toLocaleString("tr-TR")],
      ["Konum/ilçe/koordinat sorunu olan benzersiz firma", uniqueLocationCompanies.toLocaleString("tr-TR")],
      ["Tekrar adayı kayıt çifti", duplicatePairCount.toLocaleString("tr-TR")],
      ["Farklı şube grubu (aynı isim, farklı adres)", branchGroups.length.toLocaleString("tr-TR")],
      ["Kategori uyumsuzluğu şüphesi", categoryMismatchRows.length.toLocaleString("tr-TR")],
      ["Manuel doğrulama listesi satırı", manualUnique.length.toLocaleString("tr-TR")],
    ],
  ),
);
report.push("");
report.push("## 2. Eksik Alanlar");
report.push("");
report.push(
  mdTable(
    ["Alan", "Boş kayıt", "Oran"],
    [
      ["Telefon", missing.phone.length.toLocaleString("tr-TR"), `${((missing.phone.length / total) * 100).toFixed(1)}%`],
      ["Adres", missing.address.length.toLocaleString("tr-TR"), `${((missing.address.length / total) * 100).toFixed(1)}%`],
      ["Kategori", missing.category.length.toLocaleString("tr-TR"), `${((missing.category.length / total) * 100).toFixed(1)}%`],
      ["Açıklama", missing.description.length.toLocaleString("tr-TR"), `${missingDescriptionPct}%`],
      ["Koordinat", missing.coordinates.length.toLocaleString("tr-TR"), `${((missing.coordinates.length / total) * 100).toFixed(1)}%`],
    ],
  ),
);
report.push("");
report.push(
  "Telefon ve kategoride boş kayıt yok. En büyük eksik açıklama alanıdır; bu nedenle açıklama önerileri yalnız güvenilir mevcut verilerle ve öncelikli kayıtlarda üretildi. Tam liste: `eksik-alanlar.csv`.",
);
report.push("");
report.push("## 3. Konum, İlçe, Adres ve Koordinat Tutarlılığı");
report.push("");
report.push(
  mdTable(
    ["Sorun türü", "Kayıt"],
    [...locationSummary.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([type, count]) => [type, count.toLocaleString("tr-TR")]),
  ),
);
report.push("");
report.push(
  `Benzersiz etkilenen firma: **${uniqueLocationCompanies.toLocaleString("tr-TR")}**. En belirgin örnek Halkbank Ankara Ovacık Şubesi: kayıtlı ilçe **Akyurt**, adres sonu **Keçiören/Ankara** ve koordinat Keçiören/Ovacık ile uyumlu. Aynı adres sonu ile kayıtlı ilçe arasındaki uyuşmazlık tüm veride yaygındır; bir kısmı başka ilçe/il adının veya mahalle adının ilçe alanına yazılmasından (ör. Dikmen, Ayrancı) kaynaklanıyor. Tam liste: \`konum-sorunlari.csv\`. Aynı koordinatı paylaşan farklı adresler bilgi amaçlı \`koordinat-tekrarlari.csv\` içinde; bu tek başına hata sayılmadı.`,
);
report.push("");
report.push("## 4. Tekrarlı Kayıtlar ve Şube Ayrımı");
report.push("");
report.push(
  mdTable(
    ["Bulgu", "Sayı"],
    [
      ["Aynı isim + benzer adres / telefon adayı çifti", duplicatePairCount.toLocaleString("tr-TR")],
      ["Aynı isim + farklı adres/telefon (farklı şube olabilir)", branchGroups.length.toLocaleString("tr-TR")],
      ["Aynı adres + benzer isim (isim varyantı olabilir) adayı", sameAddressRows.length.toLocaleString("tr-TR")],
    ],
  ),
);
report.push("");
report.push(
  "Aynı isim + benzer adres kuralı uygulandı. Aynı isimli farklı şubeler (ör. Halkbank'ın farklı ilçelerdeki şubeleri, PTT'nin ilçe müdürlükleri) adres ve telefon farklı olduğu için **birleştirilmedi**; bunlar `farkli-sube-gruplari.csv` dosyasında ayrıca listelendi. Aynı binayı paylaşan farklı kurumlar (ör. aynı iş hanındaki farklı bankalar) tekrar sayılmadı. Tekrar adayları yalnız manuel doğrulama listesindedir.",
);
report.push("");
report.push("## 5. Benzer Kategoriler ve URL Koruması");
report.push("");
if (categoryComparison.length) {
  report.push(
    mdTable(
      ["Kategori", "Kayıt", "Hedef kategori", "Hedef kayıt", "Aynı kayıt", "Aynı adres", "Aynı telefon"],
      categoryComparison.map((r) => [
        `${r.category_name} (${r.category_slug})`,
        r.record_count.toLocaleString("tr-TR"),
        `${r.target_name} (${r.target_slug})`,
        r.target_record_count.toLocaleString("tr-TR"),
        r.same_id_overlap,
        r.same_address_overlap,
        r.same_phone_overlap,
      ]),
    ),
  );
  report.push("");
  if (semanticOverlapRows.length) {
    report.push("**Anlamsal kategori örtüşmesi:**");
    report.push("");
    report.push(
      mdTable(
        ["Bulgu", "Kaynak kategori", "Eşleşen kayıt", "Hedef kategori", "Öneri"],
        semanticOverlapRows.map((r) => [
          r.overlap_type,
          `${r.source_category} (toplam ${r.source_record_count})`,
          r.matching_record_count,
          `${r.target_category} (toplam ${r.target_record_count})`,
          r.recommendation,
        ]),
      ),
    );
    report.push("");
  }
  if (bankGroup) {
    report.push(
      `Banka kategorileri: **${categoryComparison
        .filter((r) => (r.target_name ?? "").toLocaleLowerCase("tr").includes("banka"))
        .map((r) => `${r.category_name} (${r.record_count})`)
        .concat(`${bankGroup.target.name} (${bankGroup.target.record_count})`)
        .join(", ")}**. Kayıtların kimlik, adres ve telefon kesişimi yok (aynı kayıt 0). Bu nedenle kategori birleştirmesi kayıt kaybı olmadan yapılabilir; ancak önce önizleme ve onay gerekir. Hedef slug \`bankalar-ve-banka-subeleri\` korunur; görünen ad "Bankalar ve Banka Şubeleri" olarak tekilleştirilebilir. Banka kategorisi dışında kalan "Enerya Aydın Kuşadası Müşteri Hizmetleri Ofisi" gibi kayıtlar için kategori ayrıca manuel doğrulanmalı.`,
    );
    report.push("");
  }
  report.push("**Öneri:**");
  report.push("");
  report.push(
    "- Kayıtları hedef kategoriye taşı (`category_id` güncellemesi). Firma slug/URL'leri değişmez; firma sayfası URL'leri korunur.",
  );
  report.push(
    "- Eski kategori URL'lerini silmeden önce 301 yönlendirme ekle: ör. `/kategori/bankalar-ve-banka-subeleri-3/` → `/kategori/bankalar-ve-banka-subeleri/`. Aynı kural boş `-2` kategorisi için de geçerli.",
  );
  report.push(
    "- Sitemap ve kategori listelerinde yalnız hedef slug'ı tut; eski slug'ları yönlendirme tablosunda sakla. Yönlendirmeler canlıda doğrulandıktan sonra boş kategori kaydı kaldırılabilir.",
  );
  report.push(
    "- Kategori adı değişikliği arama metnini tetikler (0031 trigger); birleştirme sonrası `search_text` güncellemesi ve sitemap yenilemesi yapılmalı.",
  );
} else {
  report.push("Benzer kategori grubu bulunamadı.");
}
report.push("");
report.push("## 6. Açıklama Üretimi");
report.push("");
report.push(
  `Boş açıklama: **${missing.description.length.toLocaleString("tr-TR")}** (%${missingDescriptionPct}). Açıklama motoru yalnız mevcut ad, kategori, il/ilçe, adresteki mahalle ve doğrulanmış hizmet etiketlerini kullanır; çalışma saati, telefon veya uydurma hizmet/konum bilgisi eklemez. Mahalle veya hizmet bilgisi olmayan kayıtlarda genel cümle üretilmedi; bu kayıtlar manuel doğrulamaya ayrıldı.`,
);
report.push("");
report.push(
  mdTable(
    ["Grup", "Açıklama önerisi", "İlçe düzeltmesi önerisi", "Manuel doğrulama"],
    [
      ["Yüksek gösterimli 8 sayfa", high8Proposal, high8District, high8Manual],
      ["Profil görüntülenmesi en yüksek 50 firma", top50WithProposal, top50DistrictFix, top50Manual],
    ],
  ),
);
report.push("");
report.push(
  `Üretilen toplam açıklama önerisi: **${allProposalTexts.length}**. Öneriler arası en yüksek benzerlik: **${(similarity.max * 100).toFixed(0)}%**, ortalama benzerlik: **${(similarity.avg * 100).toFixed(0)}%**. Tekrarlanan/şablon metinler ayıklandı; düşük özgünlükteki kayıtlar için açıklama üretilmedi.`,
);
report.push("");
report.push(
  "Örnek öneriler (tam liste `onizleme-degisiklikleri.json` ve `yuksek-gosterim-8.md` içinde):",
);
report.push("");
const sampleProposals = [...highTrafficResults, ...top50Results]
  .filter((r) => !r.missing && r.descriptionProposal)
  .slice(0, 6);
for (const result of sampleProposals) {
  report.push(`- **${result.company.name}**: ${result.descriptionProposal.text}`);
}
report.push("");
report.push("## 7. Yüksek Gösterimli 8 Sayfa – Kısa Sonuç");
report.push("");
report.push(
  mdTable(
    ["Sayfa", "Mevcut sorun", "Öneri", "Durum"],
    highTrafficResults.map((item) => {
      if (item.missing) return [item.query, "Kayıt bulunamadı", "-", "-"];
      const c = item.company;
      const issueText = item.issues.length ? item.issues.join(", ") : "Otomatik konum sorunu yok";
      const proposalText = item.changes.length
        ? item.changes
            .map((ch) =>
              ch.field === "description"
                ? "Açıklama önerisi"
                : ch.field === "district"
                  ? `İlçe: ${ch.current} → ${ch.proposed}`
                  : ch.field,
            )
            .join("; ")
        : item.categoryMismatch
          ? `Kategori şüphesi: ${item.categoryMismatch.suggested}`
          : "Değişiklik yok";
      return [c.name, issueText, proposalText, item.status];
    }),
  ),
);
report.push("");
report.push("Ayrıntılı tablo: `yuksek-gosterim-8.md`.");
report.push("");
report.push("## 8. İlk 50 Firma İyileştirme Taslağı");
report.push("");
report.push(
  `Seçim: yayındaki firmalar arasında profil görüntülenmesi en yüksek 50 firma (eşitlikte öne çıkanlar ve ada göre sıra). 50 firmanın **${top50Empty}** tanesinde açıklama boş. Taslakta her kayıt için mevcut veri, önerilen değişiklik ve doğrulama durumu vardır. Tam liste: \`ilk-50-taslak.csv\` ve \`ilk-50-taslak.json\`.`,
);
report.push("");
report.push("## 9. Önizleme ve Geri Alma");
report.push("");
report.push(
  `Önizleme değişiklikleri: **${previewChanges.length}** alan değişikliği (\`onizleme-degisiklikleri.json\`). Her değişiklikte mevcut değer, önerilen değer, gerekçe, doğrulama durumu ve geri alma değeri vardır. \`geri-alma.sql\` tüm bu değişiklikleri eski değerlerine döndüren UPDATE satırlarını içerir; **çalıştırılmadı**. Toplu güncelleme öncesi önce bu dosyadaki kayıtlar manuel doğrulanmalı, sonra tek transaction içinde uygulanmalı ve geri alma planı hazır tutulmalıdır.`,
);
report.push("");
report.push("## 10. Manuel Doğrulama Listesi");
report.push("");
report.push(
  `Toplam **${manualUnique.length.toLocaleString("tr-TR")}** satır: konum/ilçe/koordinat sorunları, tekrar adayları, kategori şüphesi ve güvenli açıklama üretilemeyen öncelikli kayıtlar. Dosya: \`manuel-dogrulama.csv\`. Öncelik sırası önce yüksek profil görüntülenmesi, sonra firma adıdır.`,
);
report.push("");
report.push("### Öncelikli manuel kontroller");
report.push("");
const priorityManual = [
  ...highTrafficResults
    .filter((r) => !r.missing && r.status === "manuel_doğrulama_gerekli")
    .map((r) => [
      r.company.name,
      r.issues.join(", ") || (r.categoryMismatch ? `kategori şüphesi: ${r.categoryMismatch.suggested}` : "açıklama için yeterli özgün veri yok"),
      r.proposedDistrict ? `İlçe önerisi: ${r.proposedDistrict}` : "Önce doğrulama",
    ]),
].slice(0, 10);
report.push(
  mdTable(
    ["Kayıt", "Neden", "Öneri"],
    priorityManual.length ? priorityManual : [["(yok)", "-", "-"]],
  ),
);
report.push("");
report.push("## 11. Sınırlamalar");
report.push("");
report.push(
  "- Koordinat doğrulaması adres bazlı çözümleme (geocoding) ile değil, il/ilçe medyanı ve adres sonu ile yapıldı. Harita üzerinde görsel kontrol önerilir.",
  "- Açıklama önerileri mevcut içerik motoru v6 ile üretildi; hiçbir yeni hizmet, saat, telefon veya kalite iddiası eklenmedi.",
  "- Tekrar tespiti adres benzerliği ve telefon eşleşmesine dayanır; otomatik birleştirme yapılmadı. Aynı binayı paylaşan farklı kurumlar tekrar sayılmadı.",
  "- Kategori uyumsuzluğu sezgileri yalnız manuel inceleme içindir; kesin hüküm değildir.",
  "- Rapor anlık görüntüdür; veri değiştikçe betik yeniden çalıştırılarak güncellenmelidir.",
);
report.push("");
report.push("## 12. Çıktı Dosyaları");
report.push("");
report.push(
  "- `RAPOR.md` — bu özet rapor\n- `konum-sorunlari.csv` — tüm konum/ilçe/adres/koordinat bulguları\n- `tekrar-adaylari.csv` — tekrar adayı çiftler\n- `farkli-sube-gruplari.csv` — birleştirilmeyen farklı şube grupları\n- `kategori-karsilastirma.csv` — benzer kategori karşılaştırması ve URL koruma notları\n- `kategori-ortusme.csv` — belediye/banka adlı kayıtların kategori örtüşmesi\n- `kategori-uyumsuzluklari.csv` — kategori şüphesi adayları\n- `eksik-alanlar.csv` — eksik alan listesi\n- `koordinat-tekrarlari.csv` — aynı koordinatı paylaşan farklı adresler (bilgi)\n- `yuksek-gosterim-8.md` — 8 yüksek gösterimli sayfanın değerlendirmesi\n- `ilk-50-taslak.csv` / `ilk-50-taslak.json` — ilk 50 firma taslağı\n- `manuel-dogrulama.csv` — manuel doğrulama listesi\n- `onizleme-degisiklikleri.json` — geri alınabilir değişiklik önizlemesi\n- `geri-alma.sql` — geri alma UPDATE planı (çalıştırılmadı)",
);
report.push("");
fs.writeFileSync(path.join(OUT, "RAPOR.md"), `${report.join("\n")}\n`, "utf8");

/* ---------- ÖZET ÇIKTI ---------- */

console.log("Rehbermax veri kalitesi denetimi tamamlandı (salt okunur).");
console.log(`Kaynak: ${data.source}`);
console.log({
  total,
  published: published.length,
  categories: data.categories.length,
  cities: data.cities.length,
  missing: Object.fromEntries(Object.entries(missing).map(([k, v]) => [k, v.length])),
  locationIssues: locationIssues.length,
  uniqueLocationCompanies,
  duplicatePairCount,
  branchGroups: branchGroups.length,
  sameAddressRows: sameAddressRows.length,
  categoryMismatch: categoryMismatchRows.length,
  manualUnique: manualUnique.length,
  high8Proposal,
  high8District,
  top50Empty,
  top50WithProposal,
  top50DistrictFix,
  previewChanges: previewChanges.length,
  proposalSimilarity: similarity,
});
console.log(`Raporlar: ${OUT}`);
