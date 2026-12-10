"""SUPABASE REST İSTEMCİSİ — toplu taramanın firma yazma katmanı.

Servis anahtarı YALNIZ bu süreçte (sunucu tarafı) kullanılır; tarayıcıya
hiçbir zaman taşınmaz. Yazma mevcut şemayı kullanır:

  * `companies` — yeni satır TASLAK doğar (`published=false`). Yayına alma
    hâlâ mevcut güvenli yoldan (`set_company_published` RPC'si, admin
    oturumu) yapılır; bu modül yayın kararını vermez.
  * `socials.source = "google-maps-scraper"` — mevcut şemadaki kaynak
    işareti (0016 yayın istisnasının tek kapısı). Yeni kolon/tablo yok.
  * `cities` / `city_districts` — taranan şehir/ilçe rehberde yoksa
    eklenir ki kategori ve şehir bağlantıları doğru kurulsun (mevcut
    içe aktarma akışıyla aynı davranış).
  * Mevcut firma satırları ASLA güncellenmez veya silinmez.

RLS politikaları değiştirilmez; servis anahtarı RLS'i aşan sunucu
kimliğidir, bu yüzden yalnız EKLEME ve mükerrer kontrolü için okuma yapılır.
"""

from __future__ import annotations

import json
import threading
import time
from typing import Any

import requests

REQUEST_TIMEOUT = 45
PAGE = 1000
INDEX_TTL = 300.0

TR_MAP = str.maketrans(
    {
        "ç": "c", "Ç": "c", "ğ": "g", "Ğ": "g", "ı": "i", "I": "i", "İ": "i",
        "ö": "o", "Ö": "o", "ş": "s", "Ş": "s", "ü": "u", "Ü": "u",
    }
)

NAME_FILLER = {"ltd", "lti", "san", "tic", "sti", "inc", "llc", "co", "as"}


class SupabaseError(RuntimeError):
    def __init__(self, message: str, status: int | None = None, body: str = "") -> None:
        super().__init__(message)
        self.status = status
        self.body = body


def slugify(text: str) -> str:
    """src/lib/slug.ts ile aynı kural: Türkçe harfler sadeleşir."""
    out = (text or "").strip().translate(TR_MAP).lower()
    out = "".join(ch if (ch.isalnum() or ch in "- ") else "" for ch in out)
    out = "-".join(out.split())
    while "--" in out:
        out = out.replace("--", "-")
    return out.strip("-")


def normalize_text(text: str) -> str:
    return " ".join((text or "").translate(TR_MAP).lower().split())


