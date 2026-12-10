/**
 * TOPLU TARAMA KATEGORİ KATALOĞU
 *
 * Kategori listesi MÜMKÜN OLDUĞUNCA mevcut Rehbermax kategori sisteminden
 * (Supabase `categories`) üretilir. Yalnız rehberde henüz karşılığı olmayan
 * hedef kategoriler (banka, belediye, fabrika…) burada katalog olarak
 * tanımlanır; kullanıcı bunları mevcut kategori yönetimiyle (createCategory)
 * tek tıkla açar — kategori uydurulup firmware yazılmaz.
 *
 * Her seçenek kategori adıyla birlikte Google sorgusunda kullanılacak
 * arama kelimesini taşır ("Bankalar ve banka şubeleri" → "banka").
 */

import type { Category } from "./types";
import { normalizeSearch } from "./slug";

export interface BulkCatalogEntry {
  name: string;
  searchTerm: string;
  group: string;
}

export interface BulkCategoryOption {
  id: string;
  name: string;
  searchTerm: string;
  group: string;
  /** Katalogdan eşleşti mi (hedef kategori listesinde yer alıyor). */
  catalog: boolean;
}

export const CATEGORY_GROUP_ORDER = [
  "Kamu ve Kurumlar",
  "Sağlık",
  "Eğitim",
  "Finans ve Bankacılık",
  "Konaklama ve Turizm",
  "Yeme ve İçme",
  "Perakende ve Alışveriş",
  "Otomotiv ve Akaryakıt",
  "Sanayi ve Üretim",
  "Spor ve Yaşam",
  "Diğer Yerel İşletmeler",
] as const;

const GROUP_KEYWORDS: Array<{ group: string; keywords: string[] }> = [
  {
    group: "Kamu ve Kurumlar",
    keywords: [
      "kamu", "belediye", "valilik", "kaymakam", "emniyet", "karakol", "jandarma",
      "vergi", "nufus", "tapu", "mahkeme", "adliye", "noter", "ptt", "postane",
      "sgk", "iskur", "muftuluk", "kutuphane", "halk egitim", "kaymakamlik",
      "devlet dairesi", "kamu kurum",
    ],
  },
  {
    group: "Saglik",
    keywords: [
      "hastane", "klinik", "poliklinik", "eczane", "saglik", "dis", "dental",
      "veteriner", "optik", "fizyoterapi", "laboratuvar", "tip merkezi", "göz",
      "kbb", "ortopedi", "psikolog", "diyetisyen",
    ],
  },
  {
    group: "Egitim",
    keywords: [
      "okul", "universite", "kurs", "dershane", "kres", "anaokulu", "etut",
      "egitim", "akademi", "surucu", "yurt", "fakülte", "fakulte", "lise",
    ],
  },
  {
    group: "Finans ve Bankacılık",
    keywords: ["banka", "finans", "sigorta", "doviz", "faktoring", "leasing", "kredi"],
  },
  {
    group: "Konaklama ve Turizm",
    keywords: ["otel", "pansiyon", "motel", "tatil", "seyahat", "acente", "turizm", "resort", "kamp"],
  },
  {
    group: "Yeme ve İçme",
    keywords: [
      "restoran", "lokanta", "kafe", "cafe", "pastane", "firin", "fast food",
      "catering", "bufe", "yemek", "kebap", "pide", "kahve", "tatlici", "cay",
    ],
  },
  {
    group: "Perakende ve Alışveriş",
    keywords: [
      "market", "magaza", "avm", "alisveris", "zincir", "supermarket", "giyim",
      "butik", "elektronik", "mobilya", "kuyumcu", "petshop", "bakkal", "kasap",
    ],
  },
  {
    group: "Otomotiv ve Akaryakıt",
    keywords: [
      "akaryakıt", "petrol", "benzin", "oto", "arac", "lastik", "galeri",
      "tamir", "servis", "yikama", "otopark", "yedek parca",
    ],
  },
  {
    group: "Sanayi ve Üretim",
    keywords: [
      "fabrika", "sanayi", "uretim", "atolye", "matbaa", "tekstil", "kimya",
      "metal", "makine", "ambalaj", "plastik", "gida uretim", "tersane",
    ],
  },
  {
    group: "Spor ve Yaşam",
    keywords: [
      "spor", "fitness", "salon", "yuzme", "pilates", "yoga", "kuafor", "berber",
      "guzellik", "spa", "masaj", "dovme", "tirnak",
    ],
  },
];

