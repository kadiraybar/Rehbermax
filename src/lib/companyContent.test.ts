import { describe, expect, it } from "vitest";
import {
  CONTENT_ENGINE_VERSION,
  MAX_SERVICES,
  MIN_CONTENT_LENGTH,
  buildCompanyContent,
  contentEligibility,
  contentSimilarity,
  describeCategory,
  normalizeCompanyName,
  normalizeServices,
} from "./companyContent";

const hours = { weekday: "09:00 - 18:00", saturday: "09:00 - 16:00", sunday: "Kapalı" };

const base = {
  name: "Aftek Oto Tamir ve Bakım",
  categoryName: "Oto Tamir ve Servis",
  cityName: "Afyonkarahisar",
  district: "Merkez",
  address: "Dörtyol Mah. Sanayi Cad. No 12",
  phone: "0272 000 00 00",
  hours,
};

const durumle = {
  name: "Dürümle",
  categoryName: "Fast Food",
  cityName: "Afyonkarahisar",
  district: "Merkez",
  address: "Güvenevler Mahallesi, 1234. Sokak No: 5",
};

/** Canlı veriden alınan gerçek ad/kategori/mahalle örnekleri. */
const liveSamples = [
  { name: "Doyum fast food", categoryName: "Fast Food", address: "Örnekevler mah. Gelincik sk 4/a" },
  { name: "Ertunç Eczanesi", categoryName: "Eczaneler", address: "Osman Gazi Mahallesi, 1546. Sk." },
  { name: "İnci Saç Ekimi ve PRP Merkezi", categoryName: "Güzellik Merkezleri", address: "Marulcu Mah., Kurtuluş cd." },
  { name: "Akyol Araç Tamir ve Servisi", categoryName: "Oto Tamir ve Servis", address: "Güvenevler Mah., 1. Küçük sanayi sitesi" },
  { name: "BiPaket Kurye Hizmetleri", categoryName: "Nakliye ve Lojistik", address: "Erenler Mah., 2777. Sok" },
  { name: "İdeal Gayrimenkul & Yatırım", categoryName: "Emlak Ofisleri", address: "Selçuklu Mah." },
  { name: "Afyon Ahmet ipek Sucukları merkez", categoryName: "Kasaplar", address: "Burmalı mahallesi millet caddesi" },
  { name: "Ünal Mobilya", categoryName: "Mobilya Mağazaları", address: "Eşrefpaşa Mah." },
  { name: "Kahya Oto Boya Oto Alım Satım", categoryName: "Oto Kaporta ve Boya", address: "Veysel Karani Mah." },
  { name: "Sivrikaya Turizm Hac & Umre", categoryName: "Tur ve Gezi Organizasyonları", address: "Fakıpaşa Mah." },
].map((sample) => ({
  ...sample,
  cityName: "Afyonkarahisar",
  district: "Merkez",
}));

/** Katalog dili: veritabanı alanlarının cümleye dökülmüş hâli. */
const CATALOG_LANGUAGE =
  /bu sayfada|kayıt ayrıntı|firma kaydı|kayıtlı hizmet|iletişim bilgileri|güncel bilgiler|kategorisinde|ulaşabilirsiniz/i;

/** Gereksiz genel niteleme ve alan ifadeleri (v5'te hiçbiri üretilmemeli). */
const GENERIC_QUALIFIERS =
  /bir (hizmet|lojistik|otomotiv|perakende|yapı ve inşaat|bakım ve güzellik|yeme-içme|sağlık|konaklama|turizm) işletmesi|perakende alanı|sağlık alanı|otomotiv alanı|alanında/i;

/** Doğrulanmamış ürün/hizmet/kalite/deneyim/memnuniyet iddiaları. */
const UNVERIFIED_CLAIMS =
  /en iyi|garantili|uzman|tecrübe|deneyim|yıllık|yıllardır|kaliteli|kalite|başarı|kuruldu|kuruluş|1990|1995|2000|2005|lider|referans|ürün|memnuniyet|profesyonel|seçkin|öne çık/i;

