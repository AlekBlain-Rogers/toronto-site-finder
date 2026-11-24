import { legendGradient } from "../lib/colors";
import { useApp } from "../store";

/** Percentile legend; collapsible (collapsed by default on phones). */
export default function Legend() {
  const open = useApp((s) => s.legendOpen);
  const toggle = useApp((s) => s.toggleLegend);
  const mode = useApp((s) => s.mode);
  return (
    <section aria-label="Legend" className="glass rounded-2xl text-slate-100 w-[min(18rem,calc(100vw-2rem))]">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal rounded-2xl"
      >
        <span>Legend</span>
        <span aria-hidden className="text-slate-300">{open ? "–" : "+"}</span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3 text-xs">
          <div>
            <p className="text-slate-200 mb-1.5">Model percentile (lower = stronger redevelopment signal)</p>
            <div className="h-3 rounded-full" style={{ background: legendGradient }} />
            <div className="flex justify-between mt-1 text-slate-300 tabular-nums">
              <span>top 0.1%</span><span>0.5%</span><span>1%</span><span>2.5%</span><span>5%</span>
            </div>
          </div>
          <p className="text-slate-300 leading-relaxed">
            {mode === "3d"
              ? "Tower height and brightness both grow with the score (heights exaggerated)."
              : "Brighter, larger glow = higher score. Zoom in to see parcel outlines."}
          </p>
          <div className="flex items-center gap-2 text-slate-300">
            <span className="inline-block w-5 border-t border-[#5b6b8c]" aria-hidden />
            <span>Neighbourhood boundary (158)</span>
          </div>
        </div>
      )}
    </section>
  );
}
