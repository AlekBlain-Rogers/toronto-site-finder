// Loads the static files in public/data (backend outputs; never modified here).
import type { Feature, FeatureCollection, Point, Polygon, Position } from "geojson";
import type { NeighbourhoodCollection, SiteCollection, SiteFeature, SiteProps } from "./types";

export const DATA_URL = `${import.meta.env.BASE_URL}data/`;

async function getJSON<T>(name: string): Promise<T> {
  const r = await fetch(DATA_URL + name);
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

export const loadTopSites = () => getJSON<SiteCollection>("top_sites_2025.geojson");
export const loadNeighbourhoods = () => getJSON<NeighbourhoodCollection>("neighbourhoods_2025.geojson");
export const loadModelSummary = () => getJSON<Record<string, unknown>>("model_summary.json");

/** Area-weighted centroid of the largest ring of a (Multi)Polygon (good enough for labels / markers). */
export function centroid(f: SiteFeature): Position {
  const g = f.geometry;
  const rings: Position[][] = g.type === "Polygon" ? [g.coordinates[0]] : g.coordinates.map((p) => p[0]);
  let best: Position = rings[0][0];
  let bestA = -1;
  for (const ring of rings) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x0, y0] = ring[j], [x1, y1] = ring[i];
      const cr = x0 * y1 - x1 * y0;
      a += cr; cx += (x0 + x1) * cr; cy += (y0 + y1) * cr;
    }
    if (Math.abs(a) > bestA && a !== 0) { bestA = Math.abs(a); best = [cx / (3 * a), cy / (3 * a)]; }
  }
  return best;
}

/** Point per site (glow markers at city zoom). */
export function toPoints(fc: SiteCollection): FeatureCollection<Point, SiteProps> {
  return {
    type: "FeatureCollection",
    features: fc.features.map((f) => ({ type: "Feature", id: f.properties.id, properties: f.properties,
                                        geometry: { type: "Point", coordinates: centroid(f) } })),
  };
}

/** Square "tower footprint" around each centroid so 3D towers stay visible at city zoom. */
export function toTowers(fc: SiteCollection, sideM = 90): FeatureCollection<Polygon, SiteProps> {
  const feats: Feature<Polygon, SiteProps>[] = fc.features.map((f) => {
    const [lon, lat] = centroid(f);
    const dLat = sideM / 2 / 111_320;
    const dLon = sideM / 2 / (111_320 * Math.cos((lat * Math.PI) / 180));
    return { type: "Feature", id: f.properties.id, properties: f.properties,
             geometry: { type: "Polygon", coordinates: [[[lon - dLon, lat - dLat], [lon + dLon, lat - dLat],
               [lon + dLon, lat + dLat], [lon - dLon, lat + dLat], [lon - dLon, lat - dLat]]] } };
  });
  return { type: "FeatureCollection", features: feats };
}