describe("normalizeCompanyName", () => {
  it("tamamı küçük harfli adları Türkçe kurallarla düzeltir", () => {
    expect(normalizeCompanyName("Doyum fast food")).toBe("Doyum Fast Food");
    // Bilinen marka yazımları korunur (getir küçük harfle kalır).
    expect(normalizeCompanyName("getir")).toBe("getir");
    expect(normalizeCompanyName("  iki   boşluk  ")).toBe("İki Boşluk");
    expect(normalizeCompanyName("biPaket Kurye")).toBe("biPaket Kurye");
  });

  it("karışık yazımda yalnız açıkça küçük kalmış kelimeleri düzeltir", () => {
    expect(normalizeCompanyName("Afyon Ahmet ipek Sucukları merkez")).toBe(
      "Afyon Ahmet İpek Sucukları Merkez",
    );
    // Marka yazımı bozulmaz.
    expect(normalizeCompanyName("iPhone 15 Kılıf")).toBe("iPhone 15 Kılıf");
    expect(normalizeCompanyName("İdeal Gayrimenkul & Yatırım")).toBe("İdeal Gayrimenkul & Yatırım");
  });

  it("büyük harfli adları başlık biçimine çevirir, kısaltmaları korur", () => {
    expect(normalizeCompanyName("İNCİ SAÇ MERKEZİ")).toBe("İnci Saç Merkezi");
    expect(normalizeCompanyName("ABC MARKET")).toBe("ABC Market");
    expect(normalizeCompanyName("PRP SAÇ MERKEZİ")).toBe("PRP Saç Merkezi");
  });

  it("özgün büyük harfli marka yazımlarını başlık biçimine zorlamaz", () => {
    // Tek kelimelik ve kısa kelimelerden oluşan BÜYÜK adlar marka kabul edilir.
    expect(normalizeCompanyName("TURKCELL")).toBe("TURKCELL");
    expect(normalizeCompanyName("LCW")).toBe("LCW");
    expect(normalizeCompanyName("MNG KARGO")).toBe("MNG KARGO");
    expect(normalizeCompanyName("ADESE")).toBe("ADESE");
    expect(normalizeCompanyName("OPET")).toBe("OPET");
    // Türkçe yazımlı uzun BÜYÜK adlar düzeltilmeye devam eder.
    expect(normalizeCompanyName("İNCI ECZANESİ")).toBe("İnci Eczanesi");
    expect(normalizeCompanyName("PETROL OFİSİ")).toBe("Petrol Ofisi");
  });
});

