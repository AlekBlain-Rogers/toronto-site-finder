import MapView from "./components/MapView";
import ModeToggle from "./components/ModeToggle";
import Legend from "./components/Legend";
import PanelContent from "./components/PanelContent";
import { useApp } from "./store";

export default function App() {
  const sheetOpen = useApp((s) => s.sheetOpen);
  const setSheetOpen = useApp((s) => s.setSheetOpen);
  const status = useApp((s) => s.status);

  return (
    <div className="fixed inset-0 overflow-hidden bg-night-950 font-sans text-slate-100">
      <MapView />

      {/* Top bar */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 p-3 md:p-4">
        <div className="glass pointer-events-auto rounded-2xl px-4 py-2.5 md:px-5 md:py-3 max-w-[70vw] md:max-w-none">
          <h1 className="text-[15px] md:text-lg font-semibold leading-tight tracking-tight">
            Toronto Site Finder
            <span className="hidden sm:inline text-slate-300 font-normal">: Opportunity Map</span>
          </h1>
          <p className="hidden md:block text-xs text-slate-300 mt-0.5">Where redevelopment is most likely next (2025 forecast)</p>
        </div>
        <div className="pointer-events-auto flex items-center gap-2 md:mr-12">
          <ModeToggle />
        </div>
      </header>

      {/* Laptop / tablet landscape: side panel */}
      <aside
        aria-label="Overview"
        className="glass hidden lg:block absolute left-4 top-24 bottom-4 z-10 w-[22rem] rounded-2xl p-5 overflow-y-auto"
      >
        <h2 className="text-base font-semibold mb-3">Overview</h2>
        <PanelContent />
      </aside>

      {/* Legend: bottom-left on laptop, above the sheet handle on smaller screens */}
      <div className="absolute z-10 left-3 bottom-24 lg:left-[24.5rem] lg:bottom-4">
        <Legend />
      </div>

      {/* Phone / tablet portrait: swipe-up bottom sheet (Phase 1: tap to expand) */}
      <section
        aria-label="Overview"
        className={`glass lg:hidden absolute inset-x-0 bottom-0 z-20 rounded-t-3xl transition-transform duration-300 motion-reduce:transition-none ${
          sheetOpen ? "translate-y-0" : "translate-y-[calc(100%-4.5rem)]"
        }`}
        style={{ maxHeight: "70vh", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <button
          type="button"
          onClick={() => setSheetOpen(!sheetOpen)}
          aria-expanded={sheetOpen}
          className="w-full px-5 pt-2.5 pb-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal rounded-t-3xl"
        >
          <span className="mx-auto mb-2 block h-1.5 w-10 rounded-full bg-white/30" aria-hidden />
          <span className="flex items-center justify-between">
            <span className="font-semibold">Overview</span>
            <span className="text-xs text-slate-300">{status === "ready" ? "Tap to expand" : "Loading…"}</span>
          </span>
        </button>
        <div className="px-5 pb-6 overflow-y-auto" style={{ maxHeight: "calc(70vh - 4.5rem)" }}>
          <PanelContent />
        </div>
      </section>

      {status === "loading" && (
        <div role="status" className="pointer-events-none absolute inset-0 z-30 grid place-items-center">
          <div className="glass rounded-2xl px-5 py-3 text-sm text-slate-200">Loading Toronto…</div>
        </div>
      )}
    </div>
  );
}
