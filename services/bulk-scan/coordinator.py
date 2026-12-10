"""GÖREV YÜRÜTÜCÜ — kontrollü paralellik, duraklatma/durdurma, otomatik devam.

Tek bir zamanlayıcı iş parçacığı kuyruktan görev sahiplenir ve en fazla
`MAX_CONCURRENCY` (2) görevi eşzamanlı çalıştırır. Bu sınır servis
kapasitesini korur: 973 ilçe × N kategori tek seferde ağa çıkmaz.

Dayanıklılık:
  * Görev durumu SQLite'ta; süreç ölürse açılışta `pending`e döner.
  * Koşu `running` kaldığı sürece zamanlayıcı yeni görev almaya devam eder;
    hiçbir kullanıcı etkileşimi gerekmez.
  * Başarısız görev otomatik olarak (en fazla `MAX_ATTEMPTS`) yeniden
    denenir; kalıcı hatada `failed` olur ve diğer görevler devam eder.
  * Duraklatma: çalışan alt süreç sonlandırılır, görev `pending`e döner;
    scraper checkpoint'i sayesinde devam ederken aynı sorgu yeniden
    baştan taranmaz.
"""

from __future__ import annotations

import logging
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path
from typing import Any

import ingest
import scanner
from store import RUN_DONE, RUN_RUNNING, RUN_STOPPED, TASK_FAILED, ScanStore

log = logging.getLogger("bulk-scan")

MAX_CONCURRENCY = 2
MAX_ATTEMPTS = 2
RETRY_DELAY_SEC = 60.0
IDLE_WAIT_SEC = 1.5


class Coordinator:
    def __init__(self, store: ScanStore, supabase: Any, data_dir: Path) -> None:
        self.store = store
        self.sb = supabase
        self.data_dir = Path(data_dir)
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._pool = ThreadPoolExecutor(max_workers=MAX_CONCURRENCY, thread_name_prefix="bulk-task")
        self._futures: list[Future[Any]] = []
        self._procs: dict[int, Any] = {}
        self._lock = threading.Lock()

    # ----------------------------------------------------------- yaşam
    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, name="bulk-scheduler", daemon=True)
        self._thread.start()

    def shutdown(self) -> None:
        self._stop.set()
        with self._lock:
            procs = list(self._procs.values())
        for proc in procs:
            try:
                proc.terminate()
            except OSError:
                pass
        self._pool.shutdown(wait=False)

    @property
    def active_tasks(self) -> int:
        with self._lock:
            return len(self._procs)

    # -------------------------------------------------------- zamanlayıcı
    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                self._tick()
            except Exception:  # noqa: BLE001 — zamanlayıcı asla ölmemeli
                log.exception("Zamanlayıcı hatası")
            self._stop.wait(IDLE_WAIT_SEC)

    def _tick(self) -> None:
        self._futures = [future for future in self._futures if not future.done()]
        capacity = self._capacity()
        while len(self._futures) < capacity:
            task = self.store.claim_task()
            if not task:
                break
            self._futures.append(self._pool.submit(self._run_task, task))
        self._finalize_runs()

    def _capacity(self) -> int:
        runs = self.store.runs_by_status(RUN_RUNNING)
        if not runs:
            return 1
        wanted = 1
        for run in runs:
            try:
                wanted = max(wanted, int((run.get("settings") or {}).get("concurrency") or 1))
            except (TypeError, ValueError):
                continue
        return max(1, min(MAX_CONCURRENCY, wanted))

    def _finalize_runs(self) -> None:
        for run in self.store.runs_by_status(RUN_RUNNING):
            counts = self.store.status_counts(run["runId"])
            if counts["pending"] == 0 and counts["running"] == 0:
                self.store.set_run_status(run["runId"], RUN_DONE)
                self.store.touch_run(run["runId"], event="Tarama tamamlandı.")

    # ------------------------------------------------------------- görev
    def _register(self, task_id: int, proc: Any) -> None:
        with self._lock:
            self._procs[task_id] = proc

    def _unregister(self, task_id: int) -> None:
        with self._lock:
            self._procs.pop(task_id, None)

    def _run_task(self, task: dict[str, Any]) -> None:
        run_id = task["run_id"]
        task_id = int(task["id"])
        settings = task.get("settings") or {}
        task_dir = self.data_dir / "tasks" / run_id / str(task_id)
        label = f"{task['city']} / {task['district'] or 'Tümü'} / {task['category']}"

        def still_running() -> bool:
            return self.store.run_status(run_id) == RUN_RUNNING

        try:
            result = scanner.run_scrape(
                task,
                settings,
                task_dir,
                still_running,
                lambda proc: self._register(task_id, proc),
            )
            if result.cancelled:
                if self.store.run_status(run_id) == RUN_STOPPED:
                    self.store.skip_task(task_id, "Tarama durduruldu.")
                else:
                    self.store.release_task(task_id, "Tarama duraklatıldı; devam ettirilecek.")
                return
            if result.error:
                self._fail(task, label, result.error)
                return
            candidates = scanner.read_candidates(task_dir / "businesses.csv")
            counters = ingest.ingest_candidates(self.store, self.sb, task, candidates, settings)
            self.store.finish_task(
                task_id,
                counters["found"],
                counters["added"],
                counters["duplicates"],
                counters["rejected"],
            )
            self.store.touch_run(
                run_id,
                event=(
                    f"{label} tamamlandı — {counters['found']} bulundu, "
                    f"{counters['added']} yeni, {counters['duplicates']} mükerrer"
                ),
            )
        except Exception as exc:  # noqa: BLE001 — görev hatası kuyruğu durdurmaz
            log.exception("Görev hatası: %s", label)
            self._fail(task, label, f"{type(exc).__name__}: {exc}")
        finally:
            self._unregister(task_id)
            time.sleep(0.2)  # ardışık görevler arasında kısa nefes (rate limit)

    def _fail(self, task: dict[str, Any], label: str, error: str) -> None:
        state = self.store.fail_task(int(task["id"]), error, MAX_ATTEMPTS, RETRY_DELAY_SEC)
        if state == TASK_FAILED:
            self.store.touch_run(task["run_id"], event=f"{label} başarısız oldu.")
        else:
            self.store.touch_run(task["run_id"], event=f"{label} yeniden denenecek.")
