/*
 * OTOMATİK FİRMA İÇERİK MOTORU (Faz A/B) — v6
 *
 * Amaç: açıklaması boş firmalar için, YALNIZ kayıtlı verilerden Türkçe bir
 * tanıtım metni önermek. Motor metni hiçbir yere kendisi yazmaz; öneriyi
 * yönetici önizler, düzenler ve kabul ederse açıklama alanına uygulanır
 * (bkz. admin CompanyForm ve admin ContentStudio).
 *
 * v6: v5 mimarisi ve kategori eşlemeleri korunur; marka yazımı daha güvenli,
 * tek cümlede çift yüklem tekrarı kaldırıldı. Sürüm numarası, metin üretim
 * davranışı değiştiği için yükseltildi.
 *
 * v6 kapsam genişletmesi: ad + kategori + konum artık temel açıklama için
 * yeterlidir. Mahalle ve doğrulanmış hizmet metni zenginleştirir, üretimi
 * şart koşmaz. Mahalle yoksa tamlayan hâli ("Merkez'in") değil bulunma hâli
 * ("Merkez'de") kullanılır; mahalle varsa eski mahalleli kuruluşlar korunur.
 *
 * v5 kuralları (v4 mimarisi korunur, anlatım derinleştirilir):
 *  - Kategori, "perakende alanı / sağlık alanı / otomotiv alanı" gibi genel
 *    alan ifadeleriyle değil, kategoriye özgü doğal bir meslek/faaliyet adıyla
 *    anlatılır: "bir eczane", "bir mobilya mağazası", "bir kasap",
 *    "bir oto servisi", "bir emlak ofisi", "bir kurye ve lojistik firması" …
 *  - "faaliyet gösteriyor", "hizmet veriyor", "işletme" gibi ifadeler yalnız
 *    cümlenin doğal kuruluşu için gerekiyorsa kullanılır; kısa ve akıcı cümle
 *    tercih edilir.
 *  - Cümle kuruluşu aileye göre değişir (5 farklı yapı, aileye göre kaydırılır).
 *  - Firma adı güvenli tipografik normalizasyondan geçirilir; marka yazımı ve
 *    veritabanındaki ad korunur.
 *  - Telefon, çalışma saatleri ve açık adres metne girmez; adresten yalnız
 *    mahalle adı konum olarak kullanılır. Mahalle yoksa konum uydurulmaz.
 *  - Doğrulanmamış hizmet, kalite, deneyim, ürün, garanti, memnuniyet veya
 *    kuruluş yılı iddiası üretilmez; hizmet cümlesi yalnız doğrulanmış listeden
 *    kurulur. Kategori ya da firma adından hizmet çıkarılmaz.
 *  - Sabit kapanış cümlesi yoktur; metin taşıdığı bilgi bitince biter.
 *  - Yeterli veri yoksa açıklama ÜRETİLMEZ (null döner): ad + kategori + konum
 *    zorunludur. Mahalle ve doğrulanmış hizmet varsa metin zenginleşir; yoksa
 *    yalnız bu üç doğrulanmış bilgiyle temel tanıtım kurulur.
 *  - Çıktı deterministiktir: aynı girdi aynı metni verir; varyasyon yalnız
 *    `seed` (firma kimliği) hash'i ile seçilir, rastgelelik yoktur.
 *
 * Mevcut açıklamalar bu modül tarafından ASLA okunup değiştirilmez.
 */

export const CONTENT_ENGINE_VERSION = 6;
/**
 * Bunun altındaki metin "yetersiz" sayılır ve üretilmez. Eşik, mahalle ve hizmet
 * olmadan kurulan tam bir temel cümleyi (ad + tür + konum) eleyecek kadar
 * yüksek olmamalıdır; kısa adlı firmalar da öneri alabilir.
 */
export const MIN_CONTENT_LENGTH = 60;
export const MAX_CONTENT_LENGTH = 900;
export const MAX_SERVICES = 6;
const MAX_SERVICE_LENGTH = 60;
const MAX_NEIGHBORHOOD_LENGTH = 40;

export type ContentFamily =
  | "auto"
  | "health"
  | "beauty"
  | "food"
  | "logistics"
  | "lodging"
  | "education"
  | "professional"
  | "retail"
  | "construction"
  | "generic";

export type ContentField =
  | "name"
  | "category"
  | "location"
  | "address"
  | "phone"
  | "hours"
  | "services";

