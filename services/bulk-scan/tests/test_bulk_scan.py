"""TOPLU TARAMA — birim ve kuyruk testleri (stdlib unittest; ağ gerekmez).

Çalıştırma:
    services/google-scraper/.venv/bin/python -m unittest discover -s services/bulk-scan/tests -v
"""

from __future__ import annotations

import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVICE_DIR))

import ingest  # noqa: E402
import scanner  # noqa: E402
from coordinator import Coordinator  # noqa: E402
from store import (  # noqa: E402
    RUN_DONE,
    RUN_RUNNING,
    RUN_STOPPED,
    RUN_PAUSED,
    TASK_DONE,
    TASK_FAILED,
    TASK_PENDING,
    TASK_RUNNING,
    TASK_SKIPPED,
    ScanStore,
)

STUB_SCRAPER = '''
import csv, sys

args = sys.argv[1:]


if args and args[0] == "export":
    # Test sahte tarayıcısı checkpoint tutmaz; export mevcut CSV'yi bozmadan çıkar.
    sys.exit(0)


def arg(name):
    return args[args.index(name) + 1]


out = arg("--out")
query = arg("--query")
digits = "5" + f"{abs(hash(query)) % 10**9:09d}"
fields = ["name", "phone", "phone_intl", "address", "website", "email", "rating",
          "review_count", "hours", "lat", "lng", "place_id", "category",
          "business_status", "google_maps_url", "query"]
rows = [
    {"name": "Sabit Firma", "phone": "0312 555 11 22", "address": "Test Cad. 1",
     "lat": "38.75", "lng": "30.53", "place_id": "PID-SABIT", "category": "Banka",
     "business_status": "OPERATIONAL", "query": query},
    {"name": "Firma " + query, "phone": digits, "address": "İkinci Cad. 2",
     "place_id": "PID-" + str(abs(hash(query))), "category": "Banka",
     "business_status": "OPERATIONAL", "query": query},
    {"name": "Telefonsuz Firma", "phone": "", "place_id": "PID-NOPHONE",
     "address": "Üçüncü Cad. 3", "business_status": "OPERATIONAL", "query": query},
    {"name": "Kapanmış Firma", "phone": "0312 000 00 00", "place_id": "PID-CLOSED",
     "address": "", "business_status": "CLOSED_PERMANENTLY", "query": query},
]
with open(out, "w", newline="", encoding="utf-8") as handle:
    writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        writer.writerow(row)
'''

CATEGORY_BANKA = {"id": "cat-banka", "name": "Bankalar", "searchTerm": "banka"}
CATEGORY_HASTANE = {"id": "cat-hastane", "name": "Hastaneler", "searchTerm": "hastane"}


class FakeIndex:
    def __init__(self) -> None:
        self.place_ids: set[str] = set()

    def match(self, name: str, phone: str, district: str, place_id: str) -> str | None:
        if place_id and place_id in self.place_ids:
            return "aynı Google Place ID"
        return None

    def add(self, name: str, slug: str, phone: str, district: str, place_id: str) -> None:
        if place_id:
            self.place_ids.add(place_id)


class FakeSupabase:
    def __init__(self) -> None:
        self.index = FakeIndex()
        self.rows: list[dict] = []

    def refresh_index(self) -> FakeIndex:
        return self.index

    def insert_company(self, **kwargs) -> str:
        self.rows.append(kwargs)
        self.index.add(
            name=kwargs.get("name", ""),
            slug="",
            phone=kwargs.get("phone", ""),
            district=kwargs.get("district", ""),
            place_id=kwargs.get("place_id", ""),
        )
        return f"co-{len(self.rows)}"


class TaskExpansionTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.store = ScanStore(Path(self.tmp.name) / "queue.sqlite3")

    def tearDown(self) -> None:
        self.store.close()
        self.tmp.cleanup()

    def test_sehir_ilce_kategori_kombinasyonlari(self) -> None:
        created = self.store.create_run(
            [
                {"city": "Ankara", "districts": ["Çankaya", "Keçiören"]},
                {"city": "Afyonkarahisar", "districts": ["Merkez", "Sandıklı"]},
            ],
            [CATEGORY_BANKA, CATEGORY_HASTANE],
            {"maxPages": 1, "concurrency": 1},
        )
        self.assertEqual(created["total"], 8)
        tasks = self.store.run_tasks(created["runId"])
        keys = {(t["city"], t["district"], t["category"]) for t in tasks}
        self.assertIn(("Ankara", "Çankaya", "Bankalar"), keys)
        self.assertIn(("Afyonkarahisar", "Sandıklı", "Hastaneler"), keys)
        self.assertEqual(len(keys), 8)
        self.assertTrue(all(t["status"] == TASK_PENDING for t in tasks))

    def test_ayni_kombo_tekrar_eklenmez(self) -> None:
        created = self.store.create_run(
            [
                {"city": "Ankara", "districts": ["Çankaya"]},
                {"city": "Ankara", "districts": ["Çankaya"]},
            ],
            [CATEGORY_BANKA],
            {},
        )
        self.assertEqual(created["total"], 1)

    def test_tamamlanan_gorev_yeni_taramada_atlanir(self) -> None:
        first = self.store.create_run(
            [{"city": "Ankara", "districts": ["Çankaya"]}], [CATEGORY_BANKA], {}
        )
        task = self.store.run_tasks(first["runId"])[0]
        self.store.finish_task(int(task["id"]), 3, 1, 2, 0)
        second = self.store.create_run(
            [{"city": "Ankara", "districts": ["Çankaya"]}], [CATEGORY_BANKA], {}
        )
        self.assertEqual(second["skipped"], 1)
        skipped = self.store.run_tasks(second["runId"])[0]
        self.assertEqual(skipped["status"], TASK_SKIPPED)
        # Kullanıcı açıkça yeniden taramak isterse görev yine üretilir.
        third = self.store.create_run(
            [{"city": "Ankara", "districts": ["Çankaya"]}], [CATEGORY_BANKA], {}, skip_completed=False
        )
        self.assertEqual(third["skipped"], 0)
        self.assertEqual(self.store.run_tasks(third["runId"])[0]["status"], TASK_PENDING)


class QueueRecoveryTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "queue.sqlite3"
        self.store = ScanStore(self.path)

    def tearDown(self) -> None:
        try:
            self.store.close()
        except Exception:  # noqa: BLE001 — testte zaten kapatılmış olabilir
            pass
        self.tmp.cleanup()

    def test_gorev_iki_kez_sahiplenilemez(self) -> None:
        created = self.store.create_run(
            [{"city": "Ankara", "districts": ["Çankaya"]}], [CATEGORY_BANKA], {}
        )
        first = self.store.claim_task()
        self.assertIsNotNone(first)
        second = self.store.claim_task()
        self.assertIsNone(second)
        self.assertEqual(self.store.get_task(int(first["id"]))["status"], TASK_RUNNING)
        self.assertEqual(self.store.run_tasks(created["runId"])[0]["status"], TASK_RUNNING)

    def test_yarim_gorev_yeniden_baslatmada_kuyruga_doner(self) -> None:
        created = self.store.create_run(
            [{"city": "Ankara", "districts": ["Çankaya"]}], [CATEGORY_BANKA], {}
        )
        self.store.claim_task()
        self.store.close()
        reopened = ScanStore(self.path)
        try:
            task = reopened.run_tasks(created["runId"])[0]
            self.assertEqual(task["status"], TASK_PENDING)
            self.assertEqual(task["attempts"], 0)
        finally:
            reopened.close()
            self.store = ScanStore(self.path)

    def test_duraklatma_ve_durdurma(self) -> None:
        created = self.store.create_run(
            [{"city": "Ankara", "districts": ["A", "B", "C"]}], [CATEGORY_BANKA], {}
        )
        run_id = created["runId"]
        self.store.set_run_status(run_id, RUN_PAUSED)
        self.assertIsNone(self.store.claim_task())
        self.store.set_run_status(run_id, RUN_STOPPED)
        statuses = {t["status"] for t in self.store.run_tasks(run_id)}
        self.assertEqual(statuses, {TASK_SKIPPED})
        self.assertEqual(self.store.run_status(run_id), RUN_STOPPED)

    def test_basarisiz_gorev_tekrar_denenir_veya_kalir(self) -> None:
        created = self.store.create_run(
            [{"city": "Ankara", "districts": ["A"]}, {"city": "Ankara", "districts": ["B"]}],
            [CATEGORY_BANKA],
            {},
        )
        run_id = created["runId"]
        first = self.store.claim_task()
        assert first is not None
        self.assertEqual(
            self.store.fail_task(int(first["id"]), "geçici hata", max_attempts=2, retry_delay=0),
            TASK_PENDING,
        )
        second = self.store.claim_task()
        self.assertEqual(second["id"], first["id"])
        self.assertEqual(
            self.store.fail_task(int(second["id"]), "kalıcı hata", max_attempts=2, retry_delay=0),
            TASK_FAILED,
        )
        third = self.store.claim_task()
        self.assertNotEqual(third["id"], first["id"])
        self.store.finish_task(int(third["id"]), 0, 0, 0, 0)
        self.store.fail_task(int(second["id"]), "kalıcı hata", max_attempts=1, retry_delay=0)
        self.assertEqual(self.store.retry_failed(run_id), 1)
        self.assertEqual(self.store.get_task(int(second["id"]))["status"], TASK_PENDING)


