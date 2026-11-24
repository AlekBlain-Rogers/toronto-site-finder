// Shareable state in the URL hash, e.g.
//   #p=transit&sel=5480706&m=3d&v=-79.3896,43.6448,15.2,58,-24
// A preset is stored by name; a custom combination is stored field by field.
import { ALL_LAND_TYPES, ALL_QUADRANTS, BASE_FILTERS, PRESETS, presetOf, type Filters } from "./filters";
import type { LandType, Quadrant, Tier } from "./types";

export interface Camera { lng: number; lat: number; zoom: number; pitch: number; bearing: number }
export interface UrlState { filters?: Filters; selected?: number | null; mode?: "2d" | "3d"; camera?: Camera }

const TIER_CODE: Record<Tier, string> = { "Top 1%": "1", "1-5%": "5", "5-10%": "10", "10-25%": "25", Rest: "r" };
const CODE_TIER = Object.fromEntries(Object.entries(TIER_CODE).map(([k, v]) => [v, k])) as Record<string, Tier>;
const idx = <T,>(all: T[], vals: T[]) => vals.map((v) => all.indexOf(v)).filter((i) => i >= 0).join(".");
const back = <T,>(all: T[], s: string | null) => (s ? s.split(".").map((i) => all[Number(i)]).filter(Boolean) : []);

export function encode(s: { filters: Filters; selected: number | null; mode: "2d" | "3d"; camera?: Camera }): string {
  const q = new URLSearchParams();
  const preset = presetOf(s.filters);
  const f = s.filters;
  if (preset !== "custom") q.set("p", preset);
  else {
    q.set("p", "custom");
    if (f.tiers.length) q.set("t", f.tiers.map((t) => TIER_CODE[t]).join("."));
    if (f.shortlistOnly) q.set("so", "1");
    if (f.softOnly) q.set("ss", "1");
    if (f.hideRecent) q.set("hr", "1");
    if (f.landTypes.length) q.set("lt", idx<LandType>(ALL_LAND_TYPES, f.landTypes));
    if (f.quadrants.length) q.set("q", idx<Quadrant>(ALL_QUADRANTS, f.quadrants));
    if (f.minLot) q.set("lot", String(f.minLot));
    if (f.maxStation !== null) q.set("st", String(f.maxStation));
    if (f.displacement !== "show") q.set("d", f.displacement);
    if (f.layers.institutional) q.set("li", "1");
    if (f.layers.zoningUnknown) q.set("lz", "1");
  }
  if (f.hideNonMatching) q.set("h", "1");
  if (f.displacementLayer) q.set("dl", "1");
  if (s.selected != null) q.set("sel", String(s.selected));
  q.set("m", s.mode);
  if (s.camera) {
    const c = s.camera;
    q.set("v", [c.lng.toFixed(5), c.lat.toFixed(5), c.zoom.toFixed(2), Math.round(c.pitch), Math.round(c.bearing)].join(","));
  }
  return "#" + q.toString();
}

export function decode(hash: string): UrlState {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  const out: UrlState = {};
  const p = q.get("p");
  if (p && p !== "custom") {
    const pr = PRESETS.find((x) => x.id === p);
    if (pr) out.filters = { ...pr.filters, layers: { ...pr.filters.layers } };
  } else if (p === "custom") {
    out.filters = {
      ...BASE_FILTERS,
      tiers: (q.get("t") ?? "").split(".").map((c) => CODE_TIER[c]).filter(Boolean),
      shortlistOnly: q.get("so") === "1", softOnly: q.get("ss") === "1", hideRecent: q.get("hr") === "1",
      landTypes: back<LandType>(ALL_LAND_TYPES, q.get("lt")), quadrants: back<Quadrant>(ALL_QUADRANTS, q.get("q")),
      minLot: Number(q.get("lot") ?? 0) || 0,
      maxStation: q.get("st") !== null ? Number(q.get("st")) : null,
      displacement: (["show", "hide", "only"].includes(q.get("d") ?? "") ? q.get("d") : "show") as Filters["displacement"],
      layers: { institutional: q.get("li") === "1", zoningUnknown: q.get("lz") === "1" },
      hideNonMatching: false, displacementLayer: false,
    };
  }
  if (out.filters && q.get("h") === "1") out.filters.hideNonMatching = true;
  if (out.filters && q.get("dl") === "1") out.filters.displacementLayer = true;   // a preset keeps its own default otherwise
  const sel = q.get("sel");
  if (sel && /^\d+$/.test(sel)) out.selected = Number(sel);
  const m = q.get("m");
  if (m === "2d" || m === "3d") out.mode = m;
  const v = q.get("v")?.split(",").map(Number);
  if (v && v.length === 5 && v.every((x) => Number.isFinite(x)))
    out.camera = { lng: v[0], lat: v[1], zoom: v[2], pitch: v[3], bearing: v[4] };
  return out;
}
