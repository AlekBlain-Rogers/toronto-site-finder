import { useApp } from "../store";

/** Content shared by the laptop side panel and the phone bottom sheet (Phase 1: overview only). */
export default function PanelContent() {
  const counts = useApp((s) => s.counts);
  const status = useApp((s) => s.status);
  const error = useApp((s) => s.error);
  return (
    <div className="space-y-4 text-sm text-slate-200">
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Buildable shortlist" value={status === "ready" ? counts.shortlist.toLocaleString() : "…"} accent />
        <Stat label="Sites on the map" value={status === "ready" ? counts.sites.toLocaleString() : "…"} />
      </div>
      <p className="leading-relaxed text-slate-300">
        Each glow is a Toronto property ranked by a neural network trained on where rezoning and site-plan
        applications appeared after 2016. The <strong className="text-slate-100">buildable shortlist</strong> keeps
        top-5% private-market lots with room to grow and no rental building or recent construction.
      </p>
      <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-slate-300">
        Filters, address search and site details arrive in the next build phase.
      </div>
      {status === "error" && (
        <p role="alert" className="rounded-xl bg-red-500/15 border border-red-400/40 p-3 text-red-200">
          Could not load the map data: {error}
        </p>
      )}
    </div>
  );
}

function Stat({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl bg-white/5 border border-white/10 p-3">
      <div className={`text-2xl font-semibold tabular-nums ${accent ? "text-glow-magenta" : "text-slate-50"}`}>{value}</div>
      <div className="text-xs text-slate-300 mt-0.5">{label}</div>
    </div>
  );
}