export type ContentInput = {
  name: string;
  categoryName?: string;
  cityName?: string;
  district?: string;
  address?: string;
  phone?: string;
  hours?: { weekday?: string; saturday?: string; sunday?: string };
  /** Yalnız doğrulanmış hizmetler; boş/verilmezse hizmet cümlesi kurulmaz. */
  services?: readonly string[] | null;
  /** Deterministik varyasyon tohumu (firma id/slug). Verilmezse ad+telefon. */
  seed?: string;
};

export type ContentProposal = {
  text: string;
  used: ContentField[];
  missing: ContentField[];
  family: ContentFamily;
  version: number;
};

/* ---------- Kategori aileleri (cümle kaydırma + hizmet kalıbı) ---------- */

type FamilyRule = {
  family: Exclude<ContentFamily, "generic">;
  keywords: readonly string[];
};

/** Sıra önemlidir: ilk eşleşen aile kazanır (oto, inşaattan önce gelir). */
const FAMILY_RULES: readonly FamilyRule[] = [
  {
    family: "auto",
    keywords: [
      "oto",
      "otomotiv",
      "araç",
      "lastik",
      "kaporta",
      "yedek parça",
      "oto yıkama",
      "motor",
    ],
  },
  {
    family: "health",
    keywords: [
      "eczane",
      "sağlık",
      "klinik",
      "poliklinik",
      "hastane",
      "diş",
      "fizyoterapi",
      "optik",
      "veteriner",
      "laboratuvar",
      "tıp",
    ],
  },
  {
    family: "beauty",
    keywords: ["kuaför", "güzellik", "berber", "estetik", "cilt", "spa", "tırnak", "saç"],
  },
  {
    family: "food",
    keywords: [
      "yemek",
      "restoran",
      "fast food",
      "kafe",
      "pastane",
      "fırın",
      "lokanta",
      "catering",
      "döner",
      "pizza",
      "tatlı",
      "çiğ köfte",
      "kahve",
    ],
  },
  {
    family: "logistics",
    keywords: ["nakliye", "lojistik", "kargo", "kurye", "taşıma", "depo", "evden eve"],
  },
  {
    family: "lodging",
    keywords: ["otel", "konaklama", "pansiyon", "hostel", "apart", "kamp"],
  },
  {
    family: "education",
    keywords: ["eğitim", "dershane", "kurs", "okul", "akademi", "özel ders", "sürücü"],
  },
  {
    family: "professional",
    keywords: [
      "emlak",
      "danışman",
      "temizlik",
      "halı yıkama",
      "muhasebe",
      "avukat",
      "sigorta",
      "hukuk",
      "finans",
      "kredi",
      "tur",
      "gezi",
      "seyahat",
      "ajans",
      "reklam",
      "yazılım",
      "bilişim",
      "yazılımcı",
      "prodüksiyon",
      "video",
      "tercüme",
    ],
  },
  {
    family: "retail",
    keywords: [
      "kuyumcu",
      "market",
      "bakkal",
      "şarküteri",
      "manav",
      "kasap",
      "ayakkabı",
      "cep telefonu",
      "mağaza",
      "tuhafiye",
      "hırdavat",
      "tesisat",
      "giyim",
      "hediyelik",
      "çiçek",
      "petshop",
      "kitap",
      "kırtasiye",
      "mobilya",
      "elektronik",
      "kozmetik",
    ],
  },
  {
    family: "construction",
    keywords: [
      "inşaat",
      "yapı",
      "mimarlık",
      "tadilat",
      "dekorasyon",
      "marangoz",
      "çatı",
      "cam",
      "seramik",
    ],
  },
];

/**
 * Kategoriye özgü doğal tanım: "bir eczane", "bir kasap", "bir mobilya
 * mağazası" … Sıra önemlidir: en özel eşleşme önce gelir.
 */
