"""TOPLU TARAMA SERVİSİ — Türkiye geneli firma tarama kuyruğu (127.0.0.1:8789).

Mevcut Scraper panelinden (8788) BAĞIMSIZ ikinci modül. Kendi veritabanı
(`data/bulk_scan.sqlite3`), kendi kuyruğu ve kendi yürütücüsü vardır; iki
modülün görevleri/durumları birbirine karışmaz. Tarama motoru ortaktır
(`services/google-scraper` alt süreci).

Çalıştırma:
    services/google-scraper/.venv/bin/python services/bulk-scan/main.py

Ortam değişkenleri (isteğe bağlı):
    BULK_SCAN_PORT         varsayılan 8789
    BULK_SCAN_DATA         veri klasörü (varsayılan services/bulk-scan/data)
    SUPABASE_URL           (yoksa VITE_SUPABASE_URL)
    SUPABASE_SERVICE_ROLE_KEY   yalnız sunucu tarafı; istemciye gitmez
    BULK_SCAN_DRY_RUN=1    Supabase yazımını kapatır (yerel deneme)
"""

from __future__ import annotations

import logging
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

sys.path.insert(0, str(Path(__file__).resolve().parent))

import scanner  # noqa: E402
import supabase_rest  # noqa: E402
from coordinator import Coordinator  # noqa: E402
from store import (  # noqa: E402
    RUN_PAUSED,
    RUN_RUNNING,
    RUN_STOPPED,
    ScanStore,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("bulk-scan")

VERSION = "v1"
MAX_TASKS_PER_RUN = 100_000

ROOT = Path(__file__).resolve().parent


def _load_dotenv() -> None:
    """Proje kökündeki `.env` dosyasını okur (Vite ile aynı kaynak).

    Süreç ortamında zaten tanımlı bir değer EZİLMEZ. Anahtarlar yalnız bu
    Python sürecinde yaşar; tarayıcıya veya loglara yazılmaz.
    """
    env_path = ROOT.parents[1] / ".env"
    if not env_path.exists():
        return
    try:
        lines = env_path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return
    for line in lines:
        text = line.strip()
        if not text or text.startswith("#") or "=" not in text:
            continue
        key, value = text.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ and value:
            os.environ[key] = value


_load_dotenv()

DATA_DIR = Path(os.environ.get("BULK_SCAN_DATA", "") or (ROOT / "data"))
STORE = ScanStore(Path(os.environ.get("BULK_SCAN_DB", "") or (DATA_DIR / "bulk_scan.sqlite3")))

SUPABASE_URL = (
    os.environ.get("SUPABASE_URL", "").strip()
    or os.environ.get("VITE_SUPABASE_URL", "").strip()
)
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
DRY_RUN = os.environ.get("BULK_SCAN_DRY_RUN", "") == "1"
SUPABASE = None if DRY_RUN else supabase_rest.from_env(SUPABASE_URL, SUPABASE_KEY)

COORDINATOR = Coordinator(STORE, SUPABASE, DATA_DIR)


class CategoryIn(BaseModel):
    id: str = ""
    name: str
    searchTerm: str = ""


class SelectionIn(BaseModel):
    city: str
    districts: list[str] = []


class SettingsIn(BaseModel):
    maxPages: int = 3
    concurrency: int = 1
    skipCompleted: bool = True
    taskTimeoutSec: int = 900


class RunIn(BaseModel):
    selection: list[SelectionIn]
    categories: list[CategoryIn]
    settings: SettingsIn = SettingsIn()
    note: str = ""


class PublishedIn(BaseModel):
    companyIds: list[str] = []


@asynccontextmanager
async def lifespan(_app: FastAPI):
    COORDINATOR.start()
    log.info(
        "Toplu tarama servisi hazır — Supabase yazma: %s",
        "açık" if SUPABASE is not None else "KAPALI",
    )
    try:
        yield
    finally:
        COORDINATOR.shutdown()


app = FastAPI(title="Rehbermax Toplu Tarama Servisi", version=VERSION, lifespan=lifespan)


def _require_run(run_id: str) -> dict[str, Any]:
    run = STORE.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail={"message": "Tarama bulunamadı."})
    return run


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "version": VERSION,
        "supabase": SUPABASE is not None,
        "scraper": scanner.scraper_main().exists(),
        "activeTasks": COORDINATOR.active_tasks,
        "runsRunning": len(STORE.runs_by_status(RUN_RUNNING)),
    }