def normalize_phone(raw: str) -> str:
    digits = "".join(ch for ch in (raw or "") if ch.isdigit())
    if digits.startswith("00"):
        digits = digits[2:]
    if len(digits) == 12 and digits.startswith("90"):
        digits = digits[2:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits


def normalize_name(raw: str) -> str:
    text = normalize_text(raw)
    cleaned = "".join(ch if (ch.isalnum() or ch.isspace()) else " " for ch in text)
    tokens = [t for t in cleaned.split() if t not in NAME_FILLER]
    return " ".join(tokens)


class CompanyIndex:
    """Mevcut firmaların belleğe alınmış mükerrer indeksi.

    Üç anahtar: Google Place ID (kesin), telefon (kesin), ad + ilçe
    (yakın). Yeni eklenen satırlar da indekse işlenir; aynı taramada
    bulunan firma ikinci kez eklenmez.
    """

    def __init__(self) -> None:
        self.place_ids: set[str] = set()
        self.phones: set[str] = set()
        self.names: set[str] = set()
        self.slugs: set[str] = set()
        self.loaded_at: float = 0.0
        self.loaded = False

    def load(self, rows: list[dict[str, Any]]) -> None:
        self.place_ids.clear()
        self.phones.clear()
        self.names.clear()
        self.slugs.clear()
        for row in rows:
            socials = row.get("socials") or {}
            if isinstance(socials, str):
                try:
                    socials = json.loads(socials)
                except ValueError:
                    socials = {}
            if not isinstance(socials, dict):
                socials = {}
            self.add(
                name=str(row.get("name") or ""),
                slug=str(row.get("slug") or ""),
                phone=str(row.get("phone") or ""),
                district=str(row.get("district") or ""),
                place_id=str(socials.get("placeId") or ""),
            )
        self.loaded_at = time.time()
        self.loaded = True

    def add(self, name: str, slug: str, phone: str, district: str, place_id: str) -> None:
        if place_id:
            self.place_ids.add(place_id)
        phone_key = normalize_phone(phone)
        if phone_key:
            self.phones.add(phone_key)
        name_key = normalize_name(name)
        if name_key:
            self.names.add(f"{name_key}|{normalize_text(district)}")
        if slug:
            self.slugs.add(slug)

    def match(self, name: str, phone: str, district: str, place_id: str) -> str | None:
        if place_id and place_id in self.place_ids:
            return "aynı Google Place ID"
        phone_key = normalize_phone(phone)
        if phone_key and phone_key in self.phones:
            return "aynı telefon"
        name_key = normalize_name(name)
        if name_key and f"{name_key}|{normalize_text(district)}" in self.names:
            return "aynı ad ve ilçe"
        return None


class SupabaseRest:
    def __init__(self, url: str, key: str, timeout: int = REQUEST_TIMEOUT) -> None:
        self.base = url.rstrip("/") + "/rest/v1"
        self.timeout = timeout
        self.session = requests.Session()
        self.session.headers.update(
            {
                "apikey": key,
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
            }
        )
        self.index = CompanyIndex()
        self.lock = threading.RLock()
        self._cities: dict[str, dict[str, str]] | None = None
        self._districts: set[tuple[str, str]] | None = None

    # ------------------------------------------------------------ temel
    def _request(
        self,
        method: str,
        path: str,
        params: dict[str, Any] | None = None,
        payload: Any = None,
        prefer: str | None = None,
    ) -> requests.Response:
        headers = {"Prefer": prefer} if prefer else {}
        last_error: Exception | None = None
        for attempt in range(3):
            try:
                res = self.session.request(
                    method,
                    self.base + path,
                    params=params,
                    data=json.dumps(payload, ensure_ascii=False).encode("utf-8")
                    if payload is not None
                    else None,
                    headers=headers,
                    timeout=self.timeout,
                )
            except requests.RequestException as exc:  # ağ hatası: kısa geri çekilme
                last_error = exc
                time.sleep(1.5 * (attempt + 1))
                continue
            if res.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                time.sleep(2.0 * (attempt + 1))
                continue
            if res.status_code >= 400:
                raise SupabaseError(
                    f"Supabase {method} {path} → HTTP {res.status_code}",
                    status=res.status_code,
                    body=res.text[:400],
                )
            return res
        raise SupabaseError(f"Supabase {method} {path} → bağlantı kurulamadı: {last_error}")

    def select(self, table: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        offset = 0
        while True:
            page_params = dict(params or {})
            page_params["limit"] = PAGE
            page_params["offset"] = offset
            res = self._request("GET", f"/{table}", params=page_params)
            try:
                batch = res.json() or []
            except ValueError:
                break
            if not isinstance(batch, list):
                break
            rows.extend(batch)
            if len(batch) < PAGE:
                break
            offset += PAGE
        return rows

    def insert(self, table: str, row: dict[str, Any], on_conflict: str | None = None) -> dict[str, Any]:
        params = {"on_conflict": on_conflict} if on_conflict else None
        prefer = "return=representation"
        if on_conflict:
            prefer += ",resolution=ignore-duplicates"
        res = self._request(
            "POST", f"/{table}", params=params, payload=[row], prefer=prefer
        )
        try:
            data = res.json()
        except ValueError:
            data = []
        if isinstance(data, list) and data:
            return data[0]
        return {}

    # ------------------------------------------------------ mükerrer index
    def refresh_index(self, force: bool = False) -> CompanyIndex:
        with self.lock:
            if not force and self.index.loaded and time.time() - self.index.loaded_at < INDEX_TTL:
                return self.index
            rows = self.select(
                "companies", {"select": "id,name,slug,phone,district,socials"}
            )
            self.index.load(rows)
            return self.index

    # ------------------------------------------------------- şehir / ilçe
    def _load_places(self) -> None:
        if self._cities is None:
            cities = self.select("cities", {"select": "id,name,slug"})
            self._cities = {
                normalize_text(str(row.get("name") or "")): {
                    "id": str(row.get("id")),
                    "slug": str(row.get("slug") or ""),
                }
                for row in cities
            }
        if self._districts is None:
            rows = self.select("city_districts", {"select": "city_id,district"})
            self._districts = {
                (str(row.get("city_id")), normalize_text(str(row.get("district") or "")))
                for row in rows
            }

    def city_id(self, city: str, create: bool = True) -> str:
        """Şehir kimliği; rehberde yoksa ekler (bağlantılar kırılmasın)."""
        with self.lock:
            self._load_places()
            assert self._cities is not None
            key = normalize_text(city)
            found = self._cities.get(key)
            if found:
                return found["id"]
            if not create:
                return ""
            slug = slugify(city) or "sehir"
            used = {info["slug"] for info in self._cities.values()}
            base = slug
            n = 2
            while slug in used:
                slug = f"{base}-{n}"
                n += 1
            row = self.insert("cities", {"name": city, "slug": slug})
            city_id = str(row.get("id") or "")
            if not city_id:
                # Yarış: başka bir süreç eklemiş olabilir → yeniden oku.
                self._cities = None
                self._load_places()
                assert self._cities is not None
                return self._cities.get(key, {}).get("id", "")
            self._cities[key] = {"id": city_id, "slug": slug}
            return city_id

    def ensure_district(self, city_id: str, district: str) -> None:
        name = (district or "").strip()
        if not city_id or not name:
            return
        with self.lock:
            self._load_places()
            assert self._districts is not None
            key = (city_id, normalize_text(name))
            if key in self._districts:
                return
            self.insert("city_districts", {"city_id": city_id, "district": name}, on_conflict="city_id,district")
            self._districts.add(key)

    # ------------------------------------------------------------- firma
    def company_index(self) -> CompanyIndex:
        return self.refresh_index()

    def insert_company(
        self,
        *,
        name: str,
        phone: str,
        address: str,
        district: str,
        city_name: str,
        category_id: str,
        email: str = "",
        website: str = "",
        place_id: str = "",
        latitude: float | None = None,
        longitude: float | None = None,
        google_maps_url: str = "",
    ) -> str:
        """Firmayı TASLAK olarak ekler (published=false). Var olan satıra dokunmaz."""
        city_id = self.city_id(city_name)
        self.ensure_district(city_id, district)
        socials: dict[str, Any] = {"source": "google-maps-scraper"}
        if place_id:
            socials["placeId"] = place_id
        if google_maps_url:
            socials["googleMapsUrl"] = google_maps_url
        base_slug = slugify(name) or "firma"
        with self.lock:
            for attempt in range(6):
                slug = base_slug if attempt == 0 else f"{base_slug}-{attempt + 1}"
                if slug in self.index.slugs:
                    continue
                row: dict[str, Any] = {
                    "name": name,
                    "slug": slug,
                    "category_id": category_id or None,
                    "city_id": city_id or None,
                    "district": district or "",
                    "address": address or "",
                    "phone": phone,
                    "email": email or None,
                    "website": website or None,
                    "socials": socials,
                    "description": "",
                    "images": [],
                    "hours": {},
                    "featured": False,
                    "published": False,
                }
                # Koordinat yalnız gerçekten varsa yazılır; yoksa kolon NULL kalır
                # (sahte koordinat üretilmez).
                if latitude is not None and longitude is not None:
                    row["latitude"] = latitude
                    row["longitude"] = longitude
                try:
                    created = self.insert("companies", row)
                except SupabaseError as exc:
                    if exc.status in (409, 422) and "duplicate" in exc.body.lower():
                        continue
                    raise
                company_id = str(created.get("id") or "")
                self.index.add(
                    name=name,
                    slug=slug,
                    phone=phone,
                    district=district,
                    place_id=place_id,
                )
                return company_id
        raise SupabaseError("Benzersiz slug üretilemedi (6 deneme).")


def from_env(url: str, key: str) -> SupabaseRest | None:
    """Anahtarlar yoksa None döner — servis yazmadan (kuru) çalışır."""
    if not url or not key:
        return None
    return SupabaseRest(url, key)