const CATEGORY_NOUNS: ReadonlyArray<{ keywords: readonly string[]; noun: string }> = [
  // Sağlık
  { keywords: ["eczane"], noun: "eczane" },
  { keywords: ["diş"], noun: "diş kliniği" },
  { keywords: ["veteriner"], noun: "veteriner kliniği" },
  { keywords: ["optik"], noun: "optik mağazası" },
  { keywords: ["fizyoterapi"], noun: "fizyoterapi merkezi" },
  { keywords: ["laboratuvar"], noun: "laboratuvar" },
  { keywords: ["poliklinik"], noun: "poliklinik" },
  { keywords: ["hastane"], noun: "hastane" },
  { keywords: ["klinik"], noun: "klinik" },
  // Otomotiv
  { keywords: ["galeri", "araç alım satım"], noun: "oto galerisi" },
  { keywords: ["kaporta", "boya"], noun: "kaporta ve boya atölyesi" },
  { keywords: ["lastik"], noun: "lastikçi" },
  { keywords: ["yedek parça"], noun: "yedek parça mağazası" },
  { keywords: ["oto yıkama"], noun: "oto yıkama işletmesi" },
  { keywords: ["kiralama"], noun: "oto kiralama firması" },
  { keywords: ["tamir", "servis"], noun: "oto servisi" },
  // Güzellik
  { keywords: ["pet kuaför"], noun: "pet kuaförü" },
  { keywords: ["saç ekimi"], noun: "saç ekimi merkezi" },
  { keywords: ["kuaför"], noun: "kuaför" },
  { keywords: ["berber"], noun: "berber" },
  { keywords: ["tırnak"], noun: "tırnak stüdyosu" },
  { keywords: ["güzellik", "estetik", "cilt", "spa"], noun: "güzellik merkezi" },
  // Yeme-içme
  { keywords: ["fast food"], noun: "fast food işletmesi" },
  { keywords: ["pizza"], noun: "pizza restoranı" },
  { keywords: ["döner"], noun: "döner salonu" },
  { keywords: ["çiğ köfte"], noun: "çiğ köfte salonu" },
  { keywords: ["kafe", "kahve"], noun: "kafe" },
  { keywords: ["pastane", "tatlı"], noun: "pastane" },
  { keywords: ["fırın"], noun: "fırın" },
  { keywords: ["lokanta", "restoran"], noun: "restoran" },
  { keywords: ["catering"], noun: "catering firması" },
  // Perakende
  { keywords: ["mobilya"], noun: "mobilya mağazası" },
  { keywords: ["kozmetik"], noun: "kozmetik mağazası" },
  { keywords: ["kuyumcu"], noun: "kuyumcu" },
  { keywords: ["kasap"], noun: "kasap" },
  { keywords: ["şarküteri"], noun: "şarküteri" },
  { keywords: ["market"], noun: "market" },
  { keywords: ["bakkal"], noun: "bakkal" },
  { keywords: ["manav"], noun: "manav" },
  { keywords: ["çiçek"], noun: "çiçekçi" },
  { keywords: ["petshop"], noun: "petshop" },
  { keywords: ["kitap", "kırtasiye"], noun: "kitap ve kırtasiye mağazası" },
  { keywords: ["ayakkabı"], noun: "ayakkabı mağazası" },
  { keywords: ["cep telefonu"], noun: "cep telefonu mağazası" },
  { keywords: ["giyim"], noun: "giyim mağazası" },
  { keywords: ["elektronik"], noun: "elektronik mağazası" },
  { keywords: ["hırdavat"], noun: "hırdavatçı" },
  { keywords: ["tesisat"], noun: "tesisatçı" },
  { keywords: ["tuhafiye"], noun: "tuhafiye" },
  { keywords: ["hediyelik"], noun: "hediyelik eşya mağazası" },
  { keywords: ["halı yıkama"], noun: "halı yıkama firması" },
  { keywords: ["temizlik"], noun: "temizlik firması" },
  { keywords: ["mağaza"], noun: "mağaza" },
  // Lojistik
  { keywords: ["kurye"], noun: "kurye firması" },
  { keywords: ["kargo"], noun: "kargo firması" },
  { keywords: ["nakliye", "lojistik", "taşıma", "evden eve"], noun: "nakliye ve lojistik firması" },
  { keywords: ["depo"], noun: "depolama tesisi" },
  // Profesyonel hizmetler
  { keywords: ["emlak danışman"], noun: "emlak danışmanlığı" },
  // Banka, noter, kamu ve yapı sistemleri kategorilerinde doğal tanım
  { keywords: ["noter"], noun: "noterlik" },
  { keywords: ["banka"], noun: "banka" },
  { keywords: ["kamu kurum"], noun: "kamu kurumu" },
  { keywords: ["sağlık kuruluşu"], noun: "sağlık kuruluşu" },
  { keywords: ["pvc", "alüminyum"], noun: "PVC, cam ve alüminyum sistemleri firması" },
  { keywords: ["emlak"], noun: "emlak ofisi" },
  { keywords: ["seyahat acentesi"], noun: "turizm acentesi" },
  { keywords: ["tur", "gezi"], noun: "tur organizasyon firması" },
  { keywords: ["muhasebe"], noun: "muhasebe ofisi" },
  { keywords: ["avukat", "hukuk"], noun: "hukuk bürosu" },
  { keywords: ["sigorta"], noun: "sigorta acentesi" },
  { keywords: ["finans", "kredi"], noun: "finans ve kredi danışmanlığı firması" },
  { keywords: ["yazılım", "bilişim"], noun: "yazılım firması" },
  { keywords: ["reklam", "ajans"], noun: "reklam ajansı" },
  { keywords: ["prodüksiyon", "video"], noun: "video ve prodüksiyon stüdyosu" },
  { keywords: ["tercüme"], noun: "tercüme bürosu" },
  { keywords: ["danışman"], noun: "danışmanlık firması" },
  // Eğitim / konaklama / davet / inşaat
  { keywords: ["sürücü"], noun: "sürücü kursu" },
  { keywords: ["özel ders"], noun: "özel ders merkezi" },
  { keywords: ["kurs", "dershane", "eğitim", "akademi"], noun: "eğitim kurumu" },
  { keywords: ["okul"], noun: "okul" },
  { keywords: ["otel"], noun: "otel" },
  { keywords: ["apart"], noun: "apart otel" },
  { keywords: ["pansiyon"], noun: "pansiyon" },
  { keywords: ["hostel"], noun: "hostel" },
  { keywords: ["kamp"], noun: "kamp alanı" },
  { keywords: ["spor salonu"], noun: "spor salonu" },
  { keywords: ["düğün salonu"], noun: "düğün salonu" },
  { keywords: ["mimarlık"], noun: "mimarlık ofisi" },
  { keywords: ["tadilat", "dekorasyon"], noun: "tadilat ve dekorasyon firması" },
  { keywords: ["marangoz"], noun: "marangoz atölyesi" },
  { keywords: ["inşaat", "yapı"], noun: "inşaat firması" },
];

