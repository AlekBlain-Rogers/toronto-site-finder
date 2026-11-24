import { useApp } from "../store";

/** Shown when no site matches the current filters. */
export default function EmptyState({ compact = false }: { compact?: boolean }) {
  const applyPreset = useApp((s) => s.applyPreset);
  return (
    <div role="status" className={`rounded-2xl border border-white/10 bg-white/5 text-center ${compact ? "p-3" : "p-5"}`}>
      <p className="font-semibold text-slate-50">No sites match these filters</p>
      <p className="mt-1 text-sm text-slate-300">Try a wider tier, a larger station distance or a smaller minimum lot area.</p>
      <button type="button" onClick={() => applyPreset("shortlist")}
        className="mt-3 rounded-xl bg-white/90 px-3 py-1.5 text-sm font-semibold text-night-950 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow-teal">
        Reset filters
      </button>
    </div>
  );
}
