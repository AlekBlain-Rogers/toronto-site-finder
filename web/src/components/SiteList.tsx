import { useEffect, useMemo, useRef, useState } from "react";
import { fmtArea, fmtDist, fmtPct, siteTitle } from "../lib/describe";
import { useMatches } from "../lib/useMatches";
import { useApp, type SiteRecord, type SortKey } from "../store";
import { CraneIcon, QuestionIcon, WarnIcon } from "./Icons";
import EmptyState from "./EmptyState";

const ROW = 64;            // fixed row height (px) for the virtual list
const OVERSCAN = 6;
const SORTS: { k: SortKey; label: string }[] = [
  { k: "rank", label: "Rank" }, { k: "lot", label: "Lot area" }, { k: "station", label: "Distance to station" }, { k: "nbhd", label: "Neighbourhood" },
];
const cmp: Record<SortKey, (a: SiteRecord, b: SiteRecord) => number> = {
  rank: (a, b) => a.props.percentile - b.props.percentile,
  lot: (a, b) => b.props.lot_area_m2 - a.props.lot_area_m2,
  station: (a, b) => a.props.dist_station_m - b.props.dist_station_m,
  nbhd: (a, b) => (a.props.neighbourhood ?? "~").localeCompare(b.props.neighbourhood ?? "~") || a.props.percentile - b.props.percentile,
};

/** Sites matching the current filters, sortable, virtualised; hover / tap linked with the map. */
export default function SiteList() {
  const { matched } = useMatches();
  const sites = useApp((s) => s.sites);
  const sortKey = useApp((s) => s.sortKey);
  const setSortKey = useApp((s) => s.setSortKey);
  const selected = useApp((s) => s.selected);
  const hovered = useApp((s) => s.hovered);
  const hoverSource = useApp((s) => s.hoverSource);
  const setHovered = useApp((s) => s.setHovered);
  const select = useApp((s) => s.select);
  const status = useApp((s) => s.status);
  const scroller = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(480);

  const rows = useMemo(() => [...matched].map((id) => sites.get(id)!).filter(Boolean).sort(cmp[sortKey]), [matched, sites, sortKey]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight || 480));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // keep the selected row (and a site hovered on the map) in view
  useEffect(() => {
    const id = hoverSource === "map" ? hovered : selected;
    const el = scroller.current;
    if (id == null || !el) return;
    const i = rows.findIndex((r) => r.props.id === id);
    if (i < 0) return;
    const y = i * ROW;
    if (y < el.scrollTop || y + ROW > el.scrollTop + el.clientHeight) el.scrollTo({ top: Math.max(0, y - el.clientHeight / 3) });
  }, [selected, hovered, hoverSource, rows]);

  if (status !== "ready") return <ListSkeleton />;
  const first = Math.max(0, Math.floor(top / ROW) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((top + height) / ROW) + OVERSCAN);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex items-center justify-between gap-2 text-sm">
        <p className="text-slate-300" aria-live="polite"><span className="font-semibold text-slate-50 tabular-nums">{rows.length.toLocaleString()}</span> sites</p>
        <label className="flex items-center gap-2 text-xs text-slate-300">
          Sort by
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="rounded-lg border border-white/15 bg-night-800 px-2 py-1.5 text-slate-100 focus:outline focus:outline-2 focus:outline-glow-teal">
            {SORTS.map((s) => <option key={s.k} value={s.k}>{s.label}</option>)}
          </select>
        </label>
      </div>
      {rows.length === 0 ? <EmptyState /> : (
        <div ref={scroller} onScroll={(e) => setTop(e.currentTarget.scrollTop)} className="relative min-h-0 flex-1 overflow-y-auto pr-1"
             onMouseLeave={() => hoverSource === "list" && setHovered(null, "list")}>
          <ul aria-label="Matching sites" style={{ height: rows.length * ROW, position: "relative" }}>
            {rows.slice(first, last).map((r, k) => {
              const p = r.props, i = first + k;
              const active = p.id === selected, hot = p.id === hovered;
              return (
                <li key={p.id} style={{ position: "absolute", top: i * ROW, left: 0, right: 0, height: ROW - 6 }}>
                  <button type="button" onClick={() => select(p.id, { fly: true })}
                    onMouseEnter={() => setHovered(p.id, "list")} onFocus={() => setHovered(p.id, "list")}
                    aria-current={active ? "true" : undefined}
                    className={`flex h-full w-full items-center gap-3 rounded-xl border px-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal ${
                      active ? "border-white/70 bg-white/15" : hot ? "border-[#7ef3f7]/60 bg-white/10" : "border-white/10 bg-white/5 hover:bg-white/10"}`}>
                    <span className={`w-14 shrink-0 rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold text-night-950 ${p.tier === "Top 1%" ? "bg-[#ff9be0]" : "bg-[#b072ff]"}`}>{p.tier}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-slate-50">{siteTitle(p)}</span>
                      <span className="block truncate text-xs text-slate-300">
                        {p.neighbourhood ?? "—"} · {sortKey === "lot" ? fmtArea(p.lot_area_m2) : sortKey === "station" ? fmtDist(p.dist_station_m) : fmtPct(p.percentile)}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {p.displacement_flag && <span className="text-warn-400"><WarnIcon label="Displacement risk: rental building" /></span>}
                      {p.recent_construction && <span className="text-sky-300"><CraneIcon label="Recently built or under construction" /></span>}
                      {(p.land_type === "zoning_unknown" || p.land_type === "residential_unknown_zone") && <span className="text-slate-300"><QuestionIcon label="Zoning unknown, verify" /></span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div className="space-y-2" aria-hidden>
      {Array.from({ length: 7 }, (_, i) => <div key={i} className="h-[58px] animate-pulse rounded-xl bg-white/5" />)}
    </div>
  );
}
