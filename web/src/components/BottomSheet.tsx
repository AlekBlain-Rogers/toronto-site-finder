import { useEffect, useRef, useState } from "react";
import { useApp, type SheetSnap, type SheetTab } from "../store";
import { useMatches } from "../lib/useMatches";
import FilterPanel from "./FilterPanel";
import SiteList from "./SiteList";
import SiteCard from "./SiteCard";
import NeighbourhoodChart from "./NeighbourhoodChart";

const PEEK = 112;                                     // handle + tab bar
const heights = () => ({ peek: PEEK, half: Math.round(window.innerHeight * 0.5), full: window.innerHeight - 72 });
const ORDER: SheetSnap[] = ["peek", "half", "full"];

/** Phone / tablet bottom sheet: tabs (Filters · List · Site) and swipe snap points (peek / half / full). */
export default function BottomSheet() {
  const snap = useApp((s) => s.sheetSnap);
  const setSnap = useApp((s) => s.setSheetSnap);
  const tab = useApp((s) => s.sheetTab);
  const setTab = useApp((s) => s.setSheetTab);
  const selected = useApp((s) => s.selected);
  const reducedMotion = useApp((s) => s.reducedMotion);
  const { matched } = useMatches();
  const [h, setH] = useState(heights());
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ y: number; h: number; t: number; dragging: boolean } | null>(null);
  const [chartOpen, setChartOpen] = useState(false);

  useEffect(() => { const r = () => setH(heights()); window.addEventListener("resize", r); return () => window.removeEventListener("resize", r); }, []);
  const height = drag ?? h[snap];

  // drag anywhere on the header (handle + tabs); a small threshold keeps taps on the tabs working
  const onDown = (e: React.PointerEvent) => { start.current = { y: e.clientY, h: h[snap], t: performance.now(), dragging: false }; };
  const onMove = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    const dy = s.y - e.clientY;
    if (!s.dragging && Math.abs(dy) > 8) { s.dragging = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }
    if (s.dragging) setDrag(Math.min(h.full, Math.max(h.peek, s.h + dy)));
  };
  const onUp = (e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s?.dragging) return;
    const dy = s.y - e.clientY, v = dy / Math.max(1, performance.now() - s.t);       // px per ms, + = up
    const projected = s.h + dy + v * 180;
    const best = ORDER.reduce((a, b) => (Math.abs(h[b] - projected) < Math.abs(h[a] - projected) ? b : a));
    setSnap(best); setDrag(null);
  };
  const cycle = () => setSnap(ORDER[(ORDER.indexOf(snap) + 1) % ORDER.length]);
  const tabs: { id: SheetTab; label: string }[] = [
    { id: "filters", label: "Filters" }, { id: "list", label: `List · ${matched.size.toLocaleString()}` }, { id: "site", label: "Site" },
  ];

  return (
    <section aria-label="Map panel" className="glass lg:hidden absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-3xl"
      style={{ height, transition: drag != null || reducedMotion ? "none" : "height 260ms cubic-bezier(.2,.8,.2,1)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="touch-none select-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <button type="button" onClick={cycle} aria-label={`Resize panel (now ${snap})`}
          className="mx-auto block w-full pt-2.5 pb-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal rounded-t-3xl">
          <span className="mx-auto block h-1.5 w-10 rounded-full bg-white/35" aria-hidden />
        </button>
        <div role="tablist" aria-label="Panel" className="mx-4 mb-3 grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls="sheet-panel"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-2 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal ${
                tab === t.id ? "bg-white/90 text-night-950" : "text-slate-200"}`}>
              {t.label}{t.id === "site" && selected != null && tab !== "site" ? " •" : ""}
            </button>
          ))}
        </div>
      </div>
      <div id="sheet-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}
        className={`min-h-0 flex-1 px-4 pb-6 ${tab === "list" ? "flex flex-col" : "overflow-y-auto"}`}>
        {tab === "filters" && <FilterPanel />}
        {tab === "list" && (
          <>
            <div className="mb-3 shrink-0 rounded-xl border border-white/10">
              <button type="button" aria-expanded={chartOpen} onClick={() => setChartOpen(!chartOpen)}
                className="flex w-full items-center justify-between px-3 py-2 text-sm font-medium text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal rounded-xl">
                Neighbourhood chart <span aria-hidden className="text-slate-300">{chartOpen ? "–" : "+"}</span>
              </button>
              {chartOpen && <div className="px-2 pb-2"><NeighbourhoodChart /></div>}
            </div>
            <div className="min-h-0 flex-1"><SiteList /></div>
          </>
        )}
        {tab === "site" && (selected != null ? <SiteCard />
          : <p className="py-6 text-center text-sm text-slate-300">No site selected. Tap a site on the map or in the list.</p>)}
      </div>
    </section>
  );
}
