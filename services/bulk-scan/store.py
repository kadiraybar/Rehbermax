"""TOPLU TARAMA KUYRUĞU — kalıcı SQLite görev deposu.

Neden SQLite: kuyruk tarayıcı sekmesinden ve HTTP isteğinden bağımsız
yaşamak zorunda. Servis yeniden başladığında görevler kaybolmaz; yarım
kalan görev açılışta `pending` durumuna geri alınır. Firma verisi burada
TUTULMAZ — Supabase `companies` tablosuna yazılır; bu dosya yalnız kuyruk
durumu, sayaçlar ve mükerrer önbelleğidir.

Durumlar:
  görev: pending → running → done | failed | skipped
  koşu : running | paused | stopped | done
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any

TASK_PENDING = "pending"
TASK_RUNNING = "running"
TASK_DONE = "done"
TASK_FAILED = "failed"
TASK_SKIPPED = "skipped"

RUN_RUNNING = "running"
RUN_PAUSED = "paused"
RUN_STOPPED = "stopped"
RUN_DONE = "done"

UNIQUE_SETTLEMENT = "UNIQUE"

_SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  created REAL NOT NULL,
  updated REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  settings TEXT NOT NULL DEFAULT '{}',
  note TEXT NOT NULL DEFAULT '',
  last_event TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  city TEXT NOT NULL,
  district TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  category_id TEXT NOT NULL DEFAULT '',
  search_term TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  not_before REAL NOT NULL DEFAULT 0,
  found INTEGER NOT NULL DEFAULT 0,
  added INTEGER NOT NULL DEFAULT 0,
  duplicates INTEGER NOT NULL DEFAULT 0,
  rejected INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  started REAL,
  finished REAL,
  updated REAL NOT NULL,
  UNIQUE (run_id, city, district, category_id)
);
CREATE INDEX IF NOT EXISTS tasks_run_status ON tasks(run_id, status);
CREATE INDEX IF NOT EXISTS tasks_status ON tasks(status);
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  task_id INTEGER NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  latitude REAL,
  longitude REAL,
  company_id TEXT,
  status TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0,
  created REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS companies_run ON companies(run_id, status);
CREATE TABLE IF NOT EXISTS seen (
  key TEXT PRIMARY KEY,
  run_id TEXT NOT NULL DEFAULT '',
  created REAL NOT NULL
);
"""


def _now() -> float:
    return time.time()


def _row_to_task(row: sqlite3.Row) -> dict[str, Any]:
    return {key: row[key] for key in row.keys()}


