import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { LocateFixed, Search, SearchX } from "lucide-react";
import { SEO } from "../components/SEO";
import CategorySelect from "../components/CategorySelect";
import { FirmGrid } from "../components/FirmCard";
import { CityLeadForm } from "../components/CityLeadForm";
import { EmptyState, InfoBanner } from "../components/ui";
import { FirmFilterField, FirmFilters } from "../components/FirmList";
import { getCityBySlug, listCategories, listCities } from "../lib/repo";
import { useCatalogCount, useCatalogFeed, useDistrictCounts } from "../lib/useCatalog";
import { searchScore } from "../lib/search";
import { slugProblem, slugProblemMessage } from "../lib/slugProblem";
import { slugify } from "../lib/slug";
import { buildListBreadcrumbJsonLd } from "../lib/seo";
import { useBrand } from "../brand/useBrand";
import type { ListBreadcrumbPage } from "../lib/seo";
import { clampSayfa, listSeoText, LIST_PAGE_SIZE, parseSayfa } from "../lib/seoBuild";
import { distanceKm } from "../lib/coordinates";
import { TR_ILLER } from "../data/trCities";
import { TR_ILCELERI } from "../data/trDistricts";
import type { Category } from "../lib/types";
import type { Coordinates } from "../lib/coordinates";
import "./firmsPage.css";

/**
 * Firma arama/listeleme sayfası. Aynı bileşen;
 *  /firmalar?q=…&kategori=&sehir=&ilce=
 *  /kategori/:catSlug
 *  /sehir/:citySlug
 *  /sehir/:citySlug/:district
 * yollarını karşılar (SEO dostu URL mimarisi).
 */
