import { useId, type ReactNode } from "react";
import { ALL_QUADRANTS, ALL_TIERS, LAND_TYPE_SHORT, PRESETS, presetOf, type DisplacementMode } from "../lib/filters";
import { QUADRANT_COLORS } from "../lib/colors";
import { useMatches, usePresetCounts } from "../lib/useMatches";
import type { LandType } from "../lib/types";
import EmptyState from "./EmptyState";
import { WarnIcon } from "./Icons";
import { useApp } from "../store";

const STATION_OPTIONS: { v: number | null; label: string }[] = [
  { v: null, label: "Any distance" }, { v: 400, label: "≤ 400 m" }, { v: 800, label: "≤ 800 m" },
  { v: 1200, label: "≤ 1.2 km" }, { v: 2000, label: "≤ 2 km" },
];
const LAND_TYPES: LandType[] = ["private_market", "institutional", "zoning_unknown", "residential_unknown_zone"];

export default function FilterPanel() {
  const filters = useApp((s) => s.filters);
  const patch = useApp((s) => s.patchFilters);
  const applyPreset = useApp((s) => s.applyPreset);
  const status = useApp((s) => s.status);
  const { matched, onLayer } = useMatches();
  const counts = usePresetCounts();
  const preset = presetOf(filters);
  const toggleIn = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  return (
    <div className="space-y-5 text-sm text-slate-200">
      <p className="text-slate-100" aria-live="polite">
        <span className="text-2xl font-semibold tabular-nums text-glow-magenta">{status === "ready" ? matched.size.toLocaleString() : "…"}</span>
        <span className="text-slate-300"> of {onLayer.toLocaleString()} sites match</span>
      </p>
      {status === "ready" && matched.size === 0 && <EmptyState compact />}

      <fieldset>
        <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-300">Presets</legend>
        <div role="radiogroup" aria-label="Presets" className="space-y-1.5">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} onClick={() => applyPreset(p.id)}
              className={`w-full rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal ${
                preset === p.id ? "border-glow-violet/70 bg-glow-violet/15" : "border-white/10 bg-white/5 hover:bg-white/10"}`}>
              <span className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-50">{p.label}</span>
                <span className="tabular-nums text-xs text-slate-300">{status === "ready" ? counts[p.id]?.toLocaleString() : "…"}</span>
              </span>
              <span className="block text-xs text-slate-300 mt-0.5">{p.hint}</span>
            </button>
          ))}
          {preset === "custom" && <p className="text-xs text-slate-300 px-1">Custom filters (no preset).</p>}
        </div>
      </fieldset>

      <Group title="Rank tier">
        <div className="flex flex-wrap gap-2">
          {ALL_TIERS.map((t) => (
            <Chip key={t} on={filters.tiers.includes(t)} onClick={() => patch({ tiers: toggleIn(filters.tiers, t) })}>{t}</Chip>
          ))}
        </div>
      </Group>

      <Group title="Site">
        <Toggle label="Buildable shortlist only" checked={filters.shortlistOnly} onChange={(v) => patch({ shortlistOnly: v })} />
        <Toggle label="Soft sites only (≥ 4 storeys of unused height, FAR < 1)" checked={filters.softOnly} onChange={(v) => patch({ softOnly: v })} />
        <Toggle label="Hide recent construction (permits since 2016)" checked={filters.hideRecent} onChange={(v) => patch({ hideRecent: v })} />
      </Group>

      <Group title="Displacement-flagged sites">
        <Segmented<DisplacementMode> value={filters.displacement} onChange={(v) => patch({ displacement: v })}
          options={[{ v: "show", label: "Show" }, { v: "hide", label: "Hide" }, { v: "only", label: "Only these" }]} />
        <Toggle label="Displacement layer: mark flagged sites in amber" checked={filters.displacementLayer}
          onChange={(v) => patch({ displacementLayer: v })} />
        {filters.displacementLayer && (
          <div className="flex gap-2 rounded-xl border border-warn-400/60 bg-warn-400/10 p-3 text-xs text-slate-100">
            <span className="mt-0.5 shrink-0 text-warn-400"><WarnIcon /></span>
            <p><strong className="text-warn-300">Why this matters.</strong> These high-ranking sites hold a registered rental apartment building.
              Redevelopment there can displace tenants, many in lower-income neighbourhoods; rental replacement rules apply, and planners
              may want to protect them rather than promote them.</p>
          </div>
        )}
      </Group>

      <Group title="Neighbourhood quadrant">
        <div className="flex flex-wrap gap-2">
          {ALL_QUADRANTS.map((q) => (
            <Chip key={q} on={filters.quadrants.includes(q)} onClick={() => patch({ quadrants: toggleIn(filters.quadrants, q) })}>
              <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: QUADRANT_COLORS[q] }} aria-hidden />
              {q}
            </Chip>
          ))}
        </div>
      </Group>

      <Group title="Lot and transit">
        <Range label="Minimum lot area" value={filters.minLot} min={0} max={20000} step={250}
          display={filters.minLot ? `${filters.minLot.toLocaleString()} m²` : "Any"} onChange={(v) => patch({ minLot: v })} />
        <label className="block">
          <span className="text-xs text-slate-300">Maximum distance to a rapid-transit station</span>
          <select value={filters.maxStation ?? ""} onChange={(e) => patch({ maxStation: e.target.value === "" ? null : Number(e.target.value) })}
            className="mt-1 w-full rounded-lg border border-white/15 bg-night-800 px-2.5 py-2 text-slate-100 focus:outline focus:outline-2 focus:outline-glow-teal">
            {STATION_OPTIONS.map((o) => <option key={o.label} value={o.v ?? ""}>{o.label}</option>)}
          </select>
        </label>
      </Group>

      <Group title="Extra layers (off by default)">
        <Toggle label="Institutional sites (partnerships)" checked={filters.layers.institutional}
          onChange={(v) => patch({ layers: { ...filters.layers, institutional: v } })} />
        <Toggle label="Zoning-unknown sites (verify first)" checked={filters.layers.zoningUnknown}
          onChange={(v) => patch({ layers: { ...filters.layers, zoningUnknown: v } })} />
        {(filters.layers.institutional || filters.layers.zoningUnknown) && (
          <div className="flex flex-wrap gap-2 pt-1">
            {LAND_TYPES.map((lt) => (
              <Chip key={lt} on={filters.landTypes.includes(lt)} onClick={() => patch({ landTypes: toggleIn(filters.landTypes, lt) })}>
                {LAND_TYPE_SHORT[lt]}
              </Chip>
            ))}
          </div>
        )}
      </Group>

      <Group title="View">
        <Toggle label="Hide non-matching sites" checked={filters.hideNonMatching} onChange={(v) => patch({ hideNonMatching: v })} />
      </Group>

      <button type="button" onClick={() => applyPreset("shortlist")}
        className="w-full rounded-xl border border-white/15 px-3 py-2 text-sm text-slate-100 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal">
        Reset to buildable shortlist
      </button>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-300">{title}</legend>
      {children}
    </fieldset>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal ${
        on ? "border-glow-teal/70 bg-glow-teal/15 text-slate-50" : "border-white/15 text-slate-200 hover:bg-white/10"}`}>
      {children}
    </button>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 py-0.5">
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className={`mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-glow-teal ${
        checked ? "bg-glow-teal" : "bg-white/20"}`}>
        <span className={`h-4 w-4 rounded-full bg-white transition-transform ${checked ? "translate-x-4" : ""}`} />
      </span>
      <span className="text-slate-100 leading-snug">{label}</span>
    </label>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { v: T; label: string }[] }) {
  return (
    <div role="radiogroup" className="flex gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
      {options.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={value === o.v} onClick={() => onChange(o.v)}
          className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal ${
            value === o.v ? "bg-white/90 text-night-950" : "text-slate-200 hover:bg-white/10"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Range({ label, value, min, max, step, display, onChange }:
  { label: string; value: number; min: number; max: number; step: number; display: string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="flex justify-between text-xs text-slate-300">
        <span>{label}</span><span className="tabular-nums text-slate-100">{display}</span>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 w-full accent-[#2ec4c9]" />
    </div>
  );
}

