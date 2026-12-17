import { useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  Eye,
  MousePointerClick,
} from "lucide-react";
import { PanelHead } from "./AdminLayout";
import { EmptyState, StatCard } from "../components/ui";
import { formatDateTime } from "../lib/format";
import { getSettings, listCompanies, listEngagementCounters } from "../lib/repo";
import { ENGAGEMENT_KINDS, resolveEngagementRule } from "../lib/engagement";
import type { EngagementKind, EngagementRule } from "../lib/types";

/*
 * ZİYARET VE ETKİLEŞİMLER
 *
 * Veri doğrudan 0018 sayaç tablolarından gelir (`engagementCounters`): her
 * firma + tür için birikimli tek satır. Sayaçlar toplam değer tuttuğu için
 * tarih aralığı filtresi bu altyapıda karşılığı yoktur; yalnız son güncelleme
 * zamanı gösterilir. Hesaplama/bildirim mantığı burada tekrarlanmaz.
 *
 * 0033 DÖNEM AYRIMI: sayaç iki dönemi birden taşır —
 *   yeni = `filtered_count` (0033 sonrası), eski = `count − filtered_count`.
 * Dönem anahtarı yalnız bu iki değeri seçer; İKİ DÖNEM ASLA TOPLANMAZ.
 * 0033 henüz koşulmadıysa (kolon yok) anahtar gizlenir, tek dönem gösterilir.
 */

type SortKey = "name" | EngagementKind | "total";
type SortDir = "asc" | "desc";
type Era = "yeni" | "eski";

const COLUMNS: Array<{ kind: EngagementKind; short: string; full: string }> = [
  { kind: "profil", short: "Profil", full: "Profil görüntülenmesi" },
  { kind: "telefon", short: "Telefon", full: "Telefon tıklaması" },
  { kind: "whatsapp", short: "WhatsApp", full: "WhatsApp tıklaması" },
  { kind: "yol", short: "Yol tarifi", full: "Yol tarifi tıklaması" },
  { kind: "instagram", short: "Instagram", full: "Instagram tıklaması" },
  { kind: "web", short: "Web sitesi", full: "Web sitesi tıklaması" },
];

interface EngagementRow {
  id: string;
  name: string;
  published: boolean;
  counts: Record<EngagementKind, number>;
  total: number;
}

function emptyCounts(): Record<EngagementKind, number> {
  const counts = {} as Record<EngagementKind, number>;
  for (const kind of ENGAGEMENT_KINDS) counts[kind] = 0;
  return counts;
}

const numberFormat = new Intl.NumberFormat("tr-TR");

/**
 * Seçili dönem sayacı için bir sonraki bildirim eşiği (yoksa null).
 * Eşikler dönem sayacından değerlendirilir (0033); ayarlar değişmez.
 */
function nextThreshold(count: number, rule: EngagementRule): number | null {
  if (!rule.enabled || !Number.isFinite(count) || count < 0) return null;
  const candidates: number[] = [];
  if (rule.tier1Enabled && rule.tier1Interval >= 1) {
    candidates.push(rule.tier1Interval * (Math.floor(count / rule.tier1Interval) + 1));
  }
  if (rule.tier2Enabled && rule.tier2Start >= 1) {
    let step = rule.tier2Start;
    while (step <= count) step *= 2;
    candidates.push(step);
  }
  return candidates.length ? Math.min(...candidates) : null;
}

function compareRows(a: EngagementRow, b: EngagementRow, key: SortKey): number {
  if (key === "name") return a.name.localeCompare(b.name, "tr");
  if (key === "total") return a.total - b.total;
  return a.counts[key] - b.counts[key];
}

function SortButton({
  label,
  sortKey,
  active,
  dir,
  onSort,
  align,
}: {
  label: string;
  sortKey: SortKey;
  active: boolean;
  dir: SortDir;
  onSort: (key: SortKey) => void;
  align?: "end";
}) {
  return (
    <button
      type="button"
      className={`adm-sort ${active ? "is-active" : ""}`}
      style={align === "end" ? { justifyContent: "flex-end" } : undefined}
      onClick={() => onSort(sortKey)}
      aria-label={`${label} sütununa göre sırala`}
    >
      <span>{label}</span>
      {active ? (
        dir === "desc" ? (
          <ArrowDown size={12} strokeWidth={2.4} aria-hidden="true" />
        ) : (
          <ArrowUp size={12} strokeWidth={2.4} aria-hidden="true" />
        )
      ) : (
        <ChevronsUpDown size={12} strokeWidth={2} aria-hidden="true" className="adm-sort__idle" />
      )}
    </button>
  );
}