@app.post("/runs", status_code=201)
def create_run(body: RunIn) -> dict[str, Any]:
    categories: list[dict[str, str]] = []
    seen_categories: set[str] = set()
    for category in body.categories:
        name = (category.name or "").strip()
        if not name:
            continue
        key = (category.id or "").strip() or name
        if key in seen_categories:
            continue
        seen_categories.add(key)
        categories.append(
            {
                "id": (category.id or "").strip(),
                "name": name,
                "searchTerm": (category.searchTerm or "").strip() or name,
            }
        )
    if not categories:
        raise HTTPException(status_code=400, detail={"message": "En az bir kategori seçin."})

    selection: list[dict[str, Any]] = []
    for entry in body.selection:
        city = (entry.city or "").strip()
        if not city:
            continue
        districts = []
        seen_districts: set[str] = set()
        for district in entry.districts:
            name = (district or "").strip()
            if not name or name in seen_districts:
                continue
            seen_districts.add(name)
            districts.append(name)
        selection.append({"city": city, "districts": districts})
    if not selection:
        raise HTTPException(status_code=400, detail={"message": "En az bir şehir seçin."})

    estimated = sum(max(1, len(entry["districts"])) for entry in selection) * len(categories)
    if estimated > MAX_TASKS_PER_RUN:
        raise HTTPException(
            status_code=400,
            detail={"message": f"Seçim {estimated} görev üretiyor; üst sınır {MAX_TASKS_PER_RUN}."},
        )

    settings = {
        "maxPages": max(1, min(int(body.settings.maxPages or 3), 5)),
        "concurrency": max(1, min(int(body.settings.concurrency or 1), 2)),
        "skipCompleted": bool(body.settings.skipCompleted),
        "taskTimeoutSec": max(120, min(int(body.settings.taskTimeoutSec or 900), 3600)),
    }
    created = STORE.create_run(
        selection,
        categories,
        settings,
        note=(body.note or "").strip(),
        skip_completed=settings["skipCompleted"],
    )
    if created["total"] == 0:
        raise HTTPException(status_code=400, detail={"message": "Görev oluşturulamadı."})
    COORDINATOR.start()
    log.info("Yeni tarama %s — %s görev", created["runId"], created["total"])
    return created


@app.get("/runs")
def list_runs(limit: int = 50) -> dict[str, Any]:
    runs = []
    for run in STORE.list_runs(limit=max(1, min(limit, 200))):
        runs.append({**run, "counts": STORE.counts(run["runId"])})
    return {"runs": runs}


@app.get("/runs/{run_id}")
def run_detail(run_id: str) -> dict[str, Any]:
    detail = STORE.detail(run_id)
    if not detail:
        raise HTTPException(status_code=404, detail={"message": "Tarama bulunamadı."})
    return detail


@app.post("/runs/{run_id}/pause")
def pause_run(run_id: str) -> dict[str, Any]:
    run = _require_run(run_id)
    if run["status"] == RUN_RUNNING:
        STORE.set_run_status(run_id, RUN_PAUSED)
    return STORE.detail(run_id) or {}


@app.post("/runs/{run_id}/resume")
def resume_run(run_id: str) -> dict[str, Any]:
    run = _require_run(run_id)
    if run["status"] == RUN_STOPPED:
        raise HTTPException(
            status_code=409,
            detail={"message": "Durdurulmuş tarama sürdürülemez; yeni bir tarama başlatın."},
        )
    if run["status"] in (RUN_PAUSED, "done"):
        STORE.set_run_status(run_id, RUN_RUNNING)
        COORDINATOR.start()
    return STORE.detail(run_id) or {}


@app.post("/runs/{run_id}/stop")
def stop_run(run_id: str) -> dict[str, Any]:
    _require_run(run_id)
    STORE.set_run_status(run_id, RUN_STOPPED)
    return STORE.detail(run_id) or {}


@app.post("/runs/{run_id}/retry-failed")
def retry_failed(run_id: str) -> dict[str, Any]:
    run = _require_run(run_id)
    count = STORE.retry_failed(run_id)
    if count and run["status"] in (RUN_STOPPED, "done", RUN_PAUSED):
        STORE.set_run_status(run_id, RUN_RUNNING)
        COORDINATOR.start()
    return {"retried": count, "run": STORE.detail(run_id) or {}}


@app.get("/runs/{run_id}/companies")
def run_companies(
    run_id: str,
    status: str | None = None,
    publishable: bool = False,
    limit: int = 200,
    offset: int = 0,
) -> dict[str, Any]:
    _require_run(run_id)
    rows = STORE.list_companies(
        run_id,
        status=status or None,
        publishable_only=publishable,
        limit=max(1, min(limit, 500)),
        offset=max(0, offset),
    )
    return {"companies": rows}


@app.post("/runs/{run_id}/companies/published")
def mark_published(run_id: str, body: PublishedIn) -> dict[str, Any]:
    _require_run(run_id)
    count = STORE.mark_published(run_id, body.companyIds[:500])
    return {"marked": count}


@app.get("/runs/{run_id}/problems")
def run_problems(run_id: str, limit: int = 50) -> dict[str, Any]:
    _require_run(run_id)
    return {"problems": STORE.problems(run_id, limit=max(1, min(limit, 200)))}


if __name__ == "__main__":
    import uvicorn  # noqa: PLC0415

    port = int(os.environ.get("BULK_SCAN_PORT", "8789"))
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")
