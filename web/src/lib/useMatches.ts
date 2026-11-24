import { useMemo } from "react";
import { layerOn, matches, PRESETS, type Filters } from "./filters";
import { useApp, type SiteRecord } from "../store";
import type { NeighbourhoodProps } from "./types";

function count(sites: Map<number, SiteRecord>, f: Filters, nb: Map<string, NeighbourhoodProps>) {
  const q = (n: string | null) => (n ? nb.get(n)?.quadrant : undefined);
  const matched = new Set<number>();
  let onLayer = 0;
  for (const [id, r] of sites) {
    if (!layerOn(r.file, f)) continue;
    onLayer++;
    if (matches(r.props, f, q)) matched.add(id);
  }
  return { matched, onLayer };
}

/** Ids of sites matching the current filters (only among layers that are switched on). */
export function useMatches() {
  const sites = useApp((s) => s.sites);
  const filters = useApp((s) => s.filters);
  const nb = useApp((s) => s.neighbourhoods);
  return useMemo(() => count(sites, filters, nb), [sites, filters, nb]);
}

/** Live result count for every preset (over the data loaded so far). */
export function usePresetCounts() {
  const sites = useApp((s) => s.sites);
  const nb = useApp((s) => s.neighbourhoods);
  return useMemo(() => Object.fromEntries(PRESETS.map((p) => [p.id, count(sites, p.filters, nb).matched.size])), [sites, nb]);
}