/** Hizmet listesinin kategoriye uygun, doğal biçimde anlatıldığı kalıplar. */
const SERVICE_SENTENCES: Record<ContentFamily, (list: string) => string> = {
  food: (list) => `Hizmetlerinde ${list} bulunuyor.`,
  health: (list) => `Hizmetler arasında ${list} yer alıyor.`,
  auto: (list) => `Bakım ve onarımda ${list} yapılıyor.`,
  beauty: (list) => `${list} hizmetleri veriliyor.`,
  retail: (list) => `Satışta ${list} bulunuyor.`,
  logistics: (list) => `${list} hizmetleri sunuluyor.`,
  lodging: (list) => `Konaklama tarafında ${list} sunuluyor.`,
  education: (list) => `${list} eğitimleri veriliyor.`,
  professional: (list) => `${list} konularında hizmet veriliyor.`,
  construction: (list) => `${list} işleri yapılıyor.`,
  generic: (list) => `Hizmetler arasında ${list} bulunuyor.`,
};

/** Aile sırası: cümle kalıbı başlangıcı aileye göre kaydırılır. */
const FAMILY_ORDER: readonly ContentFamily[] = [
  "food",
  "health",
  "auto",
  "beauty",
  "retail",
  "logistics",
  "lodging",
  "education",
  "professional",
  "construction",
  "generic",
];

/* ---------- Yardımcılar ---------- */

function clean(value: string | undefined | null): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function fold(value: string): string {
  return clean(value).toLocaleLowerCase("tr");
}

