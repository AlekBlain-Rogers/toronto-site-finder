// Filter model, presets and the single matching function used by the map, counts and URL.
import type { LandType, Quadrant, SiteLayer, SiteProps, Tier } from "./types";

export type DisplacementMode = "show" | "hide" | "only";
export type PresetId = "shortlist" | "all" | "transit" | "undersupplied" | "displacement" | "custom";

export interface Filters {
  tiers: Tier[];                 // empty = any tier
  shortlistOnly: boolean;
  softOnly: boolean;
  hideRecent: boolean;
  landTypes: LandType[];         // empty = any land type
  quadrants: Quadrant[];         // empty = any quadrant
  minLot: number;                // m², 0 = off
  maxStation: number | null;     // m, null = off
  displacement: DisplacementMode;
  layers: { institutional: boolean; zoningUnknown: boolean };
  hideNonMatching: boolean;
  displacementLayer: boolean;    // amber warning style on displacement-flagged sites
}

export const ALL_TIERS: Tier[] = ["Top 1%", "1-5%"];
export const ALL_LAND_TYPES: LandType[] = ["private_market", "institutional", "zoning_unknown", "residential_unknown_zone"];
export const ALL_QUADRANTS: Quadrant[] = ["Undersupplied hotspot", "Competitive", "Quiet", "Oversupplied"];
export const LAND_TYPE_SHORT: Record<string, string> = {
  private_market: "Private market", institutional: "Institutional", zoning_unknown: "Zoning unknown",
  residential_unknown_zone: "Rental, zoning unknown", employment: "Employment",
};

export const BASE_FILTERS: Filters = {
  tiers: [], shortlistOnly: false, softOnly: false, hideRecent: false, landTypes: [], quadrants: [],
  minLot: 0, maxStation: null, displacement: "show", layers: { institutional: false, zoningUnknown: false },
  hideNonMatching: false, displacementLayer: false,
};

export const PRESETS: { id: Exclude<PresetId, "custom">; label: string; hint: string; filters: Filters }[] = [
  { id: "shortlist", label: "Buildable shortlist", hint: "Top 5%, room to grow, no rental building or recent construction",
    filters: { ...BASE_FILTERS, shortlistOnly: true } },
  { id: "all", label: "All top sites", hint: "Every exported private-market site",
    filters: { ...BASE_FILTERS } },
  { id: "transit", label: "Near transit", hint: "Within 800 m of a rapid-transit station, no recent construction",
    filters: { ...BASE_FILTERS, maxStation: 800, hideRecent: true } },
  { id: "undersupplied", label: "Undersupplied neighbourhoods", hint: "High jobs per home, little supply coming",
    filters: { ...BASE_FILTERS, quadrants: ["Undersupplied hotspot"], hideRecent: true } },
  { id: "displacement", label: "Planner view: displacement risk", hint: "Top sites with an existing rental apartment building",
    filters: { ...BASE_FILTERS, displacement: "only", displacementLayer: true, layers: { institutional: false, zoningUnknown: true } } },
];
export const DEFAULT_PRESET: PresetId = "shortlist";

export const fileOf = (p: { land_type: LandType }): SiteLayer =>
  p.land_type === "private_market" ? "top_sites_2025"
    : p.land_type === "institutional" ? "institutional_sites_2025" : "zoning_unknown_sites_2025";

/** Is the layer this site belongs to switched on? */
export function layerOn(file: SiteLayer, f: Filters): boolean {
  if (file === "institutional_sites_2025") return f.layers.institutional;
  if (file === "zoning_unknown_sites_2025") return f.layers.zoningUnknown;
  return true;
}

/** Does a site pass every active filter? (layer visibility is handled separately by layerOn) */
export function matches(p: SiteProps, f: Filters, quadrantOf: (name: string | null) => Quadrant | undefined): boolean {
  if (f.tiers.length && !f.tiers.includes(p.tier)) return false;
  if (f.shortlistOnly && !p.shortlist) return false;
  if (f.softOnly && !p.soft_site) return false;
  if (f.hideRecent && p.recent_construction) return false;
  if (f.landTypes.length && !f.landTypes.includes(p.land_type)) return false;
  if (f.quadrants.length) {
    const q = quadrantOf(p.neighbourhood);
    if (!q || !f.quadrants.includes(q)) return false;
  }
  if (f.minLot && p.lot_area_m2 < f.minLot) return false;
  if (f.maxStation !== null && p.dist_station_m > f.maxStation) return false;
  if (f.displacement === "hide" && p.displacement_flag) return false;
  if (f.displacement === "only" && !p.displacement_flag) return false;
  return true;
}

export const sameFilters = (a: Filters, b: Filters) => JSON.stringify(a) === JSON.stringify(b);

/** Which preset (if any) the current filters equal. */
export function presetOf(f: Filters): PresetId {
  // view toggles (hide non-matching, displacement layer) are not part of a preset, except the planner view's layer
  const key = (x: Filters) => JSON.stringify({ ...x, hideNonMatching: false, displacementLayer: x.displacement === "only" });
  return PRESETS.find((p) => key(p.filters) === key(f))?.id ?? "custom";
}