export default function FirmsPage() {
  const brand = useBrand();
  const params = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  /*
   * Keşif sayfalaması: statik gövdedeki ?sayfa=N bağlantıları bu parametreyi
   * okur (parseSayfa — seoBuild ile aynı fonksiyon). Sayfa 1 DIŞINDA
   * noindex'tir: dizin kapsamı /firmalar kanonik URL'inde birleşir, yalnızca
   * bağlantılar üzerinden keşif sağlar. Filtre/arama değişikliklerinde
   * `sayfa` silinir (sonuç daralınca boş sayfa kalmasın).
   */
  const sayfa = parseSayfa(searchParams.get("sayfa"));
  const [coords, setCoords] = useState<Coordinates | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  // Kategori çözümü
  let selectedCategory: Category | undefined;
  if (params.catSlug) selectedCategory = listCategories().find((c) => c.slug === params.catSlug);
  const qCat = searchParams.get("kategori");
  if (!selectedCategory && qCat) selectedCategory = listCategories().find((c) => c.slug === qCat);

  // Şehir / ilçe çözümü — yol parametresi yoksa tüm şehirler gösterilir
  const cityParam = params.citySlug ?? searchParams.get("sehir") ?? undefined;
  const city = cityParam ? getCityBySlug(cityParam) : undefined;
  // Kayıtlı şehir yoksa geçerli il adı TR_ILLER'den çözülür — hem ?sehir= hem
  // /sehir/:slug yolu için. Böylece 81 il için SEO sayfası ve boş sonuç
  // ekranı çalışır; yalnız gerçekten geçersiz slug 404'e düşer.
  const provinceName =
    !city && cityParam ? TR_ILLER.find((name) => slugify(name) === cityParam) : undefined;
  const placeName = city?.name ?? provinceName;
  const placeSlug = city?.slug ?? (provinceName ? cityParam : undefined);

  // Şehir filtresi: tüm iller listelenir (kayıtlı ilin kendi slug'ı korunur).
  const cityOptions = useMemo(() => {
    const slugByName = new Map(listCities().map((c) => [c.name, c.slug]));
    return TR_ILLER.map((name) => ({ name, slug: slugByName.get(name) ?? slugify(name) }));
  }, []);
  // URL'deki küçük harfli ilçe adını kanonik forma çevir (başlıkta doğru görünsün).
  // NOT: URLSearchParams.get zaten decode'lu değer döndürür; ek decodeURIComponent
  // yapılmaz — bare '%' içeren değerler (örn. ?ilce=100%) URIError'unu düşürürdü.
  // İlçe slug'ı sitemap'teki ile aynı normalizasyon (slugify) ile eşleştirilir:
  // toLocaleLowerCase("tr") İ→i verse de URL slug'ı ASCII olduğundan (i̇ değil)
  // İhsaniye/İscehisar gibi İ harfli ilçeler eşleşmiyordu.
  const districtParam =
    params.district ?? searchParams.get("ilce") ?? undefined;
  // Kayıtlı şehirde DB ilçeleri, kayıtsız ilde 81 ilin statik ilçe listesi.
  const districtOptions =
    city?.districts ?? (provinceName ? TR_ILCELERI[provinceName] ?? [] : []);
  const canonicalDistrict = districtOptions.find(
    (d) => slugify(d) === districtParam,
  );

  const queryText = searchParams.get("q") ?? "";
  const isRehbermax = brand.id === "rehbermax";

  // Kamu kataloğu sunucu tarafında sayfalandığı için firma arama/listeleme
  // kategori veya şehir seçimine bağlı değildir. Seçimler varsa filtre uygular.

  /*
   * Arama artık SUNUCUDA yapılır: yalnız filtreye uyan 30 satırlık dilim
   * indirilir, toplam sayı sunucudan gelir. Böylece 5.000/50.000 firmada da
   * sayfa aynı maliyetle açılır. Kategori adıyla eşleşen aramalar (ör.
   * "kuaför" → Kuaför kategorisi) eskisi gibi kategori kimliklerine çevrilip
   * sunucu filtresine eklenir.
   */
  const searchCategoryIds = useMemo(() => {
    const q = queryText.trim();
    if (!q) return [] as string[];
    return listCategories()
      .filter((category) => searchScore({ name: category.name }, q) !== null)
      .map((category) => category.id);
  }, [queryText]);

  // Katalog 30'arlı sayfalarla gelir; arama, kategori ve şehir isteğe bağlıdır.
  // DB'de bulunmayan ama statik listede olan illerde sonuç sorgusu çalışmaz.
  const feedEnabled = !cityParam || !!city;
  const feed = useCatalogFeed(
    {
      q: queryText || undefined,
      categoryId: selectedCategory?.id,
      cityId: city?.id,
      district: canonicalDistrict ?? districtParam,
      categoryIds: searchCategoryIds,
    },
    undefined,
    feedEnabled,
    sayfa,
  );

  /* Geçersiz sayfa kapsamı: biçim geçerli ama liste dışı ?sayfa=N (toplamı
   * aşan ya da boş listede) sessizce 1. sayfaya döner (replace) — soft-404
   * ve "boş sonuç" ekranı gösterilmez. Yüklenirken beklenir. */
  const expectedSayfa = clampSayfa(sayfa, feed.total);
  useEffect(() => {
    if (feed.loading || sayfa === expectedSayfa) return;
    const next = new URLSearchParams(searchParams);
    if (expectedSayfa <= 1) next.delete("sayfa");
    else next.set("sayfa", String(expectedSayfa));
    setSearchParams(next, { replace: true });
  }, [sayfa, expectedSayfa, feed.loading, feed.total, searchParams, setSearchParams]);

  /* Öncesi/sonrası zinciri: sayfa 1 dışında gerçek <a href> gezinmesi.
   * Filtre/q parametreleri korunur, yalnız `sayfa` değişir (loadMore UX'i
   * sayfa 1'de aynen sürer). */
  const pageCount = Math.max(1, Math.ceil(feed.total / LIST_PAGE_SIZE));
  const pageHref = (n: number) => {
    const next = new URLSearchParams(searchParams);
    if (n <= 1) next.delete("sayfa");
    else next.set("sayfa", String(n));
    const qs = next.toString();
    return `${location.pathname}${qs ? `?${qs}` : ""}`;
  };
  const results = feedEnabled ? feed.rows : [];

  /*
   * SEO/açıklama sayaçları — hook'lar erken dönüşten ÖNCE çağrılmalı.
   * Kapsam toplamı arama terimini içermez (meta açıklaması kapsamı anlatır);
   * kategori sayısı noindex kuralını besler.
   */
  const scopeTotal = useCatalogCount({
    categoryId: selectedCategory?.id,
    cityId: city?.id,
    district: canonicalDistrict ?? districtParam,
  });
  // Yalnız yol parametreli kategori sayfasında gerekir (noindex kuralı).
  const categoryFirmCount = useCatalogCount(
    { categoryId: selectedCategory?.id },
    Boolean(params.catSlug && selectedCategory),
  );

  /*
   * İlçe sayıları tek O(n) geçişte çıkar ve memo'lanır — code-reviewer bulgusu:
   * her render'da (arama her tuşta sayfayı yeniden render ettiğinden) ilçe
   * başına districtCompanyCount ile O(n) filtre koşuyordu. Sayaçlar
   * districtCountsByCity üzerinden alınır; anlambilim birebir korunur
   * (yalnızca published firmalar, ilçe adı casing'e duyarlı tam eşleşme,
   * seçili şehirle sınırlı).
   */
  /*
   * Tur 4: geçersiz slug → soft-404 noindex durumu. Geçerli yollarda
   * sorun null; davranış birebir korunur. Önceki davranışta geçersiz
   * slug sessizce filtresiz "Tüm Firmalar" render ediyordu.
   */
  const problem = slugProblem({
    catSlug: params.catSlug ?? searchParams.get("kategori") ?? undefined,
    citySlug: provinceName ? undefined : cityParam,
    district: districtParam,
    hasCategory: !!selectedCategory,
    hasCity: !!city,
    hasDistrict: !!canonicalDistrict,
  });

  // İlçe sayaçları: tek istek (RPC) veya sınırlı sütun taraması, 5 dk önbellek.
  const districtCountMap = useDistrictCounts(city?.id);

  /*
   * Konum sıralaması: ziyaretçi "Yakınımdakiler"i seçtiğinde yalnız koordinatı
   * olan firmalar mesafeye göre öne alınır; koordinatsızlar alaka sırasını
   * koruyarak sona eklenir.
   */
  const located = useMemo(() => {
    if (!coords) return { rows: results, distances: undefined as Record<string, number> | undefined };
    const rows = results.map((company) => {
      const has = company.latitude !== undefined && company.longitude !== undefined;
      const distance = has
        ? distanceKm(coords, {
            latitude: company.latitude as number,
            longitude: company.longitude as number,
          })
        : null;
      return { company, distance };
    });
    rows.sort((a, b) => {
      if (a.distance === null) return b.distance === null ? 0 : 1;
      if (b.distance === null) return -1;
      return a.distance - b.distance;
    });
    const distances: Record<string, number> = {};
    for (const row of rows) {
      if (row.distance !== null) distances[row.company.id] = row.distance;
    }
    return { rows: rows.map((row) => row.company), distances };
  }, [results, coords]);

  // Breadcrumb JSON-LD — yalnızca yol parametrelerine göre (sorgulu
  // /firmalar?kategori=… sürümleri canonical olarak /firmalar'a bağlanır).
  // Early return'den ÖNCE: hooks koşulsuz çağrılmalı.
  const breadcrumbJsonLd = useMemo(() => {
    if (params.catSlug && selectedCategory) {
      return [buildListBreadcrumbJsonLd({ kind: "kategori", name: selectedCategory.name, slug: selectedCategory.slug })];
    }
    if (params.citySlug && params.district && canonicalDistrict && placeName && placeSlug) {
      return [
        buildListBreadcrumbJsonLd({
          kind: "ilce",
          cityName: placeName,
          citySlug: placeSlug,
          districtName: canonicalDistrict,
        }),
      ];
    }
    if (params.citySlug && placeName && placeSlug) {
      return [buildListBreadcrumbJsonLd({ kind: "sehir", name: placeName, slug: placeSlug })];
    }
    return [buildListBreadcrumbJsonLd({ kind: "firmalar" })];
  }, [params.catSlug, params.citySlug, params.district, selectedCategory, canonicalDistrict, placeName, placeSlug]);

  /* Tur 4: geçersiz slug → noindex "bulunamadı" (soft-404 engeli). */
  if (problem) {
    return (
      <SEO title={`Sayfa bulunamadı | ${problem.value}`} noindex>
        <section className="container" style={{ textAlign: "center", padding: "64px 0 88px" }}>
          <p className="empty-state__icon" aria-hidden="true">
            <SearchX size={40} strokeWidth={1.4} />
          </p>
          <h1 className="section__title" style={{ margin: "10px 0 6px" }}>
            Sayfa bulunamadı
          </h1>
          <p className="section__desc" style={{ marginBottom: 22 }}>
            {slugProblemMessage(problem)} Filtreleri temizleyip firmaları listeleyin.
          </p>
          <Link className="btn btn--primary" to="/firmalar">
            Tüm firmalara dön
          </Link>
        </section>
      </SEO>
    );
  }

  const title = selectedCategory
    ? `${selectedCategory.name} — Firmalar`
    : canonicalDistrict && placeName
      ? `${placeName} / ${canonicalDistrict} Firmaları`
      : placeName
        ? `${placeName} Firmaları`
        : "Tüm Firmalar";

  /*
   * Faz 2B: SEO title/description — buildListPageSeo ile AYNI üreticiden
   * (listSeoText); sayı yalnız yayın firmalarından (listCompanies published-only).
   * `title` (H1/breadcrumb) DEĞİŞMEZ; sorgulu /firmalar/?kategori=… sürümlerinde
   * kapsam listPage'e göre daralır, canonical /firmalar/ olarak kalır.
   */
  const listPage: ListBreadcrumbPage = selectedCategory
    ? { kind: "kategori", name: selectedCategory.name, slug: selectedCategory.slug }
    : canonicalDistrict && placeName && placeSlug
      ? { kind: "ilce", cityName: placeName, citySlug: placeSlug, districtName: canonicalDistrict }
      : placeName && placeSlug
        ? { kind: "sehir", name: placeName, slug: placeSlug }
        : { kind: "firmalar" };
  // SEO/sayaç değeri toplam yayın firmasıdır (sonuç listesi değil);
  // /firmalar meta açıklaması bu sayıyı korur.
  const firmCount = provinceName ? 0 : scopeTotal;
  // Kayıtsız ilde "0 firma" metni yerine talep odaklı, dürüst bir açıklama.
  const emptyPlace = !!placeName && firmCount === 0 && !selectedCategory;
  const emptyWhere = canonicalDistrict ? `${placeName} ${canonicalDistrict}` : placeName;
  const seoText = emptyPlace
    ? {
        title: `${emptyWhere} Firmaları | ${brand.name}`,
        description: `${emptyWhere} için henüz kayıtlı firma bulunmuyor. İlk firma başvurusunu bu sayfadan yapın; ekibimiz kaydı tamamlasın.`,
      }
    : listSeoText(listPage, firmCount, brand.name);

  /*
   * Faz 1: yalnız YOL parametresiyle açılan kategori sayfası
   * (/kategori/:catSlug) yayın firması yoksa noindex,follow — sitemap'teki
   * seo.noindex kararıyla AYNI kural (categoryHasPublishedFirms). Sorgulu
   * /firmalar/?kategori=… kapsam dışı: canonical /firmalar/ zaten indeksli.
   */
  const categoryNoindex = !!params.catSlug && !!selectedCategory && categoryFirmCount === 0;
  // Kayıtsız il sayfası ince/boş içerik: firma eklenene kadar indekslenmez.
  const placeNoindex = !city && !!provinceName;

  function locate() {
    if (coords) {
      setCoords(null);
      setGeoError(null);
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoError("Tarayıcınız konum bilgisini paylaşmayı desteklemiyor.");
      return;
    }
    setGeoBusy(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setGeoBusy(false);
      },
      () => {
        setGeoError("Konum alınamadı. Tarayıcı izinlerini kontrol edip tekrar deneyin.");
        setGeoBusy(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  function updateParam(kind: "kategori" | "sehir" | "ilce", value: string) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(kind, kind === "ilce" ? value.toLowerCase() : value);
    else next.delete(kind);
    if (kind !== "ilce") next.delete("ilce"); // şehir/kategori değişince ilçe sıfırlanır
    next.delete("sayfa"); // filtre değişince sonuç aralığı değişir, sayfa sıfırlanır
    setSearchParams(next, { replace: true });
  }

  return (
    <SEO
      title={seoText.title}
      description={seoText.description}
      noindex={categoryNoindex || placeNoindex || sayfa > 1}
      jsonLd={breadcrumbJsonLd}
    >
      {/* Yol kırıntısı */}
      <nav className="container breadcrumb" style={{ marginTop: 16 }} aria-label="Konum">
        <b>
          <Link to="/">Ana sayfa</Link>
        </b>
        <span>›</span>
        <span>{title}</span>
      </nav>

      <section
        className={`section container${isRehbermax ? " fl-page" : ""}`}
        style={{ paddingTop: 12 }}
      >
        <div className={isRehbermax ? "fl-page__head" : "section__head"}>
          <div>
            {isRehbermax && <p className="fl-page__eyebrow">Firma rehberi</p>}
            <h1 className="section__title">{title}</h1>
            <p className={isRehbermax ? "fl-page__sub" : "section__desc"}>
              {isRehbermax
                ? "Firma adı ya da hizmetle arayın; kategori, şehir ve ilçe filtreleri isteğe bağlıdır."
                : "Firma adı ya da hizmet adıyla arayın; kategori, şehir ve ilçe filtreleriyle daraltın."}
            </p>
          </div>
        </div>

        {/* Filtre çubuğu — ortak firma listeleme standardı */}
        <FirmFilters
          total={firmCount}
          shown={results.length}
          unit="firma"
          hasFilters={Boolean(
            queryText.trim() || selectedCategory || city || districtParam,
          )}
          onClear={() => setSearchParams({}, { replace: true })}
          label="Firma arama filtreleri"
          twoUp
          extra={
            <button
              type="button"
              className={`fl-filters__geo${coords ? " is-active" : ""}`}
              onClick={locate}
              disabled={geoBusy}
              aria-pressed={!!coords}
              title={
                coords
                  ? "Mesafe sıralamasını kapat"
                  : "Tarayıcı konumunuza en yakın firmaları önceleyin"
              }
            >
              <LocateFixed size={14} strokeWidth={1.9} aria-hidden="true" />
              {geoBusy
                ? "Konum alınıyor…"
                : coords
                  ? "Konuma göre sıralı"
                  : "Yakınımdakiler"}
            </button>
          }
        >
          <FirmFilterField label="Firma adı veya hizmet" wide>
            <div className="fl-searchbox">
              {isRehbermax && <Search size={16} strokeWidth={2} aria-hidden="true" />}
              <input
                className="input"
                type="search"
                placeholder="Firma adı veya hizmet ara"
                aria-label="Arama terimi"
                defaultValue={queryText}
                onChange={(e) => updateParamQ(e.target.value)}
              />
            </div>
          </FirmFilterField>
          <FirmFilterField label="Kategori">
            <CategorySelect
              categories={listCategories().map((c) => ({ id: c.slug, name: c.name }))}
              value={selectedCategory?.slug ?? ""}
              onChange={(slug) => updateParam("kategori", slug)}
              allLabel="Tüm kategoriler"
              ariaLabel="Kategori"
            />
          </FirmFilterField>
          <FirmFilterField label="Şehir">
            <select
              className="input"
              aria-label="Şehir"
              value={city?.slug ?? (provinceName ? cityParam ?? "" : "")}
              onChange={(e) => {
                const value = e.target.value;
                const next = new URLSearchParams(searchParams);
                if (value) next.set("sehir", value);
                else next.delete("sehir");
                next.delete("ilce");
                next.delete("sayfa"); // filtre değişince sayfa sıfırlanır
                // /sehir/:slug yolundan seçim yapılırsa query tabanlı listeye dön.
                if (params.citySlug) {
                  const qs = next.toString();
                  navigate(qs ? `/firmalar?${qs}` : "/firmalar", { replace: true });
                } else {
                  setSearchParams(next, { replace: true });
                }
              }}
            >
              <option value="">Tüm şehirler</option>
              {cityOptions.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </FirmFilterField>
          <FirmFilterField label="İlçe" full>
            <select
              className="input"
              aria-label="İlçe"
              value={districtParam ?? ""}
              onChange={(e) => updateParam("ilce", e.target.value)}
              disabled={!placeName}
            >
              <option value="">
                {placeName ? "Tüm ilçeler" : "Önce şehir seçin"}
              </option>
              {districtOptions.map((d) => (
                <option key={d} value={slugify(d)}>
                  {d}
                  {city ? ` (${districtCountMap[d] ?? 0})` : ""}
                </option>
              ))}
            </select>
          </FirmFilterField>
        </FirmFilters>

        {geoError && (
          <div className="mt-14">
            <InfoBanner>{geoError}</InfoBanner>
          </div>
        )}

        {/* Sonuçlar — sunucudan sayfalanır; filtreler isteğe bağlıdır. */}
        {results.length > 0 ? (
          <>
            <FirmGrid
              companies={located.rows}
              distances={located.distances}
              maskPhone={isRehbermax}
            />
            {feed.hasMore && (
              <div className="mt-18" style={{ textAlign: "center" }}>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={feed.loadMore}
                  disabled={feed.loadingMore}
                >
                  {feed.loadingMore
                    ? "Yükleniyor…"
                    : `Daha fazla göster (${results.length}/${feed.total})`}
                </button>
              </div>
            )}
            {pageCount > 1 && (
              <nav
                aria-label="Sayfa bağlantıları"
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "8px 20px",
                  justifyContent: "center",
                  alignItems: "center",
                  margin: "18px 0",
                }}
              >
                {sayfa > 1 && <Link to={pageHref(sayfa - 1)}>← Önceki sayfa</Link>}
                <span className="text-muted small">
                  Sayfa {sayfa} / {pageCount}
                </span>
                {sayfa < pageCount && <Link to={pageHref(sayfa + 1)}>Sonraki sayfa →</Link>}
              </nav>
            )}
          </>
        ) : feed.loading ? (
          <p className="text-muted small mt-18">Firmalar yükleniyor…</p>
        ) : emptyPlace ? (
          <CityLeadForm
            placeName={placeName ?? ""}
            district={canonicalDistrict}
            cityId={city?.id}
          />
        ) : (
          <EmptyState
            title="Sonuç bulunamadı"
            description={
              isRehbermax
                ? "Arama terimini değiştirin ya da filtreleri temizleyip yeniden deneyin."
                : "Arama teriminizi değiştirin ya da filtreleri temizleyip tüm firmaları listeleyin."
            }
            action={
              <button
                className="btn btn--primary"
                onClick={() => setSearchParams({}, { replace: true })}
              >
                Filtreleri temizle
              </button>
            }
          />
        )}

        {/* Kategori sayfasına gelindiğinde benzer kategori önerisi */}
        {selectedCategory && (
          <div className="mt-18">
            <span className="text-muted small">
              Başka kategorilere bakın:{" "}
              {listCategories()
                .filter((c) => c.id !== selectedCategory.id)
                .slice(0, 4)
                .map((c) => (
                  <Link key={c.id} to={`/kategori/${c.slug}`} style={{ marginRight: 10 }}>
                    {c.name}
                  </Link>
                ))}
            </span>
          </div>
        )}
      </section>
    </SEO>
  );

  function updateParamQ(value: string) {
    const next = new URLSearchParams(searchParams);
    if (value.trim()) next.set("q", value.trim());
    else next.delete("q");
    next.delete("sayfa"); // arama değişince sonuç aralığı değişir
    setSearchParams(next, { replace: true });
  }
}
