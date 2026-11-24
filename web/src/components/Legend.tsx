import { CONTEXT_COLOR, legendGradient } from "../lib/colors";
import { useApp } from "../store";

/** Rank legend; collapsible (collapsed by default on phones). */
export default function Legend() {
  const open = useApp((s) => s.legendOpen);
  const toggle = useApp((s) => s.toggleLegend);
  const mode = useApp((s) => s.mode);
  const hide = useApp((s) => s.filters.hideNonMatching);
  const disp = useApp((s) => s.filters.displacementLayer);
  return (
    <section aria-label="Legend" className="glass rounded-2xl text-slate-100 w-[min(18rem,calc(100vw-2rem))]">
      <button type="button" onClick={toggle} aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal rounded-2xl">
        <span>Legend</span>
        <span aria-hidden className="text-slate-300">{open ? "–" : "+"}</span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3 text-xs">
          <div>
            <p className="text-slate-200 mb-1.5">Rank among Toronto properties</p>
            <div className="h-3 rounded-full" style={{ background: legendGradient }} />
            <div className="relative mt-1 h-4 text-slate-300 tabular-nums">
              <span className="absolute left-0">top 0.1%</span>
              <span className="absolute left-[33%] -translate-x-1/2">1%</span>
              <span className="absolute left-[65%] -translate-x-1/2">2.5%</span>
              <span className="absolute right-0">5%</span>
            </div>
          </div>
          <p className="text-slate-300 leading-relaxed">
            {mode === "3d"
              ? "Tower height grows with rank: about 60 m at the 5% mark up to ~750 m for the very top (scaled for visibility)."
              : "Brighter, larger points = higher rank; near-white marks the top 0.25%. Zoom in for parcel outlines."}
          </p>
          <ul className="space-y-1.5 text-slate-300">
            {!hide && <li className="flex items-center gap-2"><span className="inline-block h-2 w-2 rounded-full" style={{ background: CONTEXT_COLOR }} aria-hidden />Sites outside the current filters</li>}
            <li className="flex items-center gap-2"><span className="inline-block h-3 w-3 rounded-full border-2 border-white" aria-hidden />Selected site</li>
            <li className="flex items-center gap-2"><span className="inline-block h-3 w-3 rounded-full border-2 border-[#7ef3f7]" aria-hidden />Highlighted from the list</li>
            {disp && <li className="flex items-center gap-2"><span className="inline-block h-3 w-3 rounded-full border-2 border-warn-400" aria-hidden />Displacement risk (rental building)</li>}
            <li className="flex items-center gap-2"><span className="inline-block w-5 border-t border-[#5b6b8c]" aria-hidden />Neighbourhood boundary (158)</li>
          </ul>
        </div>
      )}
    </section>
  );
}