class IngestionRulesTest(unittest.TestCase):
    def test_telefon_normalizasyonu(self) -> None:
        keys = ingest.dedupe_keys({"phone": "+90 555 111 22 33"}, "Merkez")
        self.assertIn("tel:5551112233", keys)
        variant = ingest.dedupe_keys({"phone": "0555 111 22 33"}, "Merkez")
        self.assertEqual(keys, variant)

    def test_cozunurluk_ve_mukerrer_anahtari(self) -> None:
        keys = ingest.dedupe_keys(
            {"name": "ABC Bankası A.Ş.", "phone": "0212 000 00 00", "placeId": "ChIJ123"},
            "Çankaya",
        )
        self.assertIn("pid:ChIJ123", keys)
        self.assertIn("tel:2120000000", keys)
        self.assertTrue(any(key.startswith("nm:abc bankasi") for key in keys))

    def test_koordinat_yoksa_uretulmez(self) -> None:
        self.assertIsNone(ingest.valid_coordinates(None, None))
        self.assertIsNone(ingest.valid_coordinates("", ""))
        self.assertIsNone(ingest.valid_coordinates(125, 30))
        self.assertIsNone(ingest.valid_coordinates(0, 0))
        self.assertEqual(ingest.valid_coordinates(38.75, 30.53), (38.75, 30.53))

    def test_kapali_isletme_ve_telefonsuz_aday_reddedilir(self) -> None:
        self.assertTrue(ingest.is_closed("CLOSED_PERMANENTLY"))
        self.assertTrue(ingest.is_closed("closed_permanently"))
        self.assertFalse(ingest.is_closed("OPERATIONAL"))
        self.assertFalse(ingest.is_publishable("", "Adres"))
        self.assertFalse(ingest.is_publishable("0312", ""))
        self.assertTrue(ingest.is_publishable("0312", "Adres"))

    def test_sorgu_metni(self) -> None:
        self.assertEqual(scanner.build_query("banka", "Çankaya", "Ankara"), "banka in Çankaya, Ankara")
        self.assertEqual(scanner.build_query("banka", "", "Ankara"), "banka in Ankara")


class CoordinatorEndToEndTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.stub = base / "stub_scraper.py"
        self.stub.write_text(STUB_SCRAPER, encoding="utf-8")
        self.env = {
            "BULK_SCAN_SCRAPER_PY": sys.executable,
            "BULK_SCAN_SCRAPER_MAIN": str(self.stub),
            "BULK_SCAN_SCRAPER_ROOT": str(base),
        }
        self.previous = {key: os.environ.get(key) for key in self.env}
        os.environ.update(self.env)
        self.store = ScanStore(base / "queue.sqlite3")
        self.sb = FakeSupabase()
        self.coordinator = Coordinator(self.store, self.sb, base / "tasks")

    def tearDown(self) -> None:
        self.coordinator.shutdown()
        self.store.close()
        for key, value in self.previous.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        self.tmp.cleanup()

    def _wait_done(self, run_id: str, timeout: float = 40.0) -> None:
        deadline = time.time() + timeout
        self.coordinator.start()
        while time.time() < deadline:
            run = self.store.get_run(run_id)
            if run and run["status"] == RUN_DONE:
                return
            time.sleep(0.3)
        self.fail(f"Tarama {timeout} sn içinde tamamlanmadı")

    def test_kuyruk_tamamlanir_mukerrer_atlanir_koordinat_korunur(self) -> None:
        created = self.store.create_run(
            [
                {"city": "Ankara", "districts": ["Çankaya", "Keçiören"]},
                {"city": "Afyonkarahisar", "districts": ["Merkez"]},
            ],
            [CATEGORY_BANKA, CATEGORY_HASTANE],
            {"maxPages": 1, "concurrency": 1, "taskTimeoutSec": 60},
        )
        run_id = created["runId"]
        self._wait_done(run_id)

        counts = self.store.counts(run_id)
        self.assertEqual(counts["total"], 6)
        self.assertEqual(counts["done"], 6)
        self.assertEqual(counts["failed"], 0)
        # Her görev: 4 aday → 2 kayıt + 2 ret; sabit firma yalnız bir kez eklenir.
        self.assertEqual(counts["found"], 24)
        self.assertEqual(counts["added"], 7)
        self.assertEqual(counts["duplicates"], 5)
        self.assertEqual(counts["rejected"], 12)

        added = self.store.list_companies(run_id, status="added", limit=50)
        self.assertEqual(len(added), 7)
        self.assertEqual({row["company_id"] for row in added}, {f"co-{i}" for i in range(1, 8)})
        with_coords = [row for row in added if row["latitude"] is not None]
        without_coords = [row for row in added if row["latitude"] is None]
        self.assertEqual(len(with_coords), 1)
        self.assertEqual(with_coords[0]["latitude"], 38.75)
        self.assertEqual(with_coords[0]["longitude"], 30.53)
        self.assertEqual(len(without_coords), 6)
        # Hiçbir kayıt yayınlanmaz: yayın kararı admin oturumunun.
        self.assertTrue(all(row["published"] == 0 for row in added))
        # Koordinatsız kayıt gönderiminde lat/lng anahtarı hiç yoktur.
        self.assertEqual(self.sb.rows[1]["latitude"], None)
        self.assertEqual(self.sb.rows[1]["longitude"], None)

    def test_servis_yeniden_baslayinca_kuyruk_korunur_ve_tamamlanmis_is_tekrarlanmaz(self) -> None:
        created = self.store.create_run(
            [{"city": "Ankara", "districts": ["Çankaya"]}, {"city": "Ankara", "districts": ["Keçiören"]}],
            [CATEGORY_BANKA],
            {"maxPages": 1, "concurrency": 1, "taskTimeoutSec": 60},
        )
        self._wait_done(created["runId"])
        self.coordinator.shutdown()

        db_path = Path(self.tmp.name) / "queue.sqlite3"
        self.store.close()
        reopened = ScanStore(db_path)
        try:
            self.assertEqual(reopened.get_run(created["runId"])["status"], RUN_DONE)
            self.assertEqual({t["status"] for t in reopened.run_tasks(created["runId"])}, {TASK_DONE})
            # Aynı koşu yeniden başlatılırsa tamamlanmış görevler tekrar çalışmaz.
            self.assertEqual(reopened.status_counts(created["runId"])["pending"], 0)
        finally:
            reopened.close()
            self.store = ScanStore(db_path)


if __name__ == "__main__":
    unittest.main()
