import { useMemo, useState } from "react";
import { QUADRANT_COLORS } from "../lib/colors";
import type { NeighbourhoodProps } from "../lib/types";
import { useApp } from "../store";

const W = 340, H = 250, ML = 40, MR = 10, MT = 12, MB = 34;
const X0 = 0.005, X1 = 4, Y0 = 0.005, Y1 = 100;            // log axis ranges
const lx = (v: number) => ML + ((Math.log10(Math.max(v, X0)) - Math.log10(X0)) / (Math.log10(X1) - Math.log10(X0))) * (W - ML - MR);
const ly = (v: number) => H - MB - ((Math.log10(Math.max(v, Y0)) - Math.log10(Y0)) / (Math.log10(Y1) - Math.log10(Y0))) * (H - MT - MB);
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };

/** Demand (jobs per home) vs supply coming (pipeline units per home), 158 neighbourhoods; linked with the map. */
export default function NeighbourhoodChart() {
  const nbMap = useApp((s) => s.neighbourhoods);
  const selectedNbhd = useApp((s) => s.selectedNbhd);
  const hoveredNbhd = useApp((s) => s.hoveredNbhd);
  const selectNbhd = useApp((s) => s.selectNbhd);
  const setHoveredNbhd = useApp((s) => s.setHoveredNbhd);
  const [cursor, setCursor] = useState(0);                   // keyboard position (index in demand order)
  const nbs = useMemo(() => [...nbMap.values()].sort((a, b) => b.demand - a.demand), [nbMap]);
  const med = useMemo(() => nbs.length ? { d: median(nbs.map((n) => n.demand)), s: median(nbs.map((n) => n.supply_coming)) } : null, [nbs]);
  if (!nbs.length || !med) return <div className="h-[250px] animate-pulse rounded-xl bg-white/5" aria-hidden />;

  const focusId = hoveredNbhd ?? selectedNbhd;
  const info: NeighbourhoodProps | undefined = nbs.find((n) => n.id === focusId);
  const onKey = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      const i = (cursor + step + nbs.length) % nbs.length;
      setCursor(i); setHoveredNbhd(nbs[i].id);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault(); selectNbhd(nbs[cursor].id, { fly: true });
    } else if (e.key === "Escape") { setHoveredNbhd(null); selectNbhd(null); }
  };

  return (
    <div className="space-y-2 text-sm">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-xl bg-white/[0.03] focus:outline focus:outline-2 focus:outline-glow-teal" tabIndex={0}
           role="group" aria-label="Neighbourhood chart: demand against supply coming. Use the arrow keys to move between neighbourhoods and Enter to show one on the map."
           onKeyDown={onKey} onMouseLeave={() => setHoveredNbhd(null)} onBlur={() => setHoveredNbhd(null)}>
        {/* quadrant backgrounds and labels */}
        <rect x={ML} y={MT} width={lx(med.s) - ML} height={ly(med.d) - MT} fill={QUADRANT_COLORS["Undersupplied hotspot"]} opacity="0.07" />
        <text x={ML + 4} y={MT + 11} className="fill-[#ffb3c4] text-[9px] font-semibold">Undersupplied hotspot</text>
        <text x={W - MR - 4} y={MT + 11} textAnchor="end" className="fill-[#ffd08a] text-[9px] font-semibold">Competitive</text>
        <text x={ML + 4} y={H - MB - 5} className="fill-slate-300 text-[9px] font-semibold">Quiet</text>
        <text x={W - MR - 4} y={H - MB - 5} textAnchor="end" className="fill-[#9ccbff] text-[9px] font-semibold">Oversupplied</text>
        {/* medians */}
        <line x1={lx(med.s)} x2={lx(med.s)} y1={MT} y2={H - MB} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth="0.8" />
        <line x1={ML} x2={W - MR} y1={ly(med.d)} y2={ly(med.d)} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth="0.8" />
        {/* axes */}
        {[0.01, 0.1, 1].map((t) => (
          <g key={`x${t}`}><line x1={lx(t)} x2={lx(t)} y1={H - MB} y2={H - MB + 3} stroke="#94a3b8" />
            <text x={lx(t)} y={H - MB + 13} textAnchor="middle" className="fill-slate-300 text-[9px]">{t}</text></g>
        ))}
        {[0.01, 0.1, 1, 10, 100].map((t) => (
          <g key={`y${t}`}><line x1={ML - 3} x2={ML} y1={ly(t)} y2={ly(t)} stroke="#94a3b8" />
            <text x={ML - 5} y={ly(t) + 3} textAnchor="end" className="fill-slate-300 text-[9px]">{t}</text></g>
        ))}
        <text x={(ML + W - MR) / 2} y={H - 4} textAnchor="middle" className="fill-slate-300 text-[9px]">Supply coming: pipeline homes per existing home</text>
        <text transform={`translate(10 ${(MT + H - MB) / 2}) rotate(-90)`} textAnchor="middle" className="fill-slate-300 text-[9px]">Demand: jobs within 5 km per home</text>
        {/* dots */}
        {nbs.map((n, i) => {
          const sel = n.id === selectedNbhd, hov = n.id === hoveredNbhd;
          return (
            <circle key={n.id} cx={lx(n.supply_coming)} cy={ly(n.demand)} r={sel ? 6 : hov ? 5 : 3.4}
              fill={QUADRANT_COLORS[n.quadrant]} fillOpacity={sel || hov ? 1 : 0.8}
              stroke={sel ? "#fff" : hov ? "#7ef3f7" : "#0a0f1c"} strokeWidth={sel || hov ? 2 : 0.6}
              className="cursor-pointer" onMouseEnter={() => { setHoveredNbhd(n.id); setCursor(i); }}
              onClick={() => selectNbhd(n.id, { fly: true })}>
              <title>{`${n.name}: ${n.quadrant}`}</title>
            </circle>
          );
        })}
      </svg>
      <div aria-live="polite" className="min-h-[3.5rem] rounded-xl bg-white/5 px-3 py-2 text-xs text-slate-200">
        {info ? (
          <>
            <p className="font-semibold text-slate-50">{info.name} <span className="font-normal text-slate-300">· {info.quadrant}</span></p>
            <p>{info.demand.toFixed(1)} jobs per home · {info.supply_coming.toFixed(2)} pipeline homes per home · {info.shortlist_count} shortlist sites
              · renters {Math.round(info.renter_share * 100)}%</p>
          </>
        ) : <p className="text-slate-300">Hover or tap a dot (or a neighbourhood on the map). Tap to fly there. Dashed lines are the city medians.</p>}
      </div>
    </div>
  );
}
