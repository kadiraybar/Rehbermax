/**
 * TOPLU TARAMA İSTEMCİSİ — Türkiye geneli firma tarama kuyruğu (yerel 8789).
 *
 * Mevcut Scraper panelinden (8788) bağımsız ikinci modülün istemcisi.
 * Sözleşme: tarayıcı → Vite proxy (/api/bulk-scan/*) → servis (8789).
 *
 * Tarama sunucuda (Python servisi + SQLite kuyruğu) yürür; bu istemci
 * yalnız görev oluşturur, durum okur ve duraklat/başlat/durdur komutu
 * gönderir. Sekme kapansa da tarama devam eder. Servis anahtarı burada
 * YOKTUR; Supabase yazımı yalnız servis sürecinde (sunucu tarafı) yapılır.
 */

export interface BulkCategoryInput {
  id: string;
  name: string;
  /** Google sorgusunda kullanılacak arama kelimesi (verilmezse kategori adı). */
  searchTerm?: string;
}

export interface BulkSelectionInput {
  city: string;
  districts: string[];
}

export interface BulkRunSettings {
  maxPages: number;
  concurrency: number;
  skipCompleted: boolean;
  taskTimeoutSec?: number;
}

export interface BulkRunRequest {
  selection: BulkSelectionInput[];
  categories: BulkCategoryInput[];
  settings: BulkRunSettings;
  note?: string;
}

export type BulkRunStatus = "running" | "paused" | "stopped" | "done";

export interface BulkRunCounts {
  total: number;
  pending: number;
  running: number;
  done: number;
  failed: number;
  skipped: number;
  found: number;
  added: number;
  duplicates: number;
  rejected: number;
  published: number;
  errors: number;
}

export interface BulkRunSummary {
  runId: string;
  created: number;
  updated: number;
  status: BulkRunStatus;
  settings: Partial<BulkRunSettings>;
  note: string;
  lastEvent: string;
  lastError: string;
  counts: BulkRunCounts;
}

export interface BulkProgressRow {
  city?: string;
  category?: string;
  total: number;
  pending: number;
  running: number;
  done: number;
  failed: number;
  skipped: number;
  found: number;
  added: number;
}

export interface BulkCurrentTask {
  id: number;
  city: string;
  district: string;
  category: string;
  started: number | null;
}

export interface BulkRunDetail extends BulkRunSummary {
  current: BulkCurrentTask[];
  perCity: BulkProgressRow[];
  perCategory: BulkProgressRow[];
}

export interface BulkCompanyRow {
  id: number;
  run_id: string;
  task_id: number;
  city: string;
  district: string;
  category: string;
  name: string;
  phone: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  company_id: string | null;
  status: "added" | "duplicate" | "rejected" | "pending" | "error";
  reason: string;
  published: number;
  created: number;
}

export interface BulkProblem {
  kind: "task" | "company";
  label: string;
  message: string;
  at: number;
}

export interface BulkHealth {
  ok: boolean;
  version: string;
  supabase: boolean;
  scraper: boolean;
  activeTasks: number;
  runsRunning: number;
}

/** Servis yapılandırılmamış / kapalı — kod düzeltilemez, servis ister. */
export class BulkScanConfigError extends Error {}

/** Kullanıcının kontrol edebileceği hata (400/409 vb.). */
export class BulkScanError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const BASE = "/api/bulk-scan";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new BulkScanConfigError(
      "Toplu tarama servisine ulaşılamadı (127.0.0.1:8789 kapalı). Yerel geliştirme: " +
        "'services/google-scraper/.venv/bin/python services/bulk-scan/main.py' komutunu çalıştırın.",
    );
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg =
      (body as { message?: string } | null)?.message ??
      (body as { detail?: { message?: string } } | null)?.detail?.message ??
      `Toplu tarama servisi hatası (HTTP ${res.status}).`;
    if (res.status === 503 || res.status === 502) throw new BulkScanConfigError(msg);
    throw new BulkScanError(msg, res.status);
  }
  return body as T;
}

export async function getHealth(): Promise<BulkHealth | null> {
  try {
    const res = await fetch(BASE + "/health");
    if (!res.ok) return null;
    return (await res.json()) as BulkHealth;
  } catch {
    return null;
  }
}

export async function createRun(input: BulkRunRequest): Promise<{ runId: string; total: number; skipped: number }> {
  return request<{ runId: string; total: number; skipped: number }>("/runs", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listRuns(): Promise<BulkRunSummary[]> {
  const body = await request<{ runs: BulkRunSummary[] }>("/runs");
  return body.runs ?? [];
}

export async function getRun(runId: string): Promise<BulkRunDetail> {
  return request<BulkRunDetail>(`/runs/${encodeURIComponent(runId)}`);
}

export async function pauseRun(runId: string): Promise<BulkRunDetail> {
  return request<BulkRunDetail>(`/runs/${encodeURIComponent(runId)}/pause`, { method: "POST" });
}

export async function resumeRun(runId: string): Promise<BulkRunDetail> {
  return request<BulkRunDetail>(`/runs/${encodeURIComponent(runId)}/resume`, { method: "POST" });
}

export async function stopRun(runId: string): Promise<BulkRunDetail> {
  return request<BulkRunDetail>(`/runs/${encodeURIComponent(runId)}/stop`, { method: "POST" });
}

export async function retryFailed(runId: string): Promise<{ retried: number }> {
  return request<{ retried: number }>(`/runs/${encodeURIComponent(runId)}/retry-failed`, {
    method: "POST",
  });
}

export async function listRunCompanies(
  runId: string,
  opts: { status?: string; publishable?: boolean; limit?: number; offset?: number } = {},
): Promise<BulkCompanyRow[]> {
  const params = new URLSearchParams();
  if (opts.status) params.set("status", opts.status);
  if (opts.publishable) params.set("publishable", "true");
  params.set("limit", String(opts.limit ?? 100));
  params.set("offset", String(opts.offset ?? 0));
  const body = await request<{ companies: BulkCompanyRow[] }>(
    `/runs/${encodeURIComponent(runId)}/companies?${params.toString()}`,
  );
  return body.companies ?? [];
}

export async function markPublished(runId: string, companyIds: string[]): Promise<number> {
  const body = await request<{ marked: number }>(
    `/runs/${encodeURIComponent(runId)}/companies/published`,
    { method: "POST", body: JSON.stringify({ companyIds }) },
  );
  return body.marked ?? 0;
}

export async function listProblems(runId: string, limit = 50): Promise<BulkProblem[]> {
  const body = await request<{ problems: BulkProblem[] }>(
    `/runs/${encodeURIComponent(runId)}/problems?limit=${limit}`,
  );
  return body.problems ?? [];
}