/** Hedef kategoriler — rehberde yoksa mevcut kategori yönetimiyle açılır. */
export const BULK_CATALOG: BulkCatalogEntry[] = [
  { name: "Bankalar ve banka şubeleri", searchTerm: "banka", group: "Finans ve Bankacılık" },
  { name: "Kamu kurumları", searchTerm: "kamu kurumu", group: "Kamu ve Kurumlar" },
  { name: "Belediyeler", searchTerm: "belediye", group: "Kamu ve Kurumlar" },
  { name: "Hastaneler", searchTerm: "hastane", group: "Sağlık" },
  { name: "Üniversiteler", searchTerm: "üniversite", group: "Eğitim" },
  { name: "Okullar", searchTerm: "okul", group: "Eğitim" },
  { name: "Fabrikalar", searchTerm: "fabrika", group: "Sanayi ve Üretim" },
  { name: "Zincir mağazalar", searchTerm: "zincir mağaza", group: "Perakende ve Alışveriş" },
  { name: "Oteller", searchTerm: "otel", group: "Konaklama ve Turizm" },
  { name: "Restoranlar", searchTerm: "restoran", group: "Yeme ve İçme" },
  { name: "Marketler", searchTerm: "market", group: "Perakende ve Alışveriş" },
  { name: "Akaryakıt istasyonları", searchTerm: "akaryakıt istasyonu", group: "Otomotiv ve Akaryakıt" },
  { name: "Alışveriş merkezleri", searchTerm: "alışveriş merkezi", group: "Perakende ve Alışveriş" },
  { name: "Spor salonları", searchTerm: "spor salonu", group: "Spor ve Yaşam" },
];

const GROUP_TYPE: Record<string, string> = {
  Saglik: "Sağlık",
  Egitim: "Eğitim",
};

function groupLabel(group: string): string {
  return GROUP_TYPE[group] ?? group;
}

/** Kategori adını anlaşılır bir gruba yerleştirir (anahtar kelime eşleşmesi). */
export function categoryGroup(name: string): string {
  const needle = normalizeSearch(name);
  for (const rule of GROUP_KEYWORDS) {
    for (const keyword of rule.keywords) {
      if (needle.includes(keyword)) return groupLabel(rule.group);
    }
  }
  return "Diğer Yerel İşletmeler";
}

function matchesCatalog(categoryName: string, entry: BulkCatalogEntry): boolean {
  const a = normalizeSearch(categoryName);
  const b = normalizeSearch(entry.name);
  if (!a || !b) return false;
  if (a === b) return true;
  if (b.length >= 6 && a.includes(b)) return true;
  if (a.length >= 6 && b.includes(a)) return true;
  return false;
}

export interface BulkCategoryOptions {
  options: BulkCategoryOption[];
  /** Rehberde karşılığı olmayan hedef kategoriler (tek tıkla açılabilir). */
  missing: BulkCatalogEntry[];
}

export function buildCategoryOptions(categories: Category[]): BulkCategoryOptions {
  const options: BulkCategoryOption[] = categories.map((category) => ({
    id: category.id,
    name: category.name,
    searchTerm: category.name,
    group: categoryGroup(category.name),
    catalog: false,
  }));

  const missing: BulkCatalogEntry[] = [];
  for (const entry of BULK_CATALOG) {
    const hit = options.find((option) => matchesCatalog(option.name, entry));
    if (hit) {
      // Katalogdaki daha hedefli arama kelimesi korunur ("banka" vb.).
      hit.searchTerm = entry.searchTerm;
      hit.catalog = true;
    } else {
      missing.push(entry);
    }
  }

  options.sort((a, b) => {
    const ga = CATEGORY_GROUP_ORDER.indexOf(a.group as (typeof CATEGORY_GROUP_ORDER)[number]);
    const gb = CATEGORY_GROUP_ORDER.indexOf(b.group as (typeof CATEGORY_GROUP_ORDER)[number]);
    const order = (ga < 0 ? 99 : ga) - (gb < 0 ? 99 : gb);
    return order || a.name.localeCompare(b.name, "tr");
  });
  return { options, missing };
}

export function groupOptions(options: BulkCategoryOption[]): Array<{ group: string; items: BulkCategoryOption[] }> {
  const map = new Map<string, BulkCategoryOption[]>();
  for (const option of options) {
    const list = map.get(option.group) ?? [];
    list.push(option);
    map.set(option.group, list);
  }
  return [...map.entries()].map(([group, items]) => ({ group, items }));
}
