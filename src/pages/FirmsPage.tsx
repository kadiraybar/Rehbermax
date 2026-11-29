import { useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { SearchX } from "lucide-react";
import { SEO } from "../components/SEO";
import CategorySelect from "../components/CategorySelect";
import { FirmGrid } from "../components/FirmCard";
import { EmptyState } from "../components/ui";
import { FirmFilterField, FirmFilters } from "../components/FirmList";
import { districtCountsByCity, getCityBySlug, listCategories, listCities, listCompanies } from "../lib/repo";
import { slugProblem, slugProblemMessage } from "../lib/slugProblem";
import { slugify } from "../lib/slug";
import { buildListBreadcrumbJsonLd } from "../lib/seo";
import type { ListBreadcrumbPage } from "../lib/seo";
import { categoryHasPublishedFirms, listSeoText } from "../lib/seoBuild";
import { TR_ILLER } from "../data/trCities";
import type { Category } from "../lib/types";

/**
 * Firma arama/listeleme sayfası. Aynı bileşen;
 *  /firmalar?q=…&kategori=&sehir=&ilce=
 *  /kategori/:catSlug
 *  /sehir/:citySlug
 *  /sehir/:citySlug/:district
 * yollarını karşılar (SEO dostu URL mimarisi).
 */
export default function FirmsPage() {
  const params = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  // Kategori çözümü
  let selectedCategory: Category | undefined;
  if (params.catSlug) selectedCategory = listCategories().find((c) => c.slug === params.catSlug);
  const qCat = searchParams.get("kategori");
  if (!selectedCategory && qCat) selectedCategory = listCategories().find((c) => c.slug === qCat);

  // Şehir / ilçe çözümü — yol parametresi yoksa tüm şehirler gösterilir
  const cityParam = params.citySlug ?? searchParams.get("sehir") ?? undefined;
  const city = cityParam ? getCityBySlug(cityParam) : undefined;
  // Firma kaydı olmayan ama geçerli bir il seçildiğinde (ör. Ankara) 404 yerine
  // boş sonuç gösterilir; ad TR_ILLER'den çözülür. Yol tabanlı /sehir/:slug
  // adresleri bu kapsam dışıdır (SEO rotaları yalnız kayıtlı iller için).
  const provinceName =
    !city && cityParam && !params.citySlug
      ? TR_ILLER.find((name) => slugify(name) === cityParam)
      : undefined;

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
  const canonicalDistrict = city?.districts.find(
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

  // Breadcrumb JSON-LD — yalnızca yol parametrelerine göre (sorgulu
  // /firmalar?kategori=… sürümleri canonical olarak /firmalar'a bağlanır).
  // Early return'den ÖNCE: hooks koşulsuz çağrılmalı.
  const breadcrumbJsonLd = useMemo(() => {
    if (params.catSlug && selectedCategory) {
      return [buildListBreadcrumbJsonLd({ kind: "kategori", name: selectedCategory.name, slug: selectedCategory.slug })];
    }
    if (params.citySlug && params.district && canonicalDistrict && city) {
      return [
        buildListBreadcrumbJsonLd({
          kind: "ilce",
          cityName: city.name,
          citySlug: city.slug,
          districtName: canonicalDistrict,
        }),
      ];
    }
    if (params.citySlug && city) {
      return [buildListBreadcrumbJsonLd({ kind: "sehir", name: city.name, slug: city.slug })];
    }
    return [buildListBreadcrumbJsonLd({ kind: "firmalar" })];
  }, [params.catSlug, params.citySlug, params.district, selectedCategory, canonicalDistrict, city]);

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
    : canonicalDistrict
      ? `${city?.name ?? ""} / ${canonicalDistrict} Firmaları`
      : city
        ? `${city.name} Firmaları`
        : provinceName
          ? `${provinceName} Firmaları`
          : "Tüm Firmalar";

  /*
   * Faz 2B: SEO title/description — buildListPageSeo ile AYNI üreticiden
   * (listSeoText); sayı yalnız yayın firmalarından (listCompanies published-only).
   * `title` (H1/breadcrumb) DEĞİŞMEZ; sorgulu /firmalar/?kategori=… sürümlerinde
   * kapsam listPage'e göre daralır, canonical /firmalar/ olarak kalır.
   */
  const listPage: ListBreadcrumbPage = selectedCategory
    ? { kind: "kategori", name: selectedCategory.name, slug: selectedCategory.slug }
    : canonicalDistrict && city
      ? { kind: "ilce", cityName: city.name, citySlug: city.slug, districtName: canonicalDistrict }
      : city
        ? { kind: "sehir", name: city.name, slug: city.slug }
        : { kind: "firmalar" };
  const firmCount = provinceName
    ? 0
    : listCompanies({
        categoryId: selectedCategory?.id,
        citySlug: city?.slug,
        district: listPage.kind === "ilce" ? listPage.districtName : undefined,
      }).length;
  const seoText = provinceName
    ? {
        title: `${provinceName} Firmaları | RehberiX`,
        description: `${provinceName} için henüz kayıtlı firma bulunmuyor. Afyonkarahisar ve ilçelerindeki firmaları kategori ve ilçe filtreleriyle keşfedin.`,
      }
    : listSeoText(listPage, firmCount);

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
      noindex={categoryNoindex}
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
                updateParam("sehir", e.target.value);
                const nextCity = listCities().find((c) => c.slug === e.target.value);
                if (nextCity) {
                  const next = new URLSearchParams(searchParams);
                  next.delete("ilce");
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
              disabled={!city}
            >
              <option value="">
                {city ? "Tüm ilçeler" : provinceName ? `${provinceName} için ilçe kaydı yok` : "Önce şehir seçin"}
              </option>
              {city?.districts.map((d) => (
                <option key={d} value={slugify(d)}>
                  {d} ({districtCounts.get(d) ?? 0})
                </option>
              ))}
            </select>
          </FirmFilterField>
        </FirmFilters>

        {/* Sonuçlar */}
        {results.length > 0 ? (
          <FirmGrid ids={results.map((c) => c.id)} />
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
