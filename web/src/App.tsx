import { lazy, Suspense, useState } from "react";
// the map (and MapLibre's 218 KB) loads as its own chunk, so the panels paint before it arrives
const MapView = lazy(() => import("./components/MapView"));
import ModeToggle from "./components/ModeToggle";
import Legend from "./components/Legend";
import SiteCard from "./components/SiteCard";
import SearchBox from "./components/SearchBox";
import SidePanel from "./components/SidePanel";
import BottomSheet from "./components/BottomSheet";
import AboutDialog from "./components/AboutDialog";
import Tips from "./components/Tips";
import EmptyState from "./components/EmptyState";
import { InfoIcon, SearchIcon } from "./components/Icons";
import { useMatches } from "./lib/useMatches";
import { useWide } from "./lib/useMediaQuery";
import { useApp } from "./store";

const CAPTURE = new URLSearchParams(window.location.search).get("capture") === "og";   // link-preview image mode

export default function App() {
  const status = useApp((s) => s.status);
  const error = useApp((s) => s.error);
  const selected = useApp((s) => s.selected);
  const toast = useApp((s) => s.toast);
  const setAboutOpen = useApp((s) => s.setAboutOpen);
  const { matched } = useMatches();
  const [phoneSearch, setPhoneSearch] = useState(false);
  const wide = useWide();                     // render only the layout that fits (laptop panels or phone sheet)

  if (CAPTURE) return <CaptureView />;

  return (
    <div className="fixed inset-0 overflow-hidden bg-night-950 font-sans text-slate-100">
      {/* The map is drawn first (absolute, z-0) but comes LAST in the DOM, so keyboard users reach the search,
          filters and panels before the map's own controls. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start gap-2 p-3 md:gap-3 md:p-4">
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
              <SearchIcon className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => setAboutOpen(true)} aria-label="About this map"
              className="glass rounded-xl p-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal">
              <InfoIcon className="h-5 w-5" />
            </button>
            <ModeToggle />
          </div>
        )}
      </header>

      {wide && <SidePanel />}
      {wide && selected != null && (
        <aside aria-label="Site details" className="glass hidden lg:block absolute right-4 top-28 bottom-4 z-20 w-[24rem] rounded-2xl p-5 overflow-y-auto">
          <SiteCard />
        </aside>
      )}

      <div className="absolute z-10 left-3 bottom-32 lg:left-[24.5rem] lg:bottom-4">
        <Legend />
      </div>

      {status === "ready" && matched.size === 0 && (
        <div className="absolute inset-x-4 top-24 z-20 mx-auto max-w-sm lg:top-28"><div className="glass rounded-2xl"><EmptyState compact /></div></div>
      )}

      {!wide && <BottomSheet />}
      <div className="absolute inset-0 z-0"><Suspense fallback={null}><MapView /></Suspense></div>
      <AboutDialog />
      <Tips />

      {status === "loading" && (
        <div role="status" className="pointer-events-none absolute inset-0 z-40 grid place-items-center">
          <div className="glass flex items-center gap-3 rounded-2xl px-5 py-3 text-sm text-slate-200">
            <span className="h-3 w-3 animate-ping rounded-full bg-glow-teal motion-reduce:animate-none" aria-hidden />Loading Toronto…
          </div>
        </div>
      )}
      {status === "error" && (
        <div role="alert" className="absolute inset-x-4 top-24 z-50 mx-auto max-w-md rounded-2xl border border-red-400/50 bg-red-950/95 p-4 text-sm text-red-50">
          <p className="font-semibold">The map could not load</p>
          <p className="mt-1 text-red-100">{error ?? "Unknown error."} The data and model results are unchanged; this is a connection or browser issue.</p>
          <button type="button" onClick={() => window.location.reload()}
            className="mt-3 rounded-xl bg-white px-3 py-1.5 font-semibold text-red-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Reload</button>
        </div>
      )}
      <div aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-36 lg:bottom-8 z-50 flex justify-center">
        {toast && <div className="glass rounded-xl px-4 py-2 text-sm text-slate-50">{toast}</div>}
      </div>
    </div>
  );
}

/** 1200x630 link-preview frame: the 3D map with a title card (used by scripts/og-image.mjs). */
function CaptureView() {
  return (
    <div className="capture fixed inset-0 overflow-hidden bg-night-950 font-sans text-slate-100">
      <Suspense fallback={null}><MapView /></Suspense>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-night-950/90 via-night-950/40 to-transparent" />
      <div className="absolute left-14 top-1/2 -translate-y-1/2 max-w-[30rem]">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-glow-teal">Toronto Site Finder</p>
        <h1 className="mt-2 text-5xl font-semibold leading-tight tracking-tight">Opportunity Map</h1>
        <p className="mt-4 text-xl text-slate-200">Where redevelopment is most likely next, and why. 469,000 parcels ranked; a buildable shortlist of 566 sites.</p>
      </div>
    </div>
  );
}
