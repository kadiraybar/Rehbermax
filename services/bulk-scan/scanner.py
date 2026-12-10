"""TARAMA ALT SÜRECİ — mevcut google-maps-scraper motorunu çağırır.

İkinci bir tarayıcı yazılmaz: `services/google-scraper/main.py scrape`
komutu aynen kullanılır (aynı HTTP istemcisi, aynı checkpoint mekanizması).
Her görev kendi CSV + SQLite checkpoint dosyasıyla çalışır; böylece yarım
kalan görev aynı sorguyla yeniden başlatıldığında scraper kaldığı yerden
devam eder.

`--direct` bilinçlidir: proxy dosyası yoksa doğrudan bağlantı kullanılır
(mevcut Scraper paneliyle aynı ayar). Eşzamanlılık üst katmanda sınırlanır
(varsayılan 1, en fazla 2) — servis kapasitesi aşılmaz.
"""

from __future__ import annotations

import csv
import os
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

SERVICE_ROOT = Path(__file__).resolve().parent
SERVICES_ROOT = SERVICE_ROOT.parent
DEFAULT_SCRAPER_ROOT = SERVICES_ROOT / "google-scraper"
DEFAULT_SCRAPER_MAIN = DEFAULT_SCRAPER_ROOT / "main.py"
DEFAULT_VENV_PYTHON = DEFAULT_SCRAPER_ROOT / ".venv" / "bin" / "python"
TERMINATE_GRACE_SEC = 10.0
POLL_SEC = 2.0


def _env_path(name: str, default: Path) -> Path:
    raw = os.environ.get(name, "").strip()
    return Path(raw) if raw else default


def scraper_root() -> Path:
    return _env_path("BULK_SCAN_SCRAPER_ROOT", DEFAULT_SCRAPER_ROOT)


def scraper_main() -> Path:
    return _env_path("BULK_SCAN_SCRAPER_MAIN", DEFAULT_SCRAPER_MAIN)


def scraper_python() -> str:
    raw = os.environ.get("BULK_SCAN_SCRAPER_PY", "").strip()
    if raw:
        return raw
    if DEFAULT_VENV_PYTHON.exists():
        return str(DEFAULT_VENV_PYTHON)
    return sys.executable


def build_query(search_term: str, district: str, city: str) -> str:
    term = (search_term or "").strip()
    if district:
        return f"{term} in {district}, {city}".strip()
    return f"{term} in {city}".strip()


@dataclass
class ScrapeResult:
    returncode: int | None
    error: str | None = None
    cancelled: bool = False


def _tail(path: Path, size: int = 700) -> str:
    try:
        data = path.read_bytes()[-size:]
        return data.decode("utf-8", "replace").strip()
    except OSError:
        return ""


