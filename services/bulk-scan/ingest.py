"""ADAY → FİRMA KAYDI — doğrulama, mükerrer kontrolü ve taslak yazımı.

Kurallar (görev tanımıyla birebir):
  * Firma adı ve telefon zorunlu (şema `phone not null`); eksik aday
    kaydedilmez, nedeni raporlanır.
  * Kalıcı kapalı işletme kaydedilmez.
  * Mükerrer kontrolü ÜÇ katmanlı: bu servisin kalıcı `seen` anahtarları,
    Supabase'deki mevcut firmaların bellek indeksi (place id / telefon /
    ad + ilçe) ve satır bazında slug çakışması.
  * Koordinat yalnız gerçekten geldiyse yazılır; yoksa kolon NULL kalır.
  * Kayıt TASLAK doğar (`published=false`). Yayına alma mevcut güvenli
    yoldan (admin oturumu + `set_company_published`) yapılır.
  * Mevcut firma satırları güncellenmez/silinmez; yalnız yeni satır eklenir.
"""

from __future__ import annotations

from typing import Any

from supabase_rest import normalize_name, normalize_phone, normalize_text

REJECT_NO_NAME = "Firma adı yok"
REJECT_NO_PHONE = "Telefon yok — firma kaydı telefon gerektirir"
REJECT_CLOSED = "İşletme kalıcı olarak kapalı"
NOTE_DRY_RUN = "Supabase yazma kapalı — aday yalnız kaydedildi"


def is_closed(status: str) -> bool:
    packed = "".join(ch for ch in normalize_text(status) if ch.isalnum())
    return packed in ("closedpermanently", "kalicikapali")


def valid_coordinates(lat: Any, lng: Any) -> tuple[float, float] | None:
    """Geçerli koordinat çifti; yoksa/aralık dışıysa None (uydurma yok)."""
    try:
        latitude = float(lat)  # type: ignore[arg-type]
        longitude = float(lng)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    if not (-90.0 <= latitude <= 90.0 and -180.0 <= longitude <= 180.0):
        return None
    if latitude == 0.0 and longitude == 0.0:
        return None
    return latitude, longitude


def is_publishable(phone: str, address: str) -> bool:
    """Yayın için asgari bilgi: telefon + adres (uydurulmadan bulunmuş)."""
    return bool((phone or "").strip()) and bool((address or "").strip())


def dedupe_keys(candidate: dict[str, Any], district: str) -> list[str]:
    keys: list[str] = []
    place_id = (candidate.get("placeId") or "").strip()
    if place_id:
        keys.append(f"pid:{place_id}")
    phone = normalize_phone(candidate.get("phone") or "")
    if phone:
        keys.append(f"tel:{phone}")
    name = normalize_name(candidate.get("name") or "")
    if name:
        keys.append(f"nm:{name}|{normalize_text(district)}")
    return keys


def ingest_candidates(
    store: Any,
    sb: Any,
    task: dict[str, Any],
    candidates: list[dict[str, Any]],
    settings: dict[str, Any],
) -> dict[str, int]:
    """Bir görevin adaylarını işler; görev sayaçlarını döndürür."""
    del settings  # ileride yayın eşiği buradan yönetilebilir; şimdilik sabit
    run_id = task["run_id"]
    task_id = int(task["id"])
    city = task.get("city") or ""
    district = task.get("district") or ""
    category = task.get("category") or ""
    category_id = task.get("category_id") or ""

    counters = {"found": len(candidates), "added": 0, "duplicates": 0, "rejected": 0}

    index = None
    if sb is not None:
        try:
            index = sb.refresh_index()
        except Exception:  # noqa: BLE001 — index okunamazsa yazma yine denenir
            index = sb.index

    def record(status: str, candidate: dict[str, Any], **extra: Any) -> None:
        coords = valid_coordinates(candidate.get("latitude"), candidate.get("longitude"))
        store.record_company(
            run_id,
            task_id,
            status,
            city=city,
            district=district,
            category=category,
            name=(candidate.get("name") or "").strip(),
            phone=(candidate.get("phone") or "").strip(),
            address=(candidate.get("address") or "").strip(),
            latitude=coords[0] if coords else None,
            longitude=coords[1] if coords else None,
            **extra,
        )

    for candidate in candidates:
        name = (candidate.get("name") or "").strip()
        phone = (candidate.get("phone") or "").strip()

        if not name:
            counters["rejected"] += 1
            record("rejected", candidate, reason=REJECT_NO_NAME)
            continue
        if is_closed(candidate.get("businessStatus") or ""):
            counters["rejected"] += 1
            record("rejected", candidate, reason=REJECT_CLOSED)
            continue
        if not phone:
            counters["rejected"] += 1
            record("rejected", candidate, reason=REJECT_NO_PHONE)
            continue

        keys = dedupe_keys(candidate, district)
        if store.seen_has(keys):
            counters["duplicates"] += 1
            record("duplicate", candidate, reason="Bu taramada daha önce işlendi")
            continue

        reason = None
        if index is not None:
            reason = index.match(
                name, phone, district, (candidate.get("placeId") or "").strip()
            )
        if reason:
            counters["duplicates"] += 1
            record("duplicate", candidate, reason=f"Mükerrer: {reason}")
            continue

        if sb is None:
            record("pending", candidate, reason=NOTE_DRY_RUN)
            continue

        coords = valid_coordinates(candidate.get("latitude"), candidate.get("longitude"))
        try:
            company_id = sb.insert_company(
                name=name,
                phone=phone,
                address=(candidate.get("address") or "").strip(),
                district=district,
                city_name=city,
                category_id=category_id,
                email=(candidate.get("email") or "").strip(),
                website=(candidate.get("website") or "").strip(),
                place_id=(candidate.get("placeId") or "").strip(),
                latitude=coords[0] if coords else None,
                longitude=coords[1] if coords else None,
                google_maps_url=(candidate.get("googleMapsUrl") or "").strip(),
            )
        except Exception as exc:  # noqa: BLE001 — satır hatası görevi durdurmaz
            record("error", candidate, reason=f"Kayıt hatası: {exc}")
            continue

        store.add_seen(keys, run_id)
        counters["added"] += 1
        record("added", candidate, company_id=company_id)

    return counters