class ScanStore:
    """Thread-safe kuyruk deposu (tek bağlantı + RLock, WAL)."""

    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.con = sqlite3.connect(str(self.path), check_same_thread=False, timeout=30)
        self.con.row_factory = sqlite3.Row
        self.con.execute("PRAGMA journal_mode=WAL")
        self.con.execute("PRAGMA synchronous=NORMAL")
        self.con.executescript(_SCHEMA)
        self.con.commit()
        self.recover()

    # ------------------------------------------------------------ kurtarma
    def recover(self) -> int:
        """Açılışta yarım kalan görevleri kuyruğa geri koyar.

        `attempts` bir azaltılır: süreç ölümü görev denemesi sayılmaz,
        aksi halde art arda çöküşler görevi haksız yere `failed` yapardı.
        """
        with self.lock:
            cur = self.con.execute(
                "UPDATE tasks SET status='pending', "
                "attempts = CASE WHEN attempts > 0 THEN attempts - 1 ELSE 0 END, "
                "note='Servis yeniden başlatıldı; görev kaldığı yerden sürdürülecek.', "
                "updated=? WHERE status='running'",
                (_now(),),
            )
            self.con.commit()
            return cur.rowcount

    # ---------------------------------------------------------------- koşu
    def create_run(
        self,
        selection: list[dict[str, Any]],
        categories: list[dict[str, Any]],
        settings: dict[str, Any],
        note: str = "",
        skip_completed: bool = True,
    ) -> dict[str, Any]:
        """Şehir × ilçe × kategori görevlerini üretir (tek transaction)."""
        run_id = uuid.uuid4().hex[:12]
        now = _now()
        done_keys: set[tuple[str, str, str]] = set()
        if skip_completed:
            rows = self.con.execute(
                "SELECT DISTINCT city, district, category_id FROM tasks WHERE status = 'done'"
            ).fetchall()
            done_keys = {(r["city"], r["district"], r["category_id"]) for r in rows}

        tasks: list[tuple[Any, ...]] = []
        skipped = 0
        seen_combo: set[tuple[str, str, str]] = set()
        for entry in selection:
            city = str(entry.get("city", "")).strip()
            if not city:
                continue
            districts = [str(d).strip() for d in entry.get("districts", []) if str(d).strip()]
            if not districts:
                districts = [""]
            for district in districts:
                for cat in categories:
                    category_id = str(cat.get("id", "")).strip()
                    combo = (city, district, category_id)
                    if combo in seen_combo:
                        continue
                    seen_combo.add(combo)
                    status = TASK_PENDING
                    task_note = ""
                    if skip_completed and combo in done_keys:
                        status = TASK_SKIPPED
                        task_note = "Daha önce tamamlandı; atlandı."
                        skipped += 1
                    tasks.append(
                        (
                            run_id,
                            city,
                            district,
                            str(cat.get("name", "")).strip(),
                            category_id,
                            str(cat.get("searchTerm", "")).strip(),
                            status,
                            task_note,
                            now,
                        )
                    )

        with self.lock:
            self.con.execute(
                "INSERT INTO runs(id, created, updated, status, settings, note, last_event, last_error) "
                "VALUES(?, ?, ?, ?, ?, ?, '', '')",
                (run_id, now, now, RUN_RUNNING, json.dumps(settings, ensure_ascii=False), note),
            )
            self.con.executemany(
                "INSERT OR IGNORE INTO tasks(run_id, city, district, category, category_id, "
                "search_term, status, note, updated) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)",
                tasks,
            )
            self.con.commit()
            total = self.con.execute(
                "SELECT COUNT(*) AS n FROM tasks WHERE run_id=?", (run_id,)
            ).fetchone()["n"]
        return {"runId": run_id, "total": total, "skipped": skipped}

    def run_status(self, run_id: str) -> str | None:
        with self.lock:
            row = self.con.execute("SELECT status FROM runs WHERE id=?", (run_id,)).fetchone()
        return row["status"] if row else None

    def runs_by_status(self, status: str) -> list[dict[str, Any]]:
        with self.lock:
            rows = self.con.execute(
                "SELECT * FROM runs WHERE status=? ORDER BY created", (status,)
            ).fetchall()
        return [self._run_dict(r) for r in rows]

    def _run_dict(self, row: sqlite3.Row) -> dict[str, Any]:
        settings: dict[str, Any] = {}
        try:
            parsed = json.loads(row["settings"] or "{}")
            if isinstance(parsed, dict):
                settings = parsed
        except ValueError:
            settings = {}
        return {
            "runId": row["id"],
            "created": row["created"],
            "updated": row["updated"],
            "status": row["status"],
            "settings": settings,
            "note": row["note"],
            "lastEvent": row["last_event"],
            "lastError": row["last_error"],
        }

    def list_runs(self, limit: int = 50) -> list[dict[str, Any]]:
        with self.lock:
            rows = self.con.execute(
                "SELECT * FROM runs ORDER BY created DESC LIMIT ?", (limit,)
            ).fetchall()
        return [self._run_dict(row) for row in rows]

    def get_run(self, run_id: str) -> dict[str, Any] | None:
        with self.lock:
            row = self.con.execute("SELECT * FROM runs WHERE id=?", (run_id,)).fetchone()
        if not row:
            return None
        run = self._run_dict(row)
        run["counts"] = self.counts(run_id)
        return run

    def set_run_status(self, run_id: str, status: str) -> None:
        now = _now()
        with self.lock:
            if status == RUN_STOPPED:
                # Durdurma: bekleyen iş yeni görev üretmez ama kaybolmaz.
                self.con.execute(
                    "UPDATE tasks SET status='skipped', note='Tarama durduruldu.', updated=? "
                    "WHERE run_id=? AND status='pending'",
                    (now, run_id),
                )
            self.con.execute(
                "UPDATE runs SET status=?, updated=?, last_event=? WHERE id=?",
                (status, now, _status_event(status), run_id),
            )
            self.con.commit()

    def touch_run(self, run_id: str, event: str | None = None, error: str | None = None) -> None:
        now = _now()
        with self.lock:
            if event:
                self.con.execute(
                    "UPDATE runs SET updated=?, last_event=? WHERE id=?", (now, event, run_id)
                )
            if error:
                self.con.execute(
                    "UPDATE runs SET updated=?, last_error=? WHERE id=?", (now, error, run_id)
                )
            if not event and not error:
                self.con.execute("UPDATE runs SET updated=? WHERE id=?", (now, run_id))
            self.con.commit()

    def retry_failed(self, run_id: str) -> int:
        with self.lock:
            cur = self.con.execute(
                "UPDATE tasks SET status='pending', error='', note='Yeniden deneme istendi.', "
                "not_before=0, updated=? WHERE run_id=? AND status='failed'",
                (_now(), run_id),
            )
            self.con.commit()
            return cur.rowcount

    # --------------------------------------------------------------- görev
    def get_task(self, task_id: int) -> dict[str, Any] | None:
        with self.lock:
            row = self.con.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
        return _row_to_task(row) if row else None

    def claim_task(self) -> dict[str, Any] | None:
        """Sıradaki çalıştırılabilir görevi atomik olarak sahiplenir.

        Yalnız `status='running'` koşuların görevleri alınır: duraklatılmış
        veya durdurulmuş koşu yeni görev başlatmaz. Aynı görev eşzamanlı
        iki kez sahiplenilemez (koşullu UPDATE).
        """
        now = _now()
        with self.lock:
            row = self.con.execute(
                "SELECT t.id, t.run_id FROM tasks t JOIN runs r ON r.id = t.run_id "
                "WHERE r.status = 'running' AND t.status = 'pending' AND t.not_before <= ? "
                "ORDER BY t.id LIMIT 1",
                (now,),
            ).fetchone()
            if not row:
                return None
            cur = self.con.execute(
                "UPDATE tasks SET status='running', started=?, updated=?, attempts=attempts+1 "
                "WHERE id=? AND status='pending'",
                (now, now, row["id"]),
            )
            self.con.commit()
            if cur.rowcount != 1:
                return None
            task = self.get_task(row["id"])
        if not task:
            return None
        run = self.get_run(task["run_id"])
        task["settings"] = (run or {}).get("settings", {})
        return task

    def release_task(self, task_id: int, note: str = "") -> None:
        with self.lock:
            self.con.execute(
                "UPDATE tasks SET status='pending', started=NULL, "
                "attempts = CASE WHEN attempts > 0 THEN attempts - 1 ELSE 0 END, "
                "note=?, updated=? WHERE id=?",
                (note, _now(), task_id),
            )
            self.con.commit()

    def skip_task(self, task_id: int, note: str = "") -> None:
        with self.lock:
            self.con.execute(
                "UPDATE tasks SET status='skipped', note=?, finished=?, updated=? WHERE id=?",
                (note, _now(), _now(), task_id),
            )
            self.con.commit()

    def finish_task(
        self,
        task_id: int,
        found: int,
        added: int,
        duplicates: int,
        rejected: int,
    ) -> None:
        now = _now()
        with self.lock:
            self.con.execute(
                "UPDATE tasks SET status='done', found=?, added=?, duplicates=?, rejected=?, "
                "error='', note='', finished=?, updated=? WHERE id=?",
                (found, added, duplicates, rejected, now, now, task_id),
            )
            self.con.commit()

    def fail_task(self, task_id: int, error: str, max_attempts: int, retry_delay: float) -> str:
        """Görevi yeniden denenebilir biçimde kuyruğa alır veya `failed` yapar."""
        now = _now()
        with self.lock:
            row = self.con.execute(
                "SELECT attempts, run_id FROM tasks WHERE id=?", (task_id,)
            ).fetchone()
            if not row:
                return TASK_FAILED
            attempts = int(row["attempts"] or 0)
            if attempts < max_attempts:
                self.con.execute(
                    "UPDATE tasks SET status='pending', error=?, started=NULL, "
                    "not_before=?, updated=? WHERE id=?",
                    (error[:800], now + retry_delay * max(1, attempts), now, task_id),
                )
                state = TASK_PENDING
            else:
                self.con.execute(
                    "UPDATE tasks SET status='failed', error=?, finished=?, updated=? WHERE id=?",
                    (error[:800], now, now, task_id),
                )
                state = TASK_FAILED
            self.con.execute(
                "UPDATE runs SET updated=?, last_error=? WHERE id=?", (now, error[:800], row["run_id"])
            )
            self.con.commit()
        return state

    # ------------------------------------------------------------ sayaçlar
    def status_counts(self, run_id: str) -> dict[str, int]:
        base = {"pending": 0, "running": 0, "done": 0, "failed": 0, "skipped": 0}
        with self.lock:
            rows = self.con.execute(
                "SELECT status, COUNT(*) AS n FROM tasks WHERE run_id=? GROUP BY status", (run_id,)
            ).fetchall()
        for row in rows:
            if row["status"] in base:
                base[row["status"]] = row["n"]
        return base

    def counts(self, run_id: str) -> dict[str, int]:
        counts = self.status_counts(run_id)
        counts["total"] = sum(counts.values())
        with self.lock:
            agg = self.con.execute(
                "SELECT COALESCE(SUM(found),0) AS f, COALESCE(SUM(added),0) AS a, "
                "COALESCE(SUM(duplicates),0) AS d, COALESCE(SUM(rejected),0) AS r "
                "FROM tasks WHERE run_id=?",
                (run_id,),
            ).fetchone()
            published = self.con.execute(
                "SELECT COUNT(*) AS n FROM companies WHERE run_id=? AND published=1", (run_id,)
            ).fetchone()["n"]
            errors = self.con.execute(
                "SELECT COUNT(*) AS n FROM companies WHERE run_id=? AND status='error'", (run_id,)
            ).fetchone()["n"]
        counts["found"] = int(agg["f"] or 0)
        counts["added"] = int(agg["a"] or 0)
        counts["duplicates"] = int(agg["d"] or 0)
        counts["rejected"] = int(agg["r"] or 0)
        counts["published"] = int(published or 0)
        counts["errors"] = int(errors or 0)
        return counts

    def per_city(self, run_id: str) -> list[dict[str, Any]]:
        with self.lock:
            rows = self.con.execute(
                "SELECT city, COUNT(*) AS total, "
                "SUM(status='pending') AS pending, SUM(status='running') AS running, "
                "SUM(status='done') AS done, SUM(status='failed') AS failed, "
                "SUM(status='skipped') AS skipped, "
                "COALESCE(SUM(found),0) AS found, COALESCE(SUM(added),0) AS added "
                "FROM tasks WHERE run_id=? GROUP BY city ORDER BY city",
                (run_id,),
            ).fetchall()
        return [{key: row[key] for key in row.keys()} for row in rows]

    def per_category(self, run_id: str) -> list[dict[str, Any]]:
        with self.lock:
            rows = self.con.execute(
                "SELECT category, COUNT(*) AS total, "
                "SUM(status='pending') AS pending, SUM(status='running') AS running, "
                "SUM(status='done') AS done, SUM(status='failed') AS failed, "
                "SUM(status='skipped') AS skipped, "
                "COALESCE(SUM(found),0) AS found, COALESCE(SUM(added),0) AS added "
                "FROM tasks WHERE run_id=? GROUP BY category ORDER BY category",
                (run_id,),
            ).fetchall()
        return [{key: row[key] for key in row.keys()} for row in rows]

    def current_tasks(self, run_id: str) -> list[dict[str, Any]]:
        with self.lock:
            rows = self.con.execute(
                "SELECT id, city, district, category, started FROM tasks "
                "WHERE run_id=? AND status='running' ORDER BY id",
                (run_id,),
            ).fetchall()
        return [{key: row[key] for key in row.keys()} for row in rows]

    def run_tasks(self, run_id: str, status: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
        query = "SELECT * FROM tasks WHERE run_id=?"
        params: list[Any] = [run_id]
        if status:
            query += " AND status=?"
            params.append(status)
        query += " ORDER BY id LIMIT ?"
        params.append(limit)
        with self.lock:
            rows = self.con.execute(query, params).fetchall()
        return [_row_to_task(row) for row in rows]

    def detail(self, run_id: str) -> dict[str, Any] | None:
        run = self.get_run(run_id)
        if not run:
            return None
        run["current"] = self.current_tasks(run_id)
        run["perCity"] = self.per_city(run_id)
        run["perCategory"] = self.per_category(run_id)
        return run

    # ------------------------------------------------------------ firmalar
    def record_company(
        self,
        run_id: str,
        task_id: int,
        status: str,
        *,
        city: str = "",
        district: str = "",
        category: str = "",
        name: str = "",
        phone: str = "",
        address: str = "",
        latitude: float | None = None,
        longitude: float | None = None,
        company_id: str | None = None,
        reason: str = "",
    ) -> None:
        with self.lock:
            self.con.execute(
                "INSERT INTO companies(run_id, task_id, city, district, category, name, phone, "
                "address, latitude, longitude, company_id, status, reason, created) "
                "VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    run_id, task_id, city, district, category, name, phone, address,
                    latitude, longitude, company_id, status, reason[:500], _now(),
                ),
            )
            self.con.commit()

    def list_companies(
        self,
        run_id: str,
        status: str | None = None,
        publishable_only: bool = False,
        limit: int = 200,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        query = "SELECT * FROM companies WHERE run_id=?"
        params: list[Any] = [run_id]
        if status:
            query += " AND status=?"
            params.append(status)
        if publishable_only:
            query += " AND published=0 AND phone != '' AND address != ''"
        query += " ORDER BY id DESC LIMIT ? OFFSET ?"
        params.extend([limit, offset])
        with self.lock:
            rows = self.con.execute(query, params).fetchall()
        return [{key: row[key] for key in row.keys()} for row in rows]

    def mark_published(self, run_id: str, company_ids: list[str]) -> int:
        if not company_ids:
            return 0
        marks = ",".join("?" * len(company_ids))
        with self.lock:
            cur = self.con.execute(
                f"UPDATE companies SET published=1 WHERE run_id=? AND company_id IN ({marks})",
                [run_id, *company_ids],
            )
            self.con.commit()
            return cur.rowcount

    def problems(self, run_id: str, limit: int = 50) -> list[dict[str, Any]]:
        """Başarısız görevler + kayıt sırasında oluşan hatalar (tek liste)."""
        with self.lock:
            failed = self.con.execute(
                "SELECT id, city, district, category, error, updated FROM tasks "
                "WHERE run_id=? AND status='failed' ORDER BY updated DESC LIMIT ?",
                (run_id, limit),
            ).fetchall()
            company_errors = self.con.execute(
                "SELECT name, city, district, category, reason, created FROM companies "
                "WHERE run_id=? AND status='error' ORDER BY id DESC LIMIT ?",
                (run_id, limit),
            ).fetchall()
        items: list[dict[str, Any]] = []
        for row in failed:
            items.append(
                {
                    "kind": "task",
                    "label": f"{row['city']} / {row['district'] or 'Tümü'} / {row['category']}",
                    "message": row["error"] or "Bilinmeyen hata",
                    "at": row["updated"],
                }
            )
        for row in company_errors:
            items.append(
                {
                    "kind": "company",
                    "label": f"{row['name']} — {row['city']} / {row['district']}",
                    "message": row["reason"] or "Kayıt hatası",
                    "at": row["created"],
                }
            )
        items.sort(key=lambda item: item.get("at") or 0, reverse=True)
        return items[:limit]

    # ----------------------------------------------------------- mükerrer
    def seen_has(self, keys: list[str]) -> bool:
        if not keys:
            return False
        marks = ",".join("?" * len(keys))
        with self.lock:
            row = self.con.execute(
                f"SELECT 1 FROM seen WHERE key IN ({marks}) LIMIT 1", keys
            ).fetchone()
        return row is not None

    def add_seen(self, keys: list[str], run_id: str) -> None:
        if not keys:
            return
        now = _now()
        with self.lock:
            self.con.executemany(
                "INSERT OR IGNORE INTO seen(key, run_id, created) VALUES(?, ?, ?)",
                [(key, run_id, now) for key in keys],
            )
            self.con.commit()

    def close(self) -> None:
        with self.lock:
            self.con.close()


def _status_event(status: str) -> str:
    return {
        RUN_RUNNING: "Tarama sürüyor.",
        RUN_PAUSED: "Tarama duraklatıldı.",
        RUN_STOPPED: "Tarama durduruldu.",
        RUN_DONE: "Tarama tamamlandı.",
    }.get(status, "")