/** Tek kelimelik anahtar sözcükler kelime başında eşleşir ("oto" ≠ "fotoğraf"). */
function hasKeyword(text: string, keyword: string): boolean {
  if (keyword.includes(" ")) return text.includes(keyword);
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|\\s)${escaped}`).test(text);
}

function familyOf(categoryName: string): ContentFamily {
  const text = fold(categoryName);
  for (const rule of FAMILY_RULES) {
    if (rule.keywords.some((keyword) => hasKeyword(text, keyword))) return rule.family;
  }
  return "generic";
}

/** Kuruluş türüyle biten kategorilerde "işletmesi" tekrarı eklenmez. */
const ESTABLISHMENT_SUFFIX =
  /(şirketi|şirket|firması|firma|ofisi|ofis|mağazası|mağaza|salonu|salon|merkezi|merkez|kliniği|klinik|atölyesi|atölye|tesisi|tesis|dükkânı|dükkân|dukkanı|dukkan|oteli|otel|kursu|kurs|kurumu|alanı)$/u;

/** Çoğul kategori ekini güvenle tekleştirir ("Ayakkabıcılar" → "ayakkabıcı"). */
function singularizeCategory(text: string): string {
  const stripped = text.replace(/(ları|leri|lar|ler)$/u, "");
  return stripped.length >= 3 ? stripped : text;
}

/**
 * Kategoriye özgü doğal tanım; eşleme yoksa kategori adı güvenli biçimde
 * kullanılır (çoğul eki atılır, kuruluş türü varsa "işletmesi" eklenmez).
 */
export function describeCategory(categoryName: string): string {
  const text = fold(categoryName);
  for (const entry of CATEGORY_NOUNS) {
    if (entry.keywords.some((keyword) => hasKeyword(text, keyword))) return entry.noun;
  }
  const normalized = singularizeCategory(text);
  if (ESTABLISHMENT_SUFFIX.test(normalized)) return normalized;
  return `${normalized} işletmesi`;
}

/* ---------- Firma adı normalizasyonu ---------- */

const NAME_CONNECTORS = new Set(["ve", "ile", "için", "&", "of", "the", "de", "da", "ki"]);

function upperFirstTr(word: string): string {
  const chars = [...word];
  const first = chars.shift() ?? "";
  const mapped = first === "i" ? "İ" : first === "ı" ? "I" : first.toLocaleUpperCase("tr");
  return mapped + chars.join("");
}

function titleCaseWord(word: string): string {
  return word
    .split("-")
    .map((part) => (part ? upperFirstTr(part) : part))
    .join("-");
}

function isAllLowerWord(word: string): boolean {
  return /^[a-zçğıöşü]+$/.test(word);
}

/** Bilinen marka yazımları olduğu gibi korunur (liste küçük tutulur). */
const BRAND_SPELLINGS = new Set(["getir", "bim", "trendyol", "a101", "lc waikiki", "opet"]);

/**
 * Firma adını metne uygun biçime getirir; veritabanına yazmaz.
 * - Fazla boşluklar temizlenir.
 * - Tamamen küçük harfli adlar Türkçe kurallarla başlık biçimine çevrilir.
 * - Tamamen BÜYÜK harfli adlar başlık biçimine çevrilir; ancak tek kelimelik
 *   adlar ile tamamı kısa kelimelerden oluşan adlar marka/kısaltma kabul
 *   edilip özgün yazımıyla korunur ("TURKCELL", "LCW", "MNG KARGO").
 * - Karışık yazımda yalnız açıkça küçük kalmış düz kelimeler düzeltilir;
 *   marka yazımları (ör. "iPhone", "e-ticaret") korunur.
 */
export function normalizeCompanyName(value: string): string {
  const name = clean(value);
  if (!name) return "";
  if (BRAND_SPELLINGS.has(fold(name))) return name;

  const words = name.split(" ");
  const hasUpper = /[A-ZÇĞİÖŞÜ]/.test(name);
  const letters = name.replace(/[^\p{L}]/gu, "");

  if (!hasUpper && letters) {
    return words
      .map((word) =>
        NAME_CONNECTORS.has(fold(word)) || !isAllLowerWord(fold(word))
          ? word
          : titleCaseWord(word),
      )
      .join(" ");
  }

  const isAllCaps =
    letters.length > 3 && letters === letters.toLocaleUpperCase("tr") && /[A-ZÇĞİÖŞÜ]/.test(letters);
  if (isAllCaps) {
    // Özgün BÜYÜK yazım marka kabul edilir: tek kelimelik adlar (TURKCELL,
    // ADESE, OPET) ve tamamı kısa kelimelerden oluşan adlar (MNG KARGO, LCW).
    // Emin olunmayan yazımda özgün adı korumak, yanlış küçültmekten iyidir.
    if (!name.includes(" ") || words.every((word) => word.length <= 5)) return name;

    return words
      .map((word) => {
        // Kısa Latin kısaltmalar (ABC, PRP, TSE …) özgün yazımıyla korunur.
        if (/^[A-Z0-9]{2,3}$/.test(word)) return word;
        // Türkçe I/İ belirsizliği: kelimede İ varsa ASCII I "i" sayılır
        // ("İNCI" → "inci" → "İnci"); aksi halde Türkçe küçültme uygulanır.
        const lower =
          word.includes("İ") && word.includes("I")
            ? word.replace(/I/g, "i").toLocaleLowerCase("tr")
            : word.toLocaleLowerCase("tr");
        return NAME_CONNECTORS.has(fold(word)) ? lower : titleCaseWord(lower);
      })
      .join(" ");
  }

  // Karışık yazım: yalnız GERÇEKTEN tamamı küçük yazılmış düz kelimeler
  // düzeltilir; marka yazımları ("iPhone", "e-ticaret") korunur.
  return words
    .map((word) => {
      const lower = fold(word);
      if (NAME_CONNECTORS.has(lower)) return word;
      const isPlainLower = word === lower && isAllLowerWord(lower) && lower.length > 1;
      return isPlainLower ? titleCaseWord(word) : word;
    })
    .join(" ");
}

/* ---------- Türkçe ekler ---------- */

const VOWELS = "aeıioöuü";
const FRONT_VOWELS = "eiöü";
const ROUNDED_VOWELS = "oöuü";
const HARD_ENDINGS = "pçtkfhsş";

function lastVowelOf(word: string): string {
  const text = fold(word).replace(/[^a-zçğıöşü]/g, "");
  return [...text].reverse().find((char) => VOWELS.includes(char)) ?? "a";
}

/** Bulunma hâli: "Merkez'de", "Sivas'ta", "Kadıköy'de". */
function locativeSuffix(word: string): string {
  const text = fold(word).replace(/[^a-zçğıöşü]/g, "");
  const lastChar = text.slice(-1);
  const front = FRONT_VOWELS.includes(lastVowelOf(word));
  const hard = HARD_ENDINGS.includes(lastChar);
  if (front) return hard ? "te" : "de";
  return hard ? "ta" : "da";
}

/** Tamlayan hâli: "Merkez'in", "Afyonkarahisar'ın", "Kadıköy'ün". */
function genitiveSuffix(word: string): string {
  const text = fold(word).replace(/[^a-zçğıöşü]/g, "");
  const endsWithVowel = VOWELS.includes(text.slice(-1));
  const vowel = lastVowelOf(word);
  const rounded = ROUNDED_VOWELS.includes(vowel);
  const front = FRONT_VOWELS.includes(vowel);
  const base = front ? (rounded ? "ün" : "in") : rounded ? "un" : "ın";
  return endsWithVowel ? `n${base}` : base;
}

function withLocative(phrase: string): string {
  return `${phrase}'${locativeSuffix(phrase)}`;
}

