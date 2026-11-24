// Field names follow web/public/data/DATA_CONTRACT.md exactly (backend v1.1).
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";

export type Tier = "Top 1%" | "1-5%" | "5-10%" | "10-25%" | "Rest";
export type LandType = "private_market" | "institutional" | "zoning_unknown" | "residential_unknown_zone" | "employment";
export type Quadrant = "Undersupplied hotspot" | "Competitive" | "Quiet" | "Oversupplied";

export interface SiteProps {
  id: number;
  address: string | null;
  neighbourhood: string | null;
  rank: number;
  percentile: number;
  tier: Tier;
  tier_hit_rate_2021: number;
  reason_1: string | null;
  reason_2: string | null;
  reason_3: string | null;
  land_type: LandType;
  land_type_label: string;
  shortlist: boolean;
  shortlist_rank: number | null;
  soft_site: boolean;
  soft_site_3: boolean;
  unused_height_m: number | null;
  built_far: number;
  displacement_flag: boolean;
  rental_units: number;
  recent_construction: boolean;
  recent_construction_year: number | null;
  recent_construction_status: string | null;
  prior_ozsa_2016_2022: boolean;
  prior_ozsa_year: number | null;
  prior_ozsa_status: string | null;
  new_footprint_since_2016: boolean;
  lot_area_m2: number;
  dist_station_m: number;
  station_status: "open" | "under construction / planned";
}

export interface NeighbourhoodProps {
  id: number;
  name: string;
  homes_now: number;
  jobs_5km: number;
  demand: number;
  pipeline_units: number;
  supply_coming: number;
  quadrant: Quadrant;
  top1_opportunity: number;
  top1_private_market: number;
  shortlist_count: number;
  mean_percentile: number;
  renter_share: number;
  median_hh_income_2020: number;
}

export type SiteFeature = Feature<Polygon | MultiPolygon, SiteProps>;
export type SiteCollection = FeatureCollection<Polygon | MultiPolygon, SiteProps>;
export type NeighbourhoodCollection = FeatureCollection<Polygon | MultiPolygon, NeighbourhoodProps>;

/** Which exported file a site came from (one map layer each). */
export type SiteLayer = "top_sites_2025" | "institutional_sites_2025" | "zoning_unknown_sites_2025";
