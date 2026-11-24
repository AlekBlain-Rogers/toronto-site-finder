import { useEffect, useState } from "react";
import MapView from "./components/MapView";
import ModeToggle from "./components/ModeToggle";
import Legend from "./components/Legend";
import FilterPanel from "./components/FilterPanel";
import SiteCard from "./components/SiteCard";
import SearchBox from "./components/SearchBox";
import { presetOf, PRESETS } from "./lib/filters";
import { useMatches } from "./lib/useMatches";
import { useApp } from "./store";

export default function App() {
  const sheetOpen = useApp((s) => s.sheetOpen);
  const setSheetOpen = useApp((s) => s.setSheetOpen);
  const status = useApp((s) => s.status);
  const error = useApp((s) => s.error);
  const selected = useApp((s) => s.selected);
  const filters = useApp((s) => s.filters);
  const toast = useApp((s) => s.toast);
  const { matched } = useMatches();
  const [phoneSearch, setPhoneSearch] = useState(false);
  const preset = presetOf(filters);
  const presetLabel = PRESETS.find((p) => p.id === preset)?.label ?? "Custom filters";

  // keep the sheet open whenever a site is selected
  useEffect(() => { if (selected != null) setSheetOpen(true); }, [selected, setSheetOpen]);

  return (
    <div className="fixed inset-0 overflow-hidden bg-night-950 font-sans text-slate-100">
      <MapView />

      {/* Top bar */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start gap-3 p-3 md:p-4">
        {!phoneSearch && (
          <div className="glass pointer-events-auto shrink-0 rounded-2xl px-4 py-2.5 md:px-5 md:py-3 lg:w-[22rem]">
            <h1 className="text-[15px] md:text-lg font-semibold leading-tight tracking-tight">
              Toronto Site Finder<span className="hidden sm:inline text-slate-300 font-normal">: Opportunity Map</span>
            </h1>
            <p className="hidden md:block text-xs text-slate-300 mt-0.5">Where redevelopment is most likely next (2025 forecast)</p>
          </div>
        )}
        <div className={`pointer-events-auto ${phoneSearch ? "flex-1" : "hidden md:block flex-1 max-w-md"}`}>
          <SearchBox autoFocus={phoneSearch} onDone={() => setPhoneSearch(false)} />
        </div>
        {!phoneSearch && (
          <div className="pointer-events-auto ml-auto flex items-center gap-2 md:mr-12">
            <button type="button" onClick={() => setPhoneSearch(true)} aria-label="Search an address"
              className="glass md:hidden rounded-xl p-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal">
              <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="9" cy="9" r="6" /><path d="m14 14 4 4" /></svg>
            </button>
            <ModeToggle />
          </div>
        )}
      </header>

      {/* Laptop: filters on the left, site card on the right */}
      <aside aria-label="Filters" className="glass hidden lg:block absolute left-4 top-[6.5rem] bottom-4 z-20 w-[22rem] rounded-2xl p-5 overflow-y-auto">
        <h2 className="text-base font-semibold mb-3">Find sites</h2>
        <FilterPanel />
      </aside>
      {selected != null && (
        <aside aria-label="Site details" className="glass hidden lg:block absolute right-4 top-28 bottom-4 z-20 w-[24rem] rounded-2xl p-5 overflow-y-auto">
          <SiteCard />
        </aside>
      )}

      {/* Legend: bottom-left on laptop, above the sheet handle on smaller screens */}
      <div className="absolute z-10 left-3 bottom-24 lg:left-[24.5rem] lg:bottom-4">
        <Legend />
      </div>

      {/* Phone / tablet: bottom sheet with the site card (when selected) or the filters */}
      <section aria-label={selected != null ? "Site details" : "Filters"}
        className={`glass lg:hidden absolute inset-x-0 bottom-0 z-20 rounded-t-3xl transition-transform duration-300 motion-reduce:transition-none ${
          sheetOpen ? "translate-y-0" : "translate-y-[calc(100%-4.5rem)]"}`}
        style={{ height: selected != null ? "62vh" : "72vh", paddingBottom: "env(safe-area-inset-bottom)" }}>
        <button type="button" onClick={() => setSheetOpen(!sheetOpen)} aria-expanded={sheetOpen}
          className="w-full px-5 pt-2.5 pb-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal rounded-t-3xl">
          <span className="mx-auto mb-2 block h-1.5 w-10 rounded-full bg-white/30" aria-hidden />
          <span className="flex items-center justify-between gap-3">
            <span className="font-semibold truncate">{selected != null ? "Site details" : presetLabel}</span>
            <span className="shrink-0 text-xs text-slate-300 tabular-nums">
              {status !== "ready" ? "Loading…" : selected != null ? (sheetOpen ? "Hide" : "Show") : `${matched.size.toLocaleString()} sites · ${sheetOpen ? "Hide" : "Filters"}`}
            </span>
          </span>
        </button>
        <div className="px-5 pb-8 overflow-y-auto" style={{ height: "calc(100% - 4.5rem)" }}>
          {selected != null ? <SiteCard /> : <FilterPanel />}
        </div>
      </section>

      {status === "loading" && (
        <div role="status" className="pointer-events-none absolute inset-0 z-40 grid place-items-center">
          <div className="glass rounded-2xl px-5 py-3 text-sm text-slate-200">Loading Toronto…</div>
        </div>
      )}
      {status === "error" && (
        <div role="alert" className="absolute inset-x-4 top-24 z-40 mx-auto max-w-md rounded-xl border border-red-400/50 bg-red-950/90 p-3 text-sm text-red-100">
          Could not load the map: {error}
        </div>
      )}
      <div aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-28 lg:bottom-8 z-50 flex justify-center">
        {toast && <div className="glass rounded-xl px-4 py-2 text-sm text-slate-50">{toast}</div>}
      </div>
    </div>
  );
}
