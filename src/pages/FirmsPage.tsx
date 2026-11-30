import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { LocateFixed, SearchX } from "lucide-react";
import { SEO } from "../components/SEO";
import CategorySelect from "../components/CategorySelect";
import { FirmGrid } from "../components/FirmCard";
import { CityLeadForm } from "../components/CityLeadForm";
import { EmptyState, InfoBanner } from "../components/ui";
import { FirmFilterField, FirmFilters } from "../components/FirmList";
import { districtCountsByCity, getCityBySlug, listCategories, listCities, listCompanies } from "../lib/repo";
import { slugProblem, slugProblemMessage } from "../lib/slugProblem";
import { slugify } from "../lib/slug";
import { buildListBreadcrumbJsonLd } from "../lib/seo";
import { useBrand } from "../brand/useBrand";
import type { ListBreadcrumbPage } from "../lib/seo";
import { categoryHasPublishedFirms, listSeoText } from "../lib/seoBuild";
import { distanceKm } from "../lib/coordinates";
import { TR_ILLER } from "../data/trCities";
import { TR_ILCELERI } from "../data/trDistricts";
import type { Category } from "../lib/types";
import type { Coordinates } from "../lib/coordinates";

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

  const results = useMemo(() => {
    // Kayıtlı olmayan ilde firma yoktur: filtresiz tüm firmalar gösterilmez.
    if (cityParam && !city) return [];
    return listCompanies({
      q: queryText || undefined,
      categoryId: selectedCategory?.id,
      citySlug: city?.slug,
      district: canonicalDistrict ?? districtParam,
    });
  }, [queryText, selectedCategory, city, cityParam, canonicalDistrict, districtParam]);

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

  const districtCounts = useMemo(
    () => (city ? districtCountsByCity(city.id) : new Map<string, number>()),
    [city],
  );

  /*
   * Konum sıralaması: ziyaretçi "Yakınımdakiler"i seçtiğinde yalnız koordinatı
   * olan firmalar mesafeye göre öne alınır; koordinatsızlar alaka sırasını
   * koruyarak sona eklenir.
   */
  const located = useMemo(() => {
    if (!coords) return { ids: results.map((c) => c.id), distances: undefined };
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
    return { ids: rows.map((row) => row.company.id), distances };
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
  const firmCount = provinceName
    ? 0
    : listCompanies({
        categoryId: selectedCategory?.id,
        citySlug: city?.slug,
        district: listPage.kind === "ilce" ? listPage.districtName : undefined,
      }).length;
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
  const categoryNoindex =
    !!params.catSlug &&
    !!selectedCategory &&
    !categoryHasPublishedFirms(listCompanies(), selectedCategory.id);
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
    setSearchParams(next, { replace: true });
  }

  return (
    <SEO
      title={seoText.title}
      description={seoText.description}
      noindex={categoryNoindex || placeNoindex}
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

      <section className="section container" style={{ paddingTop: 12 }}>
        <div className="section__head">
          <div>
            <h1 className="section__title">{title}</h1>
            <p className="section__desc">
              Firma adı ya da hizmet adıyla arayın; kategori, şehir ve ilçe filtreleriyle daraltın.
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
            <input
              className="input"
              type="search"
              placeholder="Firma adı veya hizmet ara"
              aria-label="Arama terimi"
              defaultValue={queryText}
              onChange={(e) => updateParamQ(e.target.value)}
            />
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
                  {city ? ` (${districtCounts.get(d) ?? 0})` : ""}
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

        {/* Sonuçlar */}
        {results.length > 0 ? (
          <FirmGrid ids={located.ids} distances={located.distances} />
        ) : emptyPlace ? (
          <CityLeadForm
            placeName={placeName ?? ""}
            district={canonicalDistrict}
            cityId={city?.id}
          />
        ) : (
          <EmptyState
            title="Sonuç bulunamadı"
            description="Arama teriminizi değiştirin ya da filtreleri temizleyip tüm firmaları listeleyin."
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
    setSearchParams(next, { replace: true });
  }
}
