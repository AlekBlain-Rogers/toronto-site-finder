// Lazy loading of the site layers into the store (each file is fetched at most once).
import { centroid, DATA_URL } from "./data";
import { useApp } from "../store";
import type { NeighbourhoodCollection, NeighbourhoodProps, SiteCollection, SiteLayer } from "./types";

const pending = new Map<SiteLayer, Promise<void>>();

export function ensureLayer(file: SiteLayer): Promise<void> {
  if (useApp.getState().collections[file]) return Promise.resolve();
  if (!pending.has(file)) {
    pending.set(file, (async () => {
      const r = await fetch(`${DATA_URL}${file}.geojson`);
      if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
      const fc = (await r.json()) as SiteCollection;
      const centers = new Map<number, [number, number]>();
      fc.features.forEach((f) => {
        f.id = f.properties.id;
        centers.set(f.properties.id, centroid(f) as [number, number]);
      });
      useApp.getState().addCollection(file, fc, centers);
    })());
  }
  return pending.get(file)!;
}

export async function loadNeighbourhoods(): Promise<NeighbourhoodCollection> {
  const r = await fetch(`${DATA_URL}neighbourhoods_2025.geojson`);
  if (!r.ok) throw new Error(`neighbourhoods: HTTP ${r.status}`);
  const fc = (await r.json()) as NeighbourhoodCollection;
  useApp.getState().setNeighbourhoods(new Map<string, NeighbourhoodProps>(fc.features.map((f) => [f.properties.name, f.properties])), fc);
  return fc;
}

export interface SearchRecord {
  id: number; address: string | null; neighbourhood: string | null; lat: number; lon: number;
  tier: string; percentile: number; shortlist: boolean; recent_construction: boolean; land_type: string; file: SiteLayer;
}
let searchIndex: Promise<SearchRecord[]> | null = null;
export const loadSearchIndex = () =>
  (searchIndex ??= fetch(`${DATA_URL}search_index.json`).then((r) => r.json() as Promise<SearchRecord[]>));