def _terminate(proc: subprocess.Popen) -> None:
    try:
        proc.terminate()
    except OSError:
        return
    try:
        proc.wait(timeout=TERMINATE_GRACE_SEC)
        return
    except subprocess.TimeoutExpired:
        pass
    try:
        proc.kill()
        proc.wait(timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        pass


def run_scrape(
    task: dict[str, Any],
    settings: dict[str, Any],
    task_dir: Path,
    should_continue: Callable[[], bool],
    register_proc: Callable[[subprocess.Popen], None] | None = None,
) -> ScrapeResult:
    """Bir görevin taramasını çalıştırır (bitene kadar bekler)."""
    task_dir.mkdir(parents=True, exist_ok=True)
    csv_path = task_dir / "businesses.csv"
    db_path = task_dir / "state.sqlite3"
    log_path = task_dir / "scraper.log"
    max_pages = int(settings.get("maxPages") or 3)
    timeout = float(settings.get("taskTimeoutSec") or 900)

    query = build_query(
        task.get("search_term") or task.get("category") or "",
        task.get("district") or "",
        task.get("city") or "",
    )
    cmd = [
        scraper_python(),
        str(scraper_main()),
        "scrape",
        "--query",
        query,
        "--out",
        str(csv_path),
        "--reviews-out",
        str(task_dir / "reviews.csv"),
        "--db",
        str(db_path),
        "--workers",
        "1",
        "--max-pages",
        str(max(1, min(max_pages, 5))),
        "--direct",
        "--lang",
        "tr",
        "--gl",
        "tr",
        # E-posta zenginleştirmesi KAPALI: scraper her firmanın web sitesini
        # ayrıca çeker; yavaş/yanıt vermeyen sitelerde görevi dakikalarca
        # kilitliyor (gözlenen: 30 sn'lik tarama 300 sn zaman aşımına düştü).
        # Rehber kaydı için e-posta zorunlu değildir; Google Maps e-posta
        # yayınlamaz. Toplu taramada hız ve öngörülebilirlik önce gelir.
        "--no-emails",
    ]

    with log_path.open("wb") as log_file:
        try:
            proc = subprocess.Popen(
                cmd,
                cwd=str(scraper_root()),
                stdout=log_file,
                stderr=subprocess.STDOUT,
            )
        except OSError as exc:
            return ScrapeResult(None, f"Tarayıcı süreci başlatılamadı: {exc}")
        if register_proc:
            register_proc(proc)
        deadline = time.time() + timeout
        cancelled = False
        timed_out = False
        while True:
            code = proc.poll()
            if code is not None:
                break
            if not should_continue():
                _terminate(proc)
                cancelled = True
                break
            if time.time() > deadline:
                _terminate(proc)
                timed_out = True
                break
            time.sleep(POLL_SEC)

    # Sonuç dosyası HER durumda checkpoint'ten türetilir: alt süreç aramayı
    # bitirdikten sonra CSV'yi yazmadan sonlandırılmış olabilir (duraklatma /
    # zaman aşımı). `export` idempotenttir; yeniden deneme checkpoint'ten
    # devam ettiği için veri kaybolmaz.
    export_result = _export(csv_path, db_path, log_path)

    if cancelled:
        return ScrapeResult(proc.returncode, None, cancelled=True)
    if timed_out:
        return ScrapeResult(
            proc.returncode,
            f"Görev zaman aşımına uğradı ({int(timeout)} sn).",
        )
    if proc.returncode != 0:
        tail = _tail(log_path)
        return ScrapeResult(
            proc.returncode,
            f"Tarayıcı çıkış kodu {proc.returncode}." + (f" {tail}" if tail else ""),
        )
    return export_result


def _export(csv_path: Path, db_path: Path, log_path: Path) -> ScrapeResult:
    """CSV'yi scraper'ın SQLite checkpoint'inden yeniden üretir.

    Neden şart: duraklatma/durdurma alt süreci arama tamamlandıktan SONRA,
    CSV yazılmadan önce sonlandırabilir. Yeniden başlatmada scraper
    "Nothing pending" deyip çıkar ve CSV yalnız başlık satırıyla kalırdı —
    bulunan firmalar sessizce kaybolurdu. `export` bu boşluğu kapatır:
    checkpoint'teki tüm yerler CSV'ye yazılır (idempotent).
    """
    cmd = [
        scraper_python(),
        str(scraper_main()),
        "export",
        "--out",
        str(csv_path),
        "--db",
        str(db_path),
    ]
    try:
        done = subprocess.run(
            cmd,
            cwd=str(scraper_root()),
            capture_output=True,
            text=True,
            timeout=300,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return ScrapeResult(None, f"Sonuç dosyası üretilemedi: {exc}")
    if done.returncode != 0:
        detail = (done.stderr or done.stdout or "").strip()[-400:]
        return ScrapeResult(
            done.returncode,
            f"Sonuç dosyası üretilemedi (çıkış {done.returncode})." + (f" {detail}" if detail else ""),
        )
    try:
        with log_path.open("a", encoding="utf-8") as handle:
            handle.write("\n[bulk-scan] CSV checkpoint'ten yeniden üretildi.\n")
    except OSError:
        pass
    return ScrapeResult(0)


def _number(value: Any) -> float | None:
    try:
        text = str(value or "").strip()
        if text in ("", "0", "0.0"):
            return None
        return float(text)
    except (TypeError, ValueError):
        return None


def read_candidates(csv_path: Path) -> list[dict[str, Any]]:
    """Tarayıcının CSV çıktısını aday listesine çevirir (eksik alan = yok)."""
    if not csv_path.exists() or csv_path.stat().st_size == 0:
        return []
    out: list[dict[str, Any]] = []
    with csv_path.open("r", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            name = (row.get("name") or "").strip()
            if not name:
                continue
            phone = (row.get("phone") or "").strip() or (row.get("phone_intl") or "").strip()
            out.append(
                {
                    "name": name,
                    "phone": phone,
                    "address": (row.get("address") or "").strip(),
                    "website": (row.get("website") or "").strip(),
                    "email": (row.get("email") or "").strip(),
                    "placeId": (row.get("place_id") or "").strip(),
                    "category": (row.get("category") or "").split(",")[0].strip(),
                    "businessStatus": (row.get("business_status") or "").strip(),
                    "googleMapsUrl": (row.get("google_maps_url") or "").strip(),
                    "latitude": _number(row.get("lat")),
                    "longitude": _number(row.get("lng")),
                    "query": (row.get("query") or "").strip(),
                }
            )
    return out