function withGenitive(phrase: string): string {
  return `${phrase}'${genitiveSuffix(phrase)}`;
}

function locationText(input: Pick<ContentInput, "cityName" | "district">): string {
  return [clean(input.cityName), clean(input.district)].filter(Boolean).join(" / ");
}

/** "Afyonkarahisar Merkez'de" / yalnız şehir varsa "Afyonkarahisar'da". */
function locativePlace(input: Pick<ContentInput, "cityName" | "district">): string {
  const city = clean(input.cityName);
  const district = clean(input.district);
  if (district) return `${city ? `${city} ` : ""}${withLocative(district)}`;
  return city ? withLocative(city) : "";
}

/** "Afyonkarahisar Merkez'in" / yalnız şehir varsa "Afyonkarahisar'ın". */
function genitivePlace(input: Pick<ContentInput, "cityName" | "district">): string {
  const city = clean(input.cityName);
  const district = clean(input.district);
  if (district) return `${city ? `${city} ` : ""}${withGenitive(district)}`;
  return city ? withGenitive(city) : "";
}

/**
 * Mahalle etiketi: "Mahallesi", "Mahalle", "Mah." ve bitişik "Mah.Şehit"
 * yazımları. "Mah." kısaltması bitişik yazılabildiği için sonunda sınır
 * aranmaz; sözcük hâlleri ise sözcük sonunda bitmelidir ("Mahalleler" değil).
 * "mahalesi" yalnız adresten önce bir ad geldiğinde eşleşir (yazım hatası
 * tahmin edilmez).
 */
const NEIGHBORHOOD_PATTERN =
  /([\p{L}\d][\p{L}\d'.-]*(?:\s+[\p{L}\d'.-]+)*?)\s+(?:mahall(?:esi|e)(?=$|[\s,.])|mahalesi(?=$|[\s,.])|mah\.)/u;

/** Tamamı büyük yazılmış adı başlık biçimine çevirir ("BURMALI" → "Burmalı"). */
function toDisplayCase(value: string): string {
  const letters = value.replace(/[^\p{L}]/gu, "");
  if (!letters || letters !== letters.toLocaleUpperCase("tr")) return value;
  return value
    .split(" ")
    .map((word) => (word ? titleCaseWord(word.toLocaleLowerCase("tr")) : word))
    .join(" ");
}

/**
 * Adresten yalnız mahalle adını çıkarır; açık adres metne yazılmaz.
 * Türkçe büyük harf (İ, I, Ş, Ğ) eşleşsin diye adres Türkçe kurallarla
 * küçültülerek aranır; küçültme karakter sayısını koruduğu için mahalle adı
 * yine orijinal metinden alınır (veri değiştirilmez, yalnız okunur).
 */
function neighborhoodOf(address: string): string | null {
  const text = clean(address);
  if (!text) return null;
  const lowered = text.toLocaleLowerCase("tr");
  const match = lowered.match(NEIGHBORHOOD_PATTERN);
  const found = match?.[1];
  if (!match || match.index === undefined || !found) return null;

  const start = match.index + match[0].indexOf(found);
  const raw =
    lowered.length === text.length
      ? clean(text.slice(start, start + found.length))
      : clean(found);
  if (!raw || raw.length > MAX_NEIGHBORHOOD_LENGTH) return null;
  return toDisplayCase(raw);
}

