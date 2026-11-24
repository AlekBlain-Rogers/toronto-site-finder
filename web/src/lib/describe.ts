// Plain-language text for the site card (template-based; no model output is invented here).
import type { Quadrant, SiteProps } from "./types";

export const fmtInt = (n: number) => Math.round(n).toLocaleString("en-CA");
export const fmtArea = (m2: number) => `${fmtInt(m2)} m²`;
export const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${fmtInt(m)} m`);
export const fmtPct = (p: number) => (p < 0.01 ? "top 0.01%" : p < 1 ? `top ${p.toFixed(2)}%` : `top ${p.toFixed(1)}%`);
export const storeys = (m: number) => Math.max(0, Math.floor(m / 3));

export const siteTitle = (p: SiteProps) => p.address ?? `Parcel ${p.id}, no street address`;

const QUADRANT_PHRASE: Record<Quadrant, string> = {
  "Undersupplied hotspot": "an undersupplied hotspot (many jobs per home, little new supply coming)",
  Competitive: "a competitive neighbourhood (high demand, but a large pipeline of new homes)",
  Quiet: "a quiet neighbourhood (lower demand, little supply coming)",
  Oversupplied: "a neighbourhood with lots of supply coming relative to demand",
};

const LAND_PHRASE: Record<string, string> = {
  private_market: "private-market lot (residential or mixed-use zoning)",
  institutional: "institutional or public parcel",
  zoning_unknown: "parcel outside Zoning By-law 569-2013",
  residential_unknown_zone: "parcel outside Zoning By-law 569-2013 with a registered rental apartment building",
  employment: "employment-land parcel",
};

/** Two or three sentences describing the property from its exported fields. */
export function describeSite(p: SiteProps, quadrant?: Quadrant): string {
  const where = p.neighbourhood ? ` in ${p.neighbourhood}` : "";
  const q = quadrant ? `, ${QUADRANT_PHRASE[quadrant]}` : "";
  const station = p.station_status === "open" ? "an open rapid-transit station" : "a station under construction or planned";
  const s1 = `A ${fmtArea(p.lot_area_m2)} ${LAND_PHRASE[p.land_type] ?? "parcel"}${where}${q}, ${fmtDist(p.dist_station_m)} from ${station}.`;

  let s2: string;
  if (p.built_far < 0.05) s2 = "The lot is vacant or has no mapped building.";
  else if (p.built_far < 1) s2 = `Existing buildings are modest for the lot (built FAR ${p.built_far.toFixed(2)}).`;
  else s2 = `It is already fairly built up (built FAR ${p.built_far.toFixed(1)}).`;

  let s3 = "";
  if (p.unused_height_m === null) s3 = " No height limit is mapped for this parcel, so the room to grow is unknown.";
  else if (p.unused_height_m >= 3)
    s3 = ` Current zoning allows about ${fmtInt(p.unused_height_m)} m (≈${storeys(p.unused_height_m)} storeys) more height than what stands today.`;
  else if (p.unused_height_m < 0) s3 = " The existing building is already taller than today's mapped height limit.";
  else s3 = " The existing building is close to today's mapped height limit.";

  const s4 = p.land_type === "zoning_unknown" || p.land_type === "residential_unknown_zone"
    ? " Its zoning must be verified before any assessment." : p.land_type === "institutional"
    ? " Institutional land usually means a partnership rather than a purchase." : "";
  return s1 + " " + s2 + s3 + s4;
}

/** "In a back-test, 8.7% of Top 1% sites received a development application within 4 years." */
export const hitRateSentence = (p: SiteProps) =>
  `In a back-test, ${(p.tier_hit_rate_2021 * 100).toFixed(p.tier_hit_rate_2021 < 0.01 ? 2 : 1)}% of ${p.tier} sites received a development application within 4 years.`;

export const priorText = (p: SiteProps) =>
  p.prior_ozsa_2016_2022 ? `${p.prior_ozsa_year ?? "2016–22"}${p.prior_ozsa_status ? ` · ${p.prior_ozsa_status}` : ""}` : "None 2016–22";

export const constructionText = (p: SiteProps) =>
  !p.recent_construction ? "No permits since 2016"
    : p.recent_construction_status?.startsWith("open") ? `Under construction / pending${p.recent_construction_year ? ` (${p.recent_construction_year})` : ""}`
    : `Likely built${p.recent_construction_year ? ` (${p.recent_construction_year})` : ""}`;

export const googleMapsUrl = (lat: number, lon: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
export const streetViewUrl = (lat: number, lon: number) =>
  `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lon}`;
