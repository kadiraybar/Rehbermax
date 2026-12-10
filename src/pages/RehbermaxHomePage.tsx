import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
} from "lucide-react";
import { SEO } from "../components/SEO";
import { CategoryGlyph } from "../components/CategoryGlyph";
import { CategoryMarquee } from "../components/CategoryMarquee";
import { useBrand } from "../brand/useBrand";
import { buildWebsiteJsonLd } from "../lib/seo";
import { formatPhone } from "../lib/format";
import { listCategories, listCities } from "../lib/repo";
import { useCatalogStats, useShowcaseCompanies } from "../lib/useCatalog";
import { slugify } from "../lib/slug";
import { TR_ILLER } from "../data/trCities";
import "./rehbermax.css";

/*
 * Rehbermax ana sayfası.
 *
 * Aynı veriyi (tek Supabase, tek firma havuzu) RehberiX'ten farklı bir marka
 * kimliğiyle sunar; hiçbir iş kuralı, sorgu veya URL burada değiştirilmez.
 * Tüm görsel kurallar `.page-max` kapsamında (rehbermax.css) yaşar, bu yüzden
 * RehberiX ana sayfasının bileşenleri ve stilleri etkilenmez.
 */

const CATEGORY_TILES = 12;
const FEATURED_LIMIT = 6;
const SPOTLIGHT_LIMIT = 3;
const QUICK_LINKS = 5;
const CITY_CHIPS = 10;

/*
 * Hero başlığında sırayla dönen kelimeler.
 * Sıra sabittir ve ilk kelime ilk karede görünür. Döngü yalnızca
 * `useEffect` içinde başladığı için ön-render edilen HTML de başlığı
 * ilk kelimeyle, anlamlı biçimde taşır (SEO + ilk boyama).
 */
const HERO_WORDS = [
  "mobilyacıyı",
  "restoranı",
  "oto servisini",
  "avukatı",
  "kuaförü",
  "emlakçıyı",
  "güzellik merkezini",
  "doktoru",
  "ustayı",
  "oteli",
] as const;

const HERO_WORD_MS = 2600;

/** Hareket azaltma tercihi: döngü durur, ilk kelime sabit kalır. */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  return reduced;
}

type Company = {
  id: string;
  slug: string;
  name: string;
  category: string;
  place: string;
  phone: string;
};

type Tile = { id: string; slug: string; name: string; count: number };

/** Avatar için adın ilk iki kelimesinin baş harfleri. */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const initials = parts.map((part) => part.charAt(0).toLocaleUpperCase("tr")).join("");
  return initials || "•";
}

const STEPS = [
  {
    title: "Ara",
    text: "Firma adı, hizmet ya da ilçe yaz; rehber seni doğru sonuca götürür.",
  },
  {
    title: "Karşılaştır",
    text: "Telefon, adres ve çalışma saatlerini tek sayfada, yan yana gör.",
  },
  {
    title: "Doğrudan ulaş",
    text: "Aracı yok: tek dokunuşla ara, yol tarifi al, işini çöz.",
  },
];

