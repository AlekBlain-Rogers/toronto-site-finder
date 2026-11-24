import { useApp, type PanelTab } from "../store";
import { useMatches } from "../lib/useMatches";
import FilterPanel from "./FilterPanel";
import SiteList from "./SiteList";
import NeighbourhoodChart from "./NeighbourhoodChart";

/** Laptop left panel: Filters · List · Neighbourhoods. */
export default function SidePanel() {
  const tab = useApp((s) => s.panelTab);
  const setTab = useApp((s) => s.setPanelTab);
  const { matched } = useMatches();
  const tabs: { id: PanelTab; label: string }[] = [
    { id: "filters", label: "Filters" }, { id: "list", label: `List · ${matched.size.toLocaleString()}` }, { id: "nbhd", label: "Neighbourhoods" },
  ];
  return (
    <aside aria-label="Find sites" className="glass hidden lg:flex absolute left-4 top-[6.5rem] bottom-4 z-20 w-[22rem] flex-col rounded-2xl p-4">
      <div role="tablist" aria-label="Panel" className="mb-4 grid shrink-0 grid-cols-[1fr_1fr_1.45fr] gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" id={`ptab-${t.id}`} aria-selected={tab === t.id} aria-controls="side-panel"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-1 py-1.5 text-[13px] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal ${
              tab === t.id ? "bg-white/90 text-night-950" : "text-slate-200 hover:bg-white/10"}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div id="side-panel" role="tabpanel" aria-labelledby={`ptab-${tab}`}
        className={`min-h-0 flex-1 ${tab === "list" ? "flex flex-col" : "overflow-y-auto pr-1"}`}>
        {tab === "filters" && <FilterPanel />}
        {tab === "list" && <SiteList />}
        {tab === "nbhd" && (
          <div className="space-y-3">
            <p className="text-sm text-slate-300">Demand (jobs within 5 km per home) against supply coming (pipeline homes per existing home),
              for Toronto's 158 neighbourhoods. Tap a dot or a neighbourhood on the map; they are linked.</p>
            <NeighbourhoodChart />
          </div>
        )}
      </div>
    </aside>
  );
}