function hasHours(hours?: ContentInput["hours"]): boolean {
  if (!hours) return false;
  const day = (value: string | undefined) => fold(value ?? "").replace(/\s/g, "");
  const sunday = day(hours.sunday);
  const closed = sunday === "kapalı" || sunday === "kapali" || sunday === "closed" || sunday === "yok";
  return Boolean(clean(hours.weekday) || clean(hours.saturday) || (sunday && !closed));
}

function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Doğrulanmış hizmet listesini normalize eder: boşlukları sadeleştirir,
 * tekrarları (büyük/küçük harf duyarsız) atar, en fazla 6 kısa etiket tutar.
 * Dizi ya da virgülle ayrılmış metin kabul edilir.
 */
export function normalizeServices(input?: readonly string[] | string | null): string[] {
  const raw = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input.split(/[,;\n•]/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const value = clean(typeof item === "string" ? item : "").replace(/[.\s]+$/, "");
    if (!value || value.length > MAX_SERVICE_LENGTH) continue;
    const key = fold(value);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= MAX_SERVICES) break;
  }
  return out;
}

function joinList(items: readonly string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} ve ${items[items.length - 1]}`;
}

function tokensOf(value: string): Set<string> {
  return new Set(
    fold(value)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((token) => token.length > 2),
  );
}

/**
 * İki açıklama arasındaki token benzerliği (Jaccard, 0–1). Toplu üretimde
 * birbirine çok benzeyen metinleri ayırmak için kullanılır.
 */
export function contentSimilarity(a: string, b: string): number {
  const left = tokensOf(a);
  const right = tokensOf(b);
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection += 1;
  return intersection / (left.size + right.size - intersection);
}

/* ---------- Cümle kalıpları ---------- */

type SentenceContext = {
  name: string;
  /** "bir eczane", "bir mobilya mağazası" … */
  noun: string;
  /** "Afyonkarahisar Merkez'de … Mahallesi'nde" (mahalle yoksa yalnız konum). */
  locativeWithNeighborhood: string;
  /**
   * "Afyonkarahisar Merkez'in … Mahallesi'nde"; mahalle yoksa tamlayan hâli
   * tek başına kurulamadığı için bulunma hâli ("… Merkez'de") verilir.
   */
  genitiveWithNeighborhood: string;
};

/** "bir eczane" → "eczane" (başka sözcüklerde dokunmaz). */
function stripArticle(noun: string): string {
  return noun.replace(/^bir /, "");
}

/**
 * Dört cümle yapısı; her biri tek yüklemli, tamamlanmış bir cümledir
 * ("bulunuyor ve … hizmet veriyor" gibi çift yüklem tekrarı kullanılmaz).
 */
const SENTENCE_BUILDERS: ReadonlyArray<(ctx: SentenceContext) => string> = [
  // 1) Ad + tamlayan konum + "bir … olarak hizmet veriyor"
  ({ name, genitiveWithNeighborhood, noun }) =>
    `${name}, ${genitiveWithNeighborhood} ${noun} olarak hizmet veriyor.`,
  // 2) Ad + bulunma konum + "bir … olarak hizmet veriyor"
  ({ name, locativeWithNeighborhood, noun }) =>
    `${name}, ${locativeWithNeighborhood} ${noun} olarak hizmet veriyor.`,
  // 3) Tanımla başlayan cümle: "Bir … olan"
  ({ name, locativeWithNeighborhood, noun }) =>
    `Bir ${stripArticle(noun)} olan ${name}, ${locativeWithNeighborhood} hizmet veriyor.`,
  // 4) Tanımla başlayan cümle: "Bir … olan" + tamlayan konum
  ({ name, genitiveWithNeighborhood, noun }) =>
    `Bir ${stripArticle(noun)} olan ${name}, ${genitiveWithNeighborhood} bulunuyor.`,
];

/* ---------- Üretim ---------- */

/**
 * Firma için açıklama önerisi üretir.
 * Ad, kategori veya konum yoksa `null` döner. Mahalle ve doğrulanmış hizmet
 * metni zenginleştirir; yoksa ad + tür + konumdan oluşan temel cümle kurulur.
 */
export function buildCompanyContent(
  input: ContentInput,
  options: { avoid?: readonly string[] } = {},
): ContentProposal | null {
  const name = normalizeCompanyName(input.name);
  const category = clean(input.categoryName);
  const location = locationText(input);
  if (!name || !category || !location) return null;

  const address = clean(input.address);
  const neighborhood = neighborhoodOf(address);
  const services = normalizeServices(input.services);

  // Ad + kategori + konum temel açıklama için yeterlidir; mahalle ve hizmet
  // varsa metin zenginleşir, yoksa yalnız doğrulanmış bu üç bilgi kullanılır.
  const family = familyOf(category);
  const noun = `bir ${describeCategory(category)}`;
  const locative = locativePlace(input);
  const genitive = genitivePlace(input);
  const locativeWithNeighborhood = neighborhood
    ? `${locative} ${neighborhood} Mahallesi'nde`
    : locative;
  // Mahalle yoksa tamlayan hâli tek başına kullanılamaz ("Merkez'in bulunuyor"
  // dilbilgisi dışıdır); bu durumda bulunma hâli yedek olur.
  const genitiveWithNeighborhood = neighborhood
    ? `${genitive} ${neighborhood} Mahallesi'nde`
    : locative;

  const context: SentenceContext = {
    name,
    noun,
    locativeWithNeighborhood,
    genitiveWithNeighborhood,
  };

  // Aileye göre farklı kalıptan başlanır: her kategori aynı kuruluşla açılmaz.
  const offset = Math.max(0, FAMILY_ORDER.indexOf(family)) % SENTENCE_BUILDERS.length;
  const ordered = [
    ...SENTENCE_BUILDERS.slice(offset),
    ...SENTENCE_BUILDERS.slice(0, offset),
  ];

  const serviceSentence = services.length
    ? SERVICE_SENTENCES[family](joinList(services))
    : null;

  // Mahalle yoksa iki kalıp aynı cümleyi üretebilir; tekrarlar ayıklanır.
  const variants = [
    ...new Set(
      ordered
        .map((build) =>
          [build(context), serviceSentence].filter((part): part is string => Boolean(part)).join(" "),
        )
        .filter((text) => text.length >= MIN_CONTENT_LENGTH),
    ),
  ];
  if (!variants.length) return null;

  // Deterministik seçim: hash'in işaret ettiği varyanttan başla; `avoid`
  // verilmişse benzerliği en düşük varyant tercih edilir (eşitlikte hash sırası).
  const seed = clean(input.seed) || `${name}|${clean(input.phone)}|${location}`;
  const start = hash(seed) % variants.length;
  const avoid = (options.avoid ?? []).map((text) => clean(text)).filter(Boolean);

  let chosen = variants[start] ?? variants[0] ?? "";
  if (avoid.length) {
    let bestScore = Infinity;
    for (let i = 0; i < variants.length; i += 1) {
      const candidate = variants[(start + i) % variants.length] ?? "";
      const score = Math.max(...avoid.map((text) => contentSimilarity(candidate, text)));
      if (score < bestScore - 1e-9) {
        bestScore = score;
        chosen = candidate;
      }
    }
  }

  if (!chosen.trim()) return null;

  const used: ContentField[] = ["name", "category", "location"];
  if (neighborhood) used.push("address");
  if (services.length) used.push("services");

  // `missing` yöneticiye "kayıtta yok" olarak gösterilir; yalnız gerçekten
  // girilmemiş alanlar listelenir.
  const missing: ContentField[] = [];
  if (!address) missing.push("address");
  if (!clean(input.phone)) missing.push("phone");
  if (!hasHours(input.hours)) missing.push("hours");
  if (!services.length) missing.push("services");

  return {
    text: chosen.slice(0, MAX_CONTENT_LENGTH),
    used,
    missing,
    family,
    version: CONTENT_ENGINE_VERSION,
  };
}

/**
 * Toplu üretim ekranı için uygunluk özeti: öneri üretilebiliyor mu, üretilemiyorsa
 * hangi doğrulanmış alanlar eksik?
 */
export function contentEligibility(input: ContentInput): {
  eligible: boolean;
  missing: ContentField[];
} {
  const proposal = buildCompanyContent(input);
  if (proposal) return { eligible: true, missing: [] };

  const missing: ContentField[] = [];
  if (!clean(input.name)) missing.push("name");
  if (!clean(input.categoryName)) missing.push("category");
  if (!locationText(input)) missing.push("location");
  if (missing.length) return { eligible: false, missing };

  if (!clean(input.address)) missing.push("address");
  if (!clean(input.phone)) missing.push("phone");
  if (!hasHours(input.hours)) missing.push("hours");
  if (!normalizeServices(input.services).length) missing.push("services");
  return { eligible: false, missing };
}