describe("buildCompanyContent (v6)", () => {
  it("motor sürümü 6'dır", () => {
    expect(CONTENT_ENGINE_VERSION).toBe(6);
  });

  it("tek cümlede hem \"bulunuyor\" hem \"hizmet veriyor\" tekrarını yapmaz", () => {
    for (const sample of liveSamples) {
      const text = buildCompanyContent(sample)!.text;
      expect(text, sample.name).not.toMatch(/bulunuyor ve .*hizmet veriyor/i);
      const predicates = text.match(/bulunuyor|hizmet veriyor/g) ?? [];
      expect(predicates.length, sample.name).toBeLessThanOrEqual(2);
    }
  });

  it("firmayı doğal bir dille tanıtır (Dürümle örneği)", () => {
    const proposal = buildCompanyContent(durumle);
    expect(proposal).not.toBeNull();
    const text = proposal!.text;
    expect(text).toContain("Dürümle");
    expect(text).toContain("Afyonkarahisar Merkez");
    expect(text).toContain("Güvenevler Mahallesi");
    expect(text.toLocaleLowerCase("tr")).toContain("fast food işletmesi");
    expect(text).not.toMatch(CATALOG_LANGUAGE);
    expect(text).not.toContain("Rehbermax");
    expect(text).not.toContain("1234. Sokak");
    expect(text).not.toContain("No: 5");
    expect(text.length).toBeGreaterThanOrEqual(MIN_CONTENT_LENGTH);
    expect(text.length).toBeLessThanOrEqual(900);
    expect(proposal!.version).toBe(CONTENT_ENGINE_VERSION);
    expect(proposal!.family).toBe("food");
  });

  it("kategoriye özgü doğal tanım kullanır, genel alan ifadesi kullanmaz", () => {
    for (const sample of liveSamples) {
      const proposal = buildCompanyContent(sample);
      expect(proposal, sample.name).not.toBeNull();
      const text = proposal!.text;
      const noun = describeCategory(sample.categoryName);
      expect(text, sample.name).toMatch(new RegExp(`(bir|Bir) ${noun}`, "i"));
      expect(text, sample.name).not.toMatch(GENERIC_QUALIFIERS);
      expect(text, sample.name).not.toMatch(/kategorisinde/i);
    }
  });

  it("cümle kuruluşu çeşitliliği yüksektir (en az 3 farklı yapı)", () => {
    const shapes = liveSamples.map((sample) => {
      const text = buildCompanyContent(sample)!.text;
      if (/^Bir .* olan .* hizmet veriyor\.$/.test(text)) return "bir-hizmet";
      if (/^Bir .* olan .* bulunuyor\.$/.test(text)) return "bir-bulunuyor";
      if (/olarak hizmet veriyor\.$/.test(text)) return "olarak";
      return "diğer";
    });
    expect(new Set(shapes).size).toBeGreaterThanOrEqual(3);
  });

  it("yüklemsiz (eksik) cümle üretmez", () => {
    for (const sample of liveSamples) {
      const text = buildCompanyContent(sample)!.text;
      expect(text, sample.name).toMatch(/(hizmet veriyor|bulunuyor)\.$/);
      expect(text, sample.name).not.toMatch(/ bir [^.]+ mağazası\.$/);
      expect(text, sample.name).not.toMatch(/ bir kasap\.$/);
    }
  });

  it("hedef cümlelerdeki kategori tanımlarını üretir", () => {
    const targets = [
      { name: "Ünal Mobilya", categoryName: "Mobilya Mağazaları", noun: "mobilya mağazası" },
      { name: "Ertunç Eczanesi", categoryName: "Eczaneler", noun: "eczane" },
      { name: "İdeal Gayrimenkul & Yatırım", categoryName: "Emlak Ofisleri", noun: "emlak ofisi" },
      { name: "BiPaket Kurye Hizmetleri", categoryName: "Nakliye ve Lojistik", noun: "nakliye ve lojistik firması" },
      { name: "Doyum fast food", categoryName: "Fast Food", noun: "fast food işletmesi" },
      { name: "Afyon Ahmet ipek Sucukları merkez", categoryName: "Kasaplar", noun: "kasap" },
    ];
    for (const target of targets) {
      const proposal = buildCompanyContent({
        ...target,
        cityName: "Afyonkarahisar",
        district: "Merkez",
        address: "Test Mah. No 1",
      });
      expect(proposal, target.name).not.toBeNull();
      expect(proposal!.text).toMatch(new RegExp(`(bir|Bir) ${target.noun}`, "i"));
      expect(proposal!.text).not.toMatch(/alanında/i);
    }
  });

  it("firma adını metne normalize ederek aktarır, veriyi değiştirmez", () => {
    const input = {
      ...liveSamples[0]!,
      name: "Doyum fast food",
    };
    const original = input.name;
    const proposal = buildCompanyContent(input)!;
    expect(proposal.text).toContain("Doyum Fast Food");
    expect(proposal.text).not.toContain("Doyum fast food");
    expect(input.name).toBe(original);
  });

  it("tamlayan hâliyle doğal konum kurar", () => {
    const proposal = buildCompanyContent({
      name: "BiPaket Kurye Hizmetleri",
      categoryName: "Nakliye ve Lojistik",
      cityName: "Afyonkarahisar",
      district: "Merkez",
      address: "Erenler Mah., 2777. Sok",
    })!;
    expect(proposal.text).toMatch(
      /(Afyonkarahisar Merkez'in Erenler Mahallesi'nde|Afyonkarahisar Merkez'de Erenler Mahallesi'nde)/,
    );
    expect(proposal.text).not.toMatch(/lojistik işletmesi/i);
  });

  it("zorunlu kapanış cümlesi üretmez, Rehbermax'ten söz etmez", () => {
    for (const sample of liveSamples) {
      const text = buildCompanyContent(sample)!.text;
      expect(text, sample.name).not.toContain("Rehbermax");
      expect(text, sample.name).not.toMatch(CATALOG_LANGUAGE);
      expect(text.split(/(?<=\.)\s+/).length, sample.name).toBeLessThanOrEqual(3);
    }
  });

  it("çalışma saatlerini, telefonu ve açık adresi metne taşımaz", () => {
    const proposal = buildCompanyContent(base)!;
    const text = proposal.text;
    expect(text).not.toContain("09:00");
    expect(text).not.toMatch(/çalışma saat|pazar|cumartesi|kapalı/i);
    expect(text).not.toContain(base.phone);
    expect(text).not.toContain("0272");
    expect(text).not.toMatch(/telefon|sokak|cadde|cad\./i);
    expect(text).toContain("Dörtyol Mahallesi");
    expect(proposal.used).not.toContain("phone");
    expect(proposal.used).not.toContain("hours");
    expect(proposal.missing).not.toContain("hours");
  });

  it("doğrulanmamış ürün, hizmet, kalite, deneyim ve memnuniyet iddiası üretmez", () => {
    for (const sample of [...liveSamples, base, durumle]) {
      const text = buildCompanyContent(sample)!.text;
      expect(text, sample.name).not.toMatch(UNVERIFIED_CLAIMS);
      expect(text).not.toMatch(/şu an (açık|kapalı)|bugün/i);
    }
  });

  it("doğrulanmış hizmetleri kategoriye uygun cümlede kullanır", () => {
    const auto = buildCompanyContent({
      ...base,
      services: ["Yağ değişimi", "Fren balatası", "  Yağ değişimi  ", "Lastik değişimi"],
    })!;
    expect(auto.text).toContain("Bakım ve onarımda");
    expect(auto.text).toContain("Yağ değişimi, Fren balatası ve Lastik değişimi");
    expect(auto.text.match(/Yağ değişimi/g)).toHaveLength(1);
    expect(auto.text).not.toContain("Motor revizyonu");

    const retail = buildCompanyContent({
      ...durumle,
      categoryName: "Kuyumculuk",
      services: ["Altın", "Pırlanta"],
    })!;
    expect(retail.text).toContain("Satışta Altın ve Pırlanta bulunuyor.");

    const education = buildCompanyContent({
      ...durumle,
      categoryName: "Eğitim",
      services: ["Matematik", "İngilizce"],
    })!;
    expect(education.text).toContain("Matematik ve İngilizce eğitimleri veriliyor.");
    expect(retail.used).toContain("services");
  });

  it("farklı kategorilerde kategoriye özgü tanımlar kullanır", () => {
    const cases = [
      { input: durumle, family: "food", noun: "fast food işletmesi" },
      { input: { ...durumle, name: "Nur Eczanesi", categoryName: "Eczaneler" }, family: "health", noun: "eczane" },
      { input: { ...durumle, name: "Studio Saç", categoryName: "Kuaför" }, family: "beauty", noun: "kuaför" },
      { input: { ...durumle, name: "Ege Kuyumculuk", categoryName: "Kuyumculuk" }, family: "retail", noun: "kuyumcu" },
      { input: { ...durumle, name: "Anadolu Nakliyat", categoryName: "Nakliye" }, family: "logistics", noun: "nakliye ve lojistik firması" },
      { input: { ...durumle, name: "İdeal Emlak", categoryName: "Emlak Ofisleri" }, family: "professional", noun: "emlak ofisi" },
      { input: { ...durumle, name: "Sivrikaya Turizm", categoryName: "Tur ve Gezi Organizasyonları" }, family: "professional", noun: "tur organizasyon firması" },
      { input: { ...durumle, name: "Bilgi Kurs", categoryName: "Eğitim" }, family: "education", noun: "eğitim kurumu" },
    ];
    const texts = cases.map((item) => {
      const proposal = buildCompanyContent(item.input);
      expect(proposal, item.input.name).not.toBeNull();
      expect(proposal!.family).toBe(item.family);
      expect(proposal!.text).toMatch(new RegExp(`(bir|Bir) ${item.noun}`, "i"));
      return proposal!.text;
    });
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("Türkçe I/İ belirsizliğinde marka yazımını bozmaz", () => {
    expect(normalizeCompanyName("İNCI ECZANESİ")).toBe("İnci Eczanesi");
    expect(normalizeCompanyName("İNCİ SAÇ MERKEZİ")).toBe("İnci Saç Merkezi");
    expect(normalizeCompanyName("ISPARTA ECZANESİ")).toBe("Isparta Eczanesi");
  });

  it("bilinen marka ve kısaltmaları korur", () => {
    for (const brand of ["getir", "bim", "LC Waikiki", "OPET", "ADESE"]) {
      expect(normalizeCompanyName(brand)).toBe(brand);
    }
    for (const brand of ["iPhone 15 Kılıf", "biPaket Kurye", "e-ticaret Merkezi", "A101", "3M Market"]) {
      expect(normalizeCompanyName(brand)).toBe(brand);
    }
    expect(normalizeCompanyName("PETROL OFİSİ")).toBe("Petrol Ofisi");
  });

  it("düzeltilen kategori eşlemelerini üretir", () => {
    expect(describeCategory("Pet Kuaför")).toBe("pet kuaförü");
    expect(describeCategory("Oto Yıkama")).toBe("oto yıkama işletmesi");
    expect(describeCategory("Kurye")).toBe("kurye firması");
    expect(describeCategory("Tur ve Gezi Organizasyonları")).toBe("tur organizasyon firması");
    expect(describeCategory("Seyahat Acentesi")).toBe("turizm acentesi");
    expect(describeCategory("Emlak Danışmanlığı")).toBe("emlak danışmanlığı");
    expect(describeCategory("Emlak Ofisleri")).toBe("emlak ofisi");
    expect(describeCategory("Fast Food")).toBe("fast food işletmesi");
  });

  it("eksik kalan kategoriler için doğal eşlemeler üretir", () => {
    expect(describeCategory("Klinik")).toBe("klinik");
    expect(describeCategory("Oto Kiralama")).toBe("oto kiralama firması");
    expect(describeCategory("Çiğ Köfte")).toBe("çiğ köfte salonu");
    expect(describeCategory("Şarküteri")).toBe("şarküteri");
    expect(describeCategory("Bakkal")).toBe("bakkal");
    expect(describeCategory("Özel Ders")).toBe("özel ders merkezi");
    expect(describeCategory("Apart")).toBe("apart otel");
    expect(describeCategory("Kamp")).toBe("kamp alanı");
    expect(describeCategory("Spor Salonu")).toBe("spor salonu");
    expect(describeCategory("Düğün Salonu")).toBe("düğün salonu");
    expect(describeCategory("Cep Telefonu")).toBe("cep telefonu mağazası");
    expect(describeCategory("Ayakkabıcılar")).toBe("ayakkabı mağazası");
    expect(describeCategory("Halı Yıkama")).toBe("halı yıkama firması");
    expect(describeCategory("Temizlik Şirketi")).toBe("temizlik firması");
  });

  it("bilinmeyen kategori yedeğini doğal kurar", () => {
    expect(describeCategory("Bilinmeyen Kategoriler")).toBe("bilinmeyen kategori işletmesi");
    expect(describeCategory("Bilinmeyen Şirketi")).toBe("bilinmeyen şirketi");
    expect(describeCategory("Bilinmeyen Atölye")).toBe("bilinmeyen atölye");
    expect(describeCategory("Bilinmeyen Ustalık")).toBe("bilinmeyen ustalık işletmesi");
  });

  it("başarılı v5 örneklerini korur", () => {
    const unal = buildCompanyContent({
      name: "Ünal Mobilya",
      categoryName: "Mobilya Mağazaları",
      cityName: "Afyonkarahisar",
      district: "Merkez",
      address: "Eşrefpaşa Mah. No 1",
      seed: "s3",
    })!;
    expect(unal.text).toMatch(/bir mobilya mağazası/i);
    expect(unal.text).toMatch(/(hizmet veriyor|bulunuyor)\.$/);
    expect(unal.text).not.toContain("perakende");

    const eczane = buildCompanyContent({
      name: "Ertunç Eczanesi",
      categoryName: "Eczaneler",
      cityName: "Afyonkarahisar",
      district: "Merkez",
      address: "Osman Gazi Mahallesi, 1546. Sk.",
      seed: "s2",
    })!;
    expect(eczane.text).toContain("bir eczane");
    expect(eczane.text).toMatch(/hizmet veriyor\.$/);
    expect(eczane.text).not.toContain("sağlık alanı");
  });

  it("describeCategory kategoriye özgü ad döndürür", () => {
    expect(describeCategory("Mobilya Mağazaları")).toBe("mobilya mağazası");
    expect(describeCategory("Eczaneler")).toBe("eczane");
    expect(describeCategory("Kasaplar")).toBe("kasap");
    expect(describeCategory("Oto Tamir ve Servis")).toBe("oto servisi");
    expect(describeCategory("Oto Kaporta ve Boya")).toBe("kaporta ve boya atölyesi");
    expect(describeCategory("Emlak Ofisleri")).toBe("emlak ofisi");
    expect(describeCategory("Nakliye ve Lojistik")).toBe("nakliye ve lojistik firması");
    expect(describeCategory("Fast Food")).toBe("fast food işletmesi");
    expect(describeCategory("Tur ve Gezi Organizasyonları")).toBe("tur organizasyon firması");
    expect(describeCategory("Bilinmeyen Kategori")).toBe("bilinmeyen kategori işletmesi");
  });

  it("aynı girdi için deterministiktir ve farklı firmaların metni kopya değildir", () => {
    const a = buildCompanyContent({ ...base, seed: "firma-1" })!;
    const b = buildCompanyContent({ ...base, seed: "firma-1" })!;
    expect(a.text).toBe(b.text);

    const firms = Array.from({ length: 6 }, (_, index) => ({
      ...base,
      name: `Örnek Firma ${index + 1}`,
      phone: `0272 100 00 0${index}`,
      address: `Mahalle ${index + 1} Mah. Sanayi Cad. No ${index + 2}`,
    }));
    const texts = firms.map((firm) => buildCompanyContent(firm)!.text);
    expect(new Set(texts).size).toBe(texts.length);
    expect(texts.join(" ")).not.toMatch(/şablon|örnek metin/i);
  });

  it("avoid listesiyle metinler arası benzerliği düşürür", () => {
    const first = buildCompanyContent({ ...base, seed: "firma-a" })!;
    const second = { ...base, name: "Yıldız Oto Servis", phone: "0272 200 00 00" };
    const plain = buildCompanyContent(second)!;
    const avoided = buildCompanyContent(second, { avoid: [first.text] })!;
    const plainScore = contentSimilarity(first.text, plain.text);
    const avoidedScore = contentSimilarity(first.text, avoided.text);
    expect(avoidedScore).toBeLessThanOrEqual(plainScore + 1e-9);
    expect(avoided.text).not.toBe(first.text);
  });

  it("ad, kategori veya konum eksikse açıklama ÜRETMEZ", () => {
    expect(buildCompanyContent({ ...base, categoryName: "" })).toBeNull();
    expect(buildCompanyContent({ ...base, cityName: "", district: "" })).toBeNull();
    expect(buildCompanyContent({ ...base, name: "" })).toBeNull();
    expect(buildCompanyContent({ ...base, name: "   " })).toBeNull();
  });

  it("mahalle ve hizmet olmadan temel açıklama üretir", () => {
    const proposal = buildCompanyContent({
      name: "Flora Eczanesi",
      categoryName: "Eczaneler",
      cityName: "Afyonkarahisar",
      district: "Merkez",
    });
    expect(proposal).not.toBeNull();
    const text = proposal!.text;
    expect(text).toContain("Flora Eczanesi");
    expect(text).toMatch(/bir eczane/i);
    expect(text).toMatch(/(hizmet veriyor|bulunuyor)\.$/);
    expect(text).toContain("Afyonkarahisar Merkez'de");
    expect(text.length).toBeGreaterThanOrEqual(MIN_CONTENT_LENGTH);
    expect(proposal!.used).not.toContain("address");
    expect(proposal!.used).not.toContain("services");
    expect(proposal!.missing).toContain("services");
  });

  it("mahalle yokken tamlayan hâli (Merkez'in) kullanmaz", () => {
    for (const seed of ["a", "b", "c", "d", "e", "f"]) {
      const proposal = buildCompanyContent({
        name: "Flora Eczanesi",
        categoryName: "Eczaneler",
        cityName: "Afyonkarahisar",
        district: "Merkez",
        address: "Atatürk Cad. No 5",
        seed,
      })!;
      expect(proposal.text, seed).not.toMatch(/\b(Merkez|Afyonkarahisar)'in\b/);
      expect(proposal.text, seed).toContain("Afyonkarahisar Merkez'de");
    }
  });

  it("mahalle varken mevcut mahalleli cümleleri korur", () => {
    for (const seed of ["a", "b", "c", "d"]) {
      const proposal = buildCompanyContent({ ...durumle, seed })!;
      expect(proposal.text, seed).toContain("Güvenevler Mahallesi'nde");
      expect(proposal.text, seed).toContain("Afyonkarahisar Merkez");
      expect(proposal.used, seed).toContain("address");
    }
  });

  it("doğrulanmış hizmet varsa mevcut hizmet cümlesini korur", () => {
    const withServices = buildCompanyContent({
      name: "Flora Eczanesi",
      categoryName: "Eczaneler",
      cityName: "Afyonkarahisar",
      district: "Merkez",
      services: ["Reçete", "Vitamin"],
    })!;
    expect(withServices.text).toContain("Reçete ve Vitamin");
    expect(withServices.used).toContain("services");
    expect(withServices.missing).not.toContain("services");

    const withoutServices = buildCompanyContent({
      name: "Flora Eczanesi",
      categoryName: "Eczaneler",
      cityName: "Afyonkarahisar",
      district: "Merkez",
    })!;
    expect(withoutServices.text).not.toContain("Reçete");
  });

  it("büyük harfli MAHALLESİ ve bitişik MAH. yazımlarını tanır", () => {
    const upper = buildCompanyContent({
      name: "Mazlum Kasap",
      categoryName: "Kasaplar",
      cityName: "Afyonkarahisar",
      district: "Merkez",
      address: "BURMALI MAHALLESİ 22.SOK.NO:50/A, 03100 Afyonkarahisar Merkez/Afyon",
    })!;
    expect(upper.text).toContain("Burmalı Mahallesi'nde");
    expect(upper.used).toContain("address");

    const attached = buildCompanyContent({
      name: "Derman Eczanesi",
      categoryName: "Eczaneler",
      cityName: "Afyonkarahisar",
      district: "Merkez",
      address: "MAREŞAL FEVZİÇAKMAK MAH.ŞEHİT KADİR AYDIN CAD. 19C, 03200 Afyonkarahisar",
    })!;
    expect(attached.text).toContain("Mareşal Fevziçakmak Mahallesi'nde");
    expect(attached.used).toContain("address");
  });

  it("açıkça belirtilmeyen mahalleyi tahmin etmez", () => {
    const proposal = buildCompanyContent({
      name: "Yaprakcıoğlu Oto",
      categoryName: "Oto Tamir ve Servis",
      cityName: "Afyonkarahisar",
      district: "Merkez",
      address: "mahalesi, Veysel Karani, 1143. Sk. 20/A",
    })!;
    expect(proposal.text).not.toContain("Mahallesi");
    expect(proposal.used).not.toContain("address");
    expect(proposal.text).toContain("Afyonkarahisar Merkez'de");
  });

  it("temel açıklamada ad, kategori ve konum dışında bilgi eklemez", () => {
    const text = buildCompanyContent({
      name: "Flora Eczanesi",
      categoryName: "Eczaneler",
      cityName: "Afyonkarahisar",
      district: "Merkez",
    })!.text;
    expect(text).not.toMatch(CATALOG_LANGUAGE);
    expect(text).not.toMatch(UNVERIFIED_CLAIMS);
    expect(text).not.toMatch(GENERIC_QUALIFIERS);
    expect(text).not.toMatch(/Hizmetler|hizmetleri veriliyor\./);
    expect(text).toMatch(/bir eczane/i);
    expect(text).toContain("Flora Eczanesi");
  });
});

describe("normalizeServices", () => {
  it("tekrarları atar, kırpar ve en fazla 6 kısa etiket tutar", () => {
    const services = normalizeServices([
      "  Yağ değişimi ",
      "yağ değişimi",
      "",
      "Fren balatası",
      "Lastik değişimi",
      "Akü kontrolü",
      "Klima bakımı",
      "Oto yıkama",
      "Motor revizyonu",
    ]);
    expect(services).toEqual([
      "Yağ değişimi",
      "Fren balatası",
      "Lastik değişimi",
      "Akü kontrolü",
      "Klima bakımı",
      "Oto yıkama",
    ]);
    expect(services).toHaveLength(MAX_SERVICES);
  });

  it("virgülle ayrılmış metni ve uzun etiketleri işler", () => {
    expect(normalizeServices("Yağ değişimi, Fren balatası; Akü")).toEqual([
      "Yağ değişimi",
      "Fren balatası",
      "Akü",
    ]);
    expect(normalizeServices(["x".repeat(80)])).toEqual([]);
  });
});

describe("contentEligibility", () => {
  it("uygun firmayı ve eksik alanları bildirir", () => {
    expect(contentEligibility(base).eligible).toBe(true);
    expect(contentEligibility(durumle).eligible).toBe(true);
    const thin = contentEligibility({
      name: "Örnek",
      categoryName: "Kasaplar",
      cityName: "Afyonkarahisar",
      district: "Merkez",
      phone: "0272 333 33 33",
    });
    // v6 kapsam genişletmesi: ad + kategori + konum temel açıklama için yeterli.
    expect(thin.eligible).toBe(true);
    expect(thin.missing).toEqual([]);

    const missingCore = contentEligibility({
      name: "",
      categoryName: "Kasaplar",
      cityName: "Afyonkarahisar",
      district: "Merkez",
    });
    expect(missingCore.eligible).toBe(false);
    expect(missingCore.missing).toEqual(["name"]);
  });
});