export default function RehbermaxHomePage() {
  const brand = useBrand();
  const navigate = useNavigate();
  // WebSite JSON-LD de markaya bağlı: ad ve site kökü aynı kaynaktan.
  const jsonLd = useMemo(
    () => [buildWebsiteJsonLd(brand.name, typeof location !== "undefined" ? location.origin : "")],
    [brand.name],
  );
  const [term, setTerm] = useState("");
  const [city, setCity] = useState("");

  /*
   * Dönen kelime durumu: `current` görünen, `prev` bir önceki kelimedir.
   * `prev` yalnızca yukarı doğru kayarak çıkan kelimeye animasyon vermek
   * için tutulur; iki kelime aynı anda aynı yerde durmaz.
   */
  const [rotor, setRotor] = useState({ current: 0, prev: -1 });
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (reducedMotion) return;
    const timer = window.setInterval(() => {
      setRotor((state) => ({
        current: (state.current + 1) % HERO_WORDS.length,
        prev: state.current,
      }));
    }, HERO_WORD_MS);
    return () => window.clearInterval(timer);
  }, [reducedMotion]);

  /*
   * Kamu verisi sunucudan dilimli: firma tablosu açılışta indirilmez.
   * Sayaçlar `public_catalog_stats` (tek istek) üzerinden, vitrin kartları
   * en fazla FEATURED_LIMIT satırlık sorgu ile gelir.
   */
  const categoriesData = useMemo(() => listCategories(), []);
  const citiesData = useMemo(() => listCities(), []);
  const { stats } = useCatalogStats();
  const showcase = useShowcaseCompanies(FEATURED_LIMIT);

  const data = useMemo(() => {
    const categories = categoriesData;
    const cities = citiesData;

    const categoryById = new Map(categories.map((c) => [c.id, c]));
    const cityById = new Map(cities.map((c) => [c.id, c]));

    const categoryCounts = new Map<string, number>(Object.entries(stats?.byCategory ?? {}));
    const cityCounts = new Map<string, number>(Object.entries(stats?.byCity ?? {}));

    const tiles: Tile[] = categories
      .map((category) => ({
        id: category.id,
        slug: category.slug,
        name: category.name,
        count: categoryCounts.get(category.id) ?? 0,
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr"))
      .slice(0, CATEGORY_TILES);

    /*
     * Vitrin kartları: öne çıkanlar önce, eksik kalırsa diğer yayındaki
     * firmalar tamamlar. Kategori/ad/slug eksik kayıt hiç listelenmez;
     * kartlarda uydurma firma veya sayı yoktur.
     */
    const seen = new Set<string>();
    const cards: Company[] = [];
    for (const co of showcase) {
      if (cards.length === FEATURED_LIMIT) break;
      if (!co.name.trim() || !co.slug) continue;
      const category = categoryById.get(co.categoryId);
      if (!category || seen.has(co.id)) continue;
      seen.add(co.id);
      cards.push({
        id: co.id,
        slug: co.slug,
        name: co.name,
        category: category.name,
        place: [co.district?.trim(), cityById.get(co.cityId)?.name].filter(Boolean).join(", "),
        phone: co.phone?.trim() ? formatPhone(co.phone) : "",
      });
    }

    // İl listesi: kayıtlı iller + henüz firması olmayan iller (tüm Türkiye).
    const slugByName = new Map(cities.map((c) => [c.name, c.slug]));
    const cityOptions = TR_ILLER.map((name) => ({
      name,
      slug: slugByName.get(name) ?? slugify(name),
    }));

    /*
     * Şehir panelleri: önce firması olan kayıtlı iller, panel seyrek kalırsa
     * Türkiye'nin diğer illeri sayaçsız tamamlar. Uydurma firma sayısı yoktur;
     * kaydı olmayan ilin rozetinde sayı gösterilmez.
     */
    const registeredChips: Array<{ id: string; slug: string; name: string; count: number }> = cities
      .map((c) => ({ id: c.id, slug: c.slug, name: c.name, count: cityCounts.get(c.id) ?? 0 }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr"));
    const registeredSlugs = new Set(registeredChips.map((c) => c.slug));
    const cityChips: Array<{ id: string; slug: string; name: string; count: number | null }> = [
      ...registeredChips,
      ...cityOptions
        .filter((option) => !registeredSlugs.has(option.slug))
        .map((option) => ({ id: option.slug, slug: option.slug, name: option.name, count: null })),
    ].slice(0, CITY_CHIPS);

    return {
      tiles,
      cards,
      /* Hero altı şerit: yalnız içinde yayında firma bulunan kategoriler. */
      marquee: categories
        .map((category) => ({
          id: category.id,
          slug: category.slug,
          name: category.name,
          count: categoryCounts.get(category.id) ?? 0,
        }))
        .filter((category) => category.count > 0)
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr"))
        .map(({ id, slug, name }) => ({ id, slug, name })),
      spotlight: cards.slice(0, SPOTLIGHT_LIMIT),
      quick: tiles.slice(0, QUICK_LINKS),
      cityOptions,
      cityChips,
      companyCount: stats?.total ?? 0,
      categoryCount: categories.length,
      cityCount: cities.length,
    };
  }, [categoriesData, citiesData, showcase, stats]);

  function submitSearch(e: FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (term.trim()) params.set("q", term.trim());
    if (city) params.set("sehir", city);
    const qs = params.toString();
    navigate(qs ? `/firmalar?${qs}` : "/firmalar");
  }

  return (
    <SEO
      title={`${brand.name} — Yakınındaki firmayı tek dokunuşta bul`}
      description={brand.homeDescription}
      canonicalPath={brand.homePath}
      jsonLd={jsonLd}
    >
      <div className="page-max">
        {/* ================= HERO ================= */}
        <section className="mx-hero" aria-labelledby="mx-baslik">
          <div className="mx-hero__mesh" aria-hidden="true" />
          <div className="mx-hero__aura mx-hero__aura--a" aria-hidden="true" />
          <div className="mx-hero__aura mx-hero__aura--b" aria-hidden="true" />

          <div className="container mx-hero__inner">
            <div className="mx-hero__copy">
              <p className="mx-eyebrow">
                <span className="mx-eyebrow__dot" aria-hidden="true" />
                Yerel firma rehberi · Türkiye
              </p>

              <h1 className="mx-hero__title" id="mx-baslik">
                {/* Görsel başlık: sabit satırlar + maskeli kelime rotoru. */}
                <span className="mx-hero__vis" aria-hidden="true">
                  <span className="mx-hero__line">Aradığın en iyi</span>
                  <span className="mx-hero__rotor">
                    {HERO_WORDS.map((word, i) => (
                      <span
                        key={word}
                        className={
                          i === rotor.current
                            ? "mx-hero__word is-current"
                            : i === rotor.prev
                              ? "mx-hero__word is-prev"
                              : "mx-hero__word"
                        }
                      >
                        {word}
                      </span>
                    ))}
                  </span>
                  <span className="mx-hero__line">hemen bul.</span>
                </span>

                {/* Ekran okuyucu ve arama motoru için tek, sabit ve anlamlı başlık. */}
                <span className="sr-only">Aradığın en iyi {HERO_WORDS[0]} hemen bul.</span>
              </h1>

              <p className="mx-hero__lede">
                Kategori, ilçe ya da firma adıyla arayın; doğru işletmenin telefonuna, adresine ve
                çalışma saatlerine aracısız ulaşın.
              </p>

              <form className="mx-search" role="search" onSubmit={submitSearch}>
                <label className="mx-search__field mx-search__field--q">
                  <Search size={18} strokeWidth={2} aria-hidden="true" />
                  <input
                    type="search"
                    aria-label="Firma arama"
                    placeholder="Ne arıyorsunuz?"
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                  />
                </label>

                <label className="mx-search__field mx-search__field--city">
                  <MapPin size={17} strokeWidth={2} aria-hidden="true" />
                  <select
                    aria-label="İl seç"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                  >
                    <option value="">Tüm iller</option>
                    {data.cityOptions.map((option) => (
                      <option key={option.slug} value={option.slug}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="mx-search__chev" size={15} aria-hidden="true" />
                </label>

                <button className="mx-search__go" type="submit">
                  Ara
                  <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" />
                </button>
              </form>

              {data.quick.length > 0 && (
                <div className="mx-quick">
                  <span className="mx-quick__label">Popüler</span>
                  {data.quick.map((tile) => (
                    <Link key={tile.id} className="mx-quick__chip" to={`/kategori/${tile.slug}`}>
                      {tile.name}
                    </Link>
                  ))}
                </div>
              )}

              <dl className="mx-metrics">
                <div className="mx-metric">
                  <dt className="mx-metric__label">Firma</dt>
                  <dd className="mx-metric__value">{data.companyCount}</dd>
                </div>
                <div className="mx-metric">
                  <dt className="mx-metric__label">Kategori</dt>
                  <dd className="mx-metric__value">{data.categoryCount}</dd>
                </div>
                <div className="mx-metric">
                  <dt className="mx-metric__label">Şehir</dt>
                  <dd className="mx-metric__value">{data.cityCount}</dd>
                </div>
              </dl>
            </div>

            <aside className="mx-deck" aria-labelledby="mx-vitrin">
              <div className="mx-deck__head">
                <p className="mx-deck__title" id="mx-vitrin">
                  Öne çıkanlar
                </p>
                <span className="mx-deck__live">
                  <span className="mx-deck__live-dot" aria-hidden="true" />
                  Güncel
                </span>
              </div>

              {data.spotlight.length > 0 ? (
                <div className="mx-deck__stack">
                  {data.spotlight.map((firm, i) => (
                    <Link
                      key={firm.id}
                      className={`mx-deck__card mx-deck__card--${i + 1}`}
                      to={`/firma/${firm.slug}`}
                    >
                      <span className="mx-deck__tag">
                        <CategoryGlyph name={firm.category} size={12} />
                        {firm.category}
                      </span>
                      <span className="mx-deck__name">
                        {firm.name}
                        <ArrowUpRight size={18} strokeWidth={2} aria-hidden="true" />
                      </span>
                      {firm.place && <span className="mx-deck__place">{firm.place}</span>}
                      {firm.phone && (
                        <span className="mx-deck__phone">
                          <Phone size={12} strokeWidth={2.2} aria-hidden="true" />
                          {firm.phone}
                        </span>
                      )}
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="mx-deck__empty">
                  Rehberin ilk firmaları yayına alındığında burada görünecek.
                </p>
              )}

              <Link className="mx-deck__all" to="/firmalar">
                Tüm firmaları gör
                <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
              </Link>
            </aside>
          </div>
        </section>

        {/* ================= KAYAN KATEGORİ ŞERİDİ =================
           Çerçevesiz: zemin/çizgi yok, yalnız metin akar. Kategoriler
           aşağıdaki listede de okunur. */}
        <CategoryMarquee items={data.marquee} />

        {/* ================= KATEGORİLER ================= */}
        <section className="mx-sec container" aria-labelledby="mx-kategoriler">
          <div className="mx-head">
            <div>
              <p className="mx-head__eyebrow">Kategoriler</p>
              <h2 className="mx-head__title" id="mx-kategoriler">
                Ne arıyorsan, bir tık ötede.
              </h2>
              <p className="mx-head__desc">
                Hizmet alanını seç; o alandaki firmaları sayılarıyla birlikte gör.
              </p>
            </div>
            <Link className="mx-head__link" to="/firmalar">
              Tüm kategoriler
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </Link>
          </div>

          <div className="mx-cats">
            {data.tiles.map((tile) => (
              <Link key={tile.id} className="mx-cat" to={`/kategori/${tile.slug}`}>
                <span className="mx-cat__icon" aria-hidden="true">
                  <CategoryGlyph name={tile.name} size={19} />
                </span>
                <span className="mx-cat__body">
                  <span className="mx-cat__name">{tile.name}</span>
                  <span className="mx-cat__count">{tile.count} firma</span>
                </span>
                <ArrowUpRight className="mx-cat__go" size={16} strokeWidth={2} aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>

        {/* ================= ÖNE ÇIKAN FİRMALAR ================= */}
        {data.cards.length > 0 && (
          <section className="mx-sec mx-sec--firms container" aria-labelledby="mx-onecikan">
            <div className="mx-head">
              <div>
                <p className="mx-head__eyebrow">Vitrin</p>
                <h2 className="mx-head__title" id="mx-onecikan">
                  Öne çıkan firmalar
                </h2>
                <p className="mx-head__desc">
                  Rehberde öne çıkan işletmeler ve doğrudan iletişim bilgileri.
                </p>
              </div>
              <Link className="mx-head__link" to="/firmalar">
                Tümünü gör
                <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
              </Link>
            </div>

            <ul className="mx-firms">
              {data.cards.map((firm) => (
                <li key={firm.id}>
                  <Link className="mx-firm" to={`/firma/${firm.slug}`}>
                    <span className="mx-firm__top">
                      <span className="mx-firm__avatar" aria-hidden="true">
                        {initialsOf(firm.name)}
                      </span>
                      <span className="mx-firm__ids">
                        <span className="mx-firm__tag">{firm.category}</span>
                        <span className="mx-firm__name">{firm.name}</span>
                      </span>
                    </span>

                    {firm.place && (
                      <span className="mx-firm__place">
                        <MapPin size={13} strokeWidth={2} aria-hidden="true" />
                        {firm.place}
                      </span>
                    )}

                    <span className="mx-firm__foot">
                      {firm.phone ? (
                        <span className="mx-firm__phone">
                          <Phone size={13} strokeWidth={2.2} aria-hidden="true" />
                          {firm.phone}
                        </span>
                      ) : (
                        <span className="mx-firm__phone is-empty">Telefon eklenmedi</span>
                      )}
                      <span className="mx-firm__go" aria-hidden="true">
                        <ArrowUpRight size={16} strokeWidth={2.2} />
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* ================= NASIL ÇALIŞIR ================= */}
        <section className="mx-sec container" aria-labelledby="mx-nasil">
          <div className="mx-head">
            <div>
              <p className="mx-head__eyebrow">Üç adım</p>
              <h2 className="mx-head__title" id="mx-nasil">
                Aramaktan aramaya, üç adım.
              </h2>
            </div>
          </div>

          <ol className="mx-steps">
            {STEPS.map((step, i) => (
              <li className="mx-step" key={step.title}>
                <span className="mx-step__num" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="mx-step__title">{step.title}</h3>
                <p className="mx-step__text">{step.text}</p>
              </li>
            ))}
          </ol>

          <div className="mx-assure">
            <p className="mx-assure__item">
              <ShieldCheck size={17} strokeWidth={2} aria-hidden="true" />
              Onaylı işletme kayıtları
            </p>
            <p className="mx-assure__item">
              <Phone size={16} strokeWidth={2} aria-hidden="true" />
              Doğrudan iletişim, aracı yok
            </p>
            <p className="mx-assure__item">
              <Sparkles size={16} strokeWidth={2} aria-hidden="true" />
              Ücretsiz keşif
            </p>
          </div>
        </section>

        {/* ================= ŞEHİRLER ================= */}
        {data.cityChips.length > 0 && (
          <section className="mx-sec container" aria-labelledby="mx-sehirler">
            <div className="mx-cities">
              <div className="mx-cities__copy">
                <p className="mx-head__eyebrow">Kapsam</p>
                <h2 className="mx-cities__title" id="mx-sehirler">
                  Şehrini seç, yakınındakini gör.
                </h2>
                <p className="mx-cities__desc">
                  Rehber şehir şehir büyüyor. Kayıtlı illerden başla; ilçe ve kategori
                  filtreleriyle aradığın işletmeye in.
                </p>
                <Link className="mx-cities__all" to="/firmalar">
                  Tüm iller
                  <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
                </Link>
              </div>

              <div className="mx-cities__chips">
                {data.cityChips.map((c) => (
                  <Link key={c.id} className="mx-city" to={`/sehir/${c.slug}`}>
                    <span>{c.name}</span>
                    {c.count !== null && <span className="mx-city__count">{c.count}</span>}
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ================= CTA ================= */}
        <section className="mx-sec mx-sec--last container">
          <div className="mx-cta">
            <div className="mx-cta__copy">
              <span className="mx-cta__badge">
                <Store size={15} strokeWidth={2} aria-hidden="true" />
                İşletme sahibi misiniz?
              </span>
              <h2 className="mx-cta__title">Firmanız {brand.name}'de yer alsın.</h2>
              <p className="mx-cta__desc">
                Kategorisi ve ilçesiyle ekleyin; müşterileriniz sizi arasın, bulsun, gelsin.
              </p>
            </div>
            <div className="mx-cta__actions">
              <Link className="mx-cta__btn" to="/iletisim">
                Başvuru yapın
                <ArrowRight size={16} strokeWidth={2.2} aria-hidden="true" />
              </Link>
              <Link className="mx-cta__ghost" to="/firmalar">
                Rehberi keşfet
              </Link>
            </div>
          </div>
        </section>
      </div>
    </SEO>
  );
}
