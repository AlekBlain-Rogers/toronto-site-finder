import { create } from "zustand";
import { BASE_FILTERS, PRESETS, type Filters, type PresetId } from "./lib/filters";
import { decode, type Camera } from "./lib/url";
import type { NeighbourhoodProps, Quadrant, SiteCollection, SiteLayer, SiteProps } from "./lib/types";

export type ViewMode = "2d" | "3d";
export interface SiteRecord { props: SiteProps; center: [number, number]; file: SiteLayer }

const isPhone = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Initial state comes from the URL when a shared link is opened
const fromUrl = typeof window !== "undefined" ? decode(window.location.hash) : {};
const defaultFilters = (): Filters => {
  const p = PRESETS.find((x) => x.id === "shortlist")!;
  return { ...p.filters, layers: { ...p.filters.layers } };
};

interface AppState {
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
  legendOpen: boolean;
  toggleLegend: () => void;
  sheetOpen: boolean;
  setSheetOpen: (v: boolean) => void;
  reducedMotion: boolean;
  status: "loading" | "ready" | "error";
  error: string | null;
  setStatus: (s: AppState["status"], error?: string | null) => void;

  // data
  collections: Partial<Record<SiteLayer, SiteCollection>>;
  sites: Map<number, SiteRecord>;
  addCollection: (file: SiteLayer, fc: SiteCollection, centers: Map<number, [number, number]>) => void;
  neighbourhoods: Map<string, NeighbourhoodProps>;           // by name
  setNeighbourhoods: (m: Map<string, NeighbourhoodProps>) => void;
  quadrantOf: (name: string | null) => Quadrant | undefined;

  // filters and selection
  filters: Filters;
  setFilters: (f: Filters) => void;
  patchFilters: (p: Partial<Filters>) => void;
  applyPreset: (id: Exclude<PresetId, "custom">) => void;
  selected: number | null;
  select: (id: number | null, opts?: { fly?: boolean }) => void;
  flyRequest: number;                                          // bumps when the map should fly to the selection
  initialCamera: Camera | null;

  toast: string | null;
  showToast: (t: string) => void;
}

export const useApp = create<AppState>((set, get) => ({
  mode: fromUrl.mode ?? (isPhone() ? "2d" : "3d"),          // phones default to the faster flat map
  setMode: (mode) => set({ mode }),
  legendOpen: !isPhone(),
  toggleLegend: () => set((s) => ({ legendOpen: !s.legendOpen })),
  sheetOpen: fromUrl.selected != null,
  setSheetOpen: (sheetOpen) => set({ sheetOpen }),
  reducedMotion: prefersReducedMotion(),
  status: "loading",
  error: null,
  setStatus: (status, error = null) => set({ status, error }),

  collections: {},
  sites: new Map(),
  addCollection: (file, fc, centers) =>
    set((s) => {
      const sites = new Map(s.sites);
      fc.features.forEach((f) => sites.set(f.properties.id, { props: f.properties, center: centers.get(f.properties.id)!, file }));
      return { collections: { ...s.collections, [file]: fc }, sites };
    }),
  neighbourhoods: new Map(),
  setNeighbourhoods: (neighbourhoods) => set({ neighbourhoods }),
  quadrantOf: (name) => (name ? get().neighbourhoods.get(name)?.quadrant : undefined),

  filters: fromUrl.filters ?? defaultFilters(),
  setFilters: (filters) => set({ filters }),
  patchFilters: (p) => set((s) => ({ filters: { ...s.filters, ...p } })),
  applyPreset: (id) => {
    const p = PRESETS.find((x) => x.id === id) ?? PRESETS[0];
    set((s) => ({ filters: { ...p.filters, layers: { ...p.filters.layers }, hideNonMatching: s.filters.hideNonMatching } }));
  },
  selected: fromUrl.selected ?? null,
  select: (id, opts) =>
    set((s) => ({ selected: id, sheetOpen: id != null ? true : s.sheetOpen,
                  flyRequest: opts?.fly ? s.flyRequest + 1 : s.flyRequest })),
  flyRequest: fromUrl.selected != null && !fromUrl.camera ? 1 : 0,   // shared link without a camera: fly to the site
  initialCamera: fromUrl.camera ?? null,

  toast: null,
  showToast: (toast) => {
    set({ toast });
    window.setTimeout(() => get().toast === toast && set({ toast: null }), 2600);
  },
}));

export { BASE_FILTERS };