export default function AdminEngagement() {
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("total");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [era, setEra] = useState<Era>("yeni");

  const companies = listCompanies({ includeUnpublished: true });
  const counters = listEngagementCounters();

  /* 0033: dönem ayrımı — iki dönem asla toplanmaz (bkz. dosya başlığı). */
  const hasFiltered = counters.some((counter) => counter.filteredCount !== undefined);
  const shown = (counter: (typeof counters)[number]): number => {
    if (!hasFiltered) return counter.count;
    const filtered = counter.filteredCount ?? 0;
    return era === "yeni" ? filtered : Math.max(0, counter.count - filtered);
  };
  const other = (counter: (typeof counters)[number]): number => {
    if (!hasFiltered) return counter.count;
    const filtered = counter.filteredCount ?? 0;
    return era === "yeni" ? Math.max(0, counter.count - filtered) : filtered;
  };

  const countsByCompany = new Map<string, Record<EngagementKind, number>>();
  /** Satır eleme: dönemden bağımsız (eski dönemde kalan firma da görünür). */
  const allTimeByCompany = new Map<string, number>();
  for (const counter of counters) {
    let counts = countsByCompany.get(counter.companyId);
    if (!counts) {
      counts = emptyCounts();
      countsByCompany.set(counter.companyId, counts);
    }
    counts[counter.kind] = shown(counter);
    allTimeByCompany.set(
      counter.companyId,
      (allTimeByCompany.get(counter.companyId) ?? 0) + counter.count,
    );
  }

  const rows: EngagementRow[] = [];
  for (const company of companies) {
    const counts = countsByCompany.get(company.id);
    if (!counts) continue;
    const total = ENGAGEMENT_KINDS.reduce((sum, kind) => sum + counts[kind], 0);
    // Sayaç satırı olup (eski dönem dahil) tümü 0 olan firma gösterilmez.
    if ((allTimeByCompany.get(company.id) ?? 0) === 0) continue;
    rows.push({ id: company.id, name: company.name, published: company.published, counts, total });
  }

  const profileTotal = counters
    .filter((counter) => counter.kind === "profil")
    .reduce((sum, counter) => sum + shown(counter), 0);
  const interactionTotal = counters.reduce((sum, counter) => sum + shown(counter), 0);
  const otherProfileTotal = counters
    .filter((counter) => counter.kind === "profil")
    .reduce((sum, counter) => sum + other(counter), 0);
  const otherInteractionTotal = counters.reduce((sum, counter) => sum + other(counter), 0);
  const lastUpdated = counters.reduce<string | null>(
    (latest, counter) => (!latest || counter.updatedAt > latest ? counter.updatedAt : latest),
    null,
  );

  /* Sonraki eşik: seçili dönemin profil sayacından hesaplanır. */
  const profilRule = resolveEngagementRule(getSettings(), "profil");
  const upcoming = nextThreshold(profileTotal, profilRule);
  const eraLabel = era === "yeni" ? "yeni dönem" : "eski dönem";

  const needle = query.trim().toLocaleLowerCase("tr");
  const filtered = needle
    ? rows.filter((row) => row.name.toLocaleLowerCase("tr").includes(needle))
    : rows;

  const direction = sortDir === "desc" ? -1 : 1;
  const visible = [...filtered].sort((a, b) => {
    const order = compareRows(a, b, sortKey) * direction;
    return order !== 0 ? order : a.name.localeCompare(b.name, "tr");
  });

  const onSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((current) => (current === "desc" ? "asc" : "desc"));
      return;
    }
    setSortKey(key);
    // Metin alfabetik başlar; sayısal sütunlar en yüksekten aşağı sıralanır.
    setSortDir(key === "name" ? "asc" : "desc");
  };

  const ariaSort = (key: SortKey): "ascending" | "descending" | "none" =>
    sortKey === key ? (sortDir === "asc" ? "ascending" : "descending") : "none";

  return (
    <div className="panel-content">
      <PanelHead
        title="Ziyaret ve Etkileşimler"
        desc="Firma profillerindeki gerçek görüntülenme ve tıklamalar; firma ve tür bazında."
      />

      <div className="stats-grid">
        <StatCard
          icon={<Eye size={20} strokeWidth={1.9} />}
          label="Toplam profil ziyareti"
          value={numberFormat.format(profileTotal)}
          hint={`${rows.length} firmada sayım var · ${eraLabel}${
            hasFiltered ? ` (diğer dönem: ${numberFormat.format(otherProfileTotal)})` : ""
          }`}
        />
        <StatCard
          icon={<MousePointerClick size={20} strokeWidth={1.9} />}
          label="Toplam etkileşim"
          value={numberFormat.format(interactionTotal)}
          tone="primary"
          hint={`Profil görüntülenmesi ve tüm tıklamalar${
            hasFiltered ? ` · diğer dönem: ${numberFormat.format(otherInteractionTotal)}` : ""
          }`}
        />
        <StatCard
          icon={<Activity size={20} strokeWidth={1.9} />}
          label="Son güncelleme"
          value={lastUpdated ? formatDateTime(lastUpdated) : "—"}
          hint={
            upcoming
              ? `Sonraki bildirim eşiği: ${numberFormat.format(upcoming)} · kalan ${numberFormat.format(
                  upcoming - profileTotal,
                )} (${eraLabel})`
              : "Sayaçlar birikimli toplam tutar"
          }
        />
      </div>

      <div className="adm-filterbar">
        <div className="adm-filtergrid">
          {hasFiltered ? (
            <label className="adm-filter">
              <span>Dönem</span>
              <div className="adm-seg" role="group" aria-label="Dönem">
                {(["yeni", "eski"] as Era[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={era === key ? "is-active" : ""}
                    aria-pressed={era === key}
                    onClick={() => setEra(key)}
                  >
                    {key === "yeni" ? "Yeni (0033 sonrası)" : "Eski (0033 öncesi)"}
                  </button>
                ))}
              </div>
            </label>
          ) : null}
          <label className="adm-filter" style={{ gridColumn: "1 / -1" }}>
            <span>Firma adına göre ara</span>
            <input
              type="search"
              value={query}
              placeholder="Firma adı yazın"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
        <div className="adm-filterbar__foot">
          <span>
            {visible.length} firma
            {needle ? ` · “${query.trim()}” araması` : ""} · Sıralamak için sütun başlığına dokunun
          </span>
        </div>
      </div>

      <div className="card card__pad">
        {rows.length === 0 ? (
          <EmptyState
            icon={<Activity size={30} strokeWidth={1.5} aria-hidden="true" />}
            title="Henüz sayılmış ziyaret veya etkileşim yok"
            description="Firma profilleri görüntülendikçe ve iletişim bağlantılarına tıklandıkça sayaçlar burada firma bazında görünür. Yalnız yayındaki firmalarda sayım işler."
          />
        ) : visible.length === 0 ? (
          <EmptyState
            title="Aramanızla eşleşen firma yok"
            description="Farklı bir firma adı deneyin veya aramayı temizleyin."
            action={
              <button type="button" className="btn btn--sm" onClick={() => setQuery("")}>
                Aramayı temizle
              </button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 880 }}>
              <caption className="sr-only">
                Firma bazında profil görüntülenmesi, iletişim tıklamaları ve toplam etkileşim
              </caption>
              <thead>
                <tr>
                  <th scope="col" aria-sort={ariaSort("name")}>
                    <SortButton
                      label="Firma"
                      sortKey="name"
                      active={sortKey === "name"}
                      dir={sortDir}
                      onSort={onSort}
                    />
                  </th>
                  {COLUMNS.map((column) => (
                    <th key={column.kind} scope="col" aria-sort={ariaSort(column.kind)}>
                      <SortButton
                        label={column.short}
                        sortKey={column.kind}
                        active={sortKey === column.kind}
                        dir={sortDir}
                        onSort={onSort}
                      />
                    </th>
                  ))}
                  <th scope="col" aria-sort={ariaSort("total")}>
                    <SortButton
                      label="Toplam etkileşim"
                      sortKey="total"
                      active={sortKey === "total"}
                      dir={sortDir}
                      onSort={onSort}
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Firma">
                      <strong>{row.name}</strong>
                      {!row.published && (
                        <span className="text-muted small"> · yayında değil</span>
                      )}
                    </td>
                    {COLUMNS.map((column) => (
                      <td key={column.kind} data-label={column.short}>
                        {numberFormat.format(row.counts[column.kind])}
                      </td>
                    ))}
                    <td data-label="Toplam etkileşim">
                      <strong>{numberFormat.format(row.total)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-muted small mt-14">
        Sayaçlar birikimli toplamlardır; her firma ve etkileşim türü bağımsız sayılır. Tarih aralığı
        filtresi için olay bazlı kayıt tutulmadığından yalnız son güncelleme zamanı gösterilir.
        Bildirim eşikleri <strong>Ayarlar → Firma etkileşim sayaçları</strong> bölümünden yönetilir.
        {hasFiltered ? (
          <>
            {" "}
            <strong>Yeni dönem</strong> yalnız 0033 sonrasını, <strong>Eski dönem</strong> yalnız
            öncesini gösterir; iki dönem toplanmaz, yeni eşikler yalnız yeni dönemden sayılır.
          </>
        ) : null}
      </p>
    </div>
  );
}
