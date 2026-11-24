import { create } from "zustand";
import { PRESETS, type Filters, type PresetId } from "./lib/filters";
import { decode, type Camera } from "./lib/url";
import type { NeighbourhoodCollection, NeighbourhoodProps, Quadrant, SiteCollection, SiteLayer, SiteProps } from "./lib/types";

export type ViewMode = "2d" | "3d";
export type SheetSnap = "peek" | "half" | "full";
export type SheetTab = "filters" | "list" | "site";
export type PanelTab = "filters" | "list" | "nbhd";
export type SortKey = "rank" | "lot" | "station" | "nbhd";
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
  reducedMotion: boolean;
  status: "loading" | "ready" | "error";
  error: string | null;
  setStatus: (s: AppState["status"], error?: string | null) => void;

  // layout
  sheetSnap: SheetSnap;                    // phone / tablet bottom sheet
  setSheetSnap: (s: SheetSnap) => void;
  sheetTab: SheetTab;
  prevTab: Exclude<SheetTab, "site">;      // where closing the card returns to
  setSheetTab: (t: SheetTab) => void;
  panelTab: PanelTab;                      // laptop left panel
  setPanelTab: (t: PanelTab) => void;
  aboutOpen: boolean;
  setAboutOpen: (v: boolean) => void;

  // data
  collections: Partial<Record<SiteLayer, SiteCollection>>;
  sites: Map<number, SiteRecord>;
  addCollection: (file: SiteLayer, fc: SiteCollection, centers: Map<number, [number, number]>) => void;
  neighbourhoods: Map<string, NeighbourhoodProps>;           // by name
  nbhdCollection: NeighbourhoodCollection | null;
  setNeighbourhoods: (m: Map<string, NeighbourhoodProps>, fc: NeighbourhoodCollection) => void;
  quadrantOf: (name: string | null) => Quadrant | undefined;

  // filters, list, selection
  filters: Filters;
  setFilters: (f: Filters) => void;
  patchFilters: (p: Partial<Filters>) => void;
  applyPreset: (id: Exclude<PresetId, "custom">) => void;
  sortKey: SortKey;
  setSortKey: (k: SortKey) => void;
  selected: number | null;
  select: (id: number | null, opts?: { fly?: boolean }) => void;
  flyRequest: number;                                          // bumps when the map should fly to the selection
  hovered: number | null;                                      // linked hover (list <-> map)
  hoverSource: "list" | "map" | null;
  setHovered: (id: number | null, source: "list" | "map") => void;
  selectedNbhd: number | null;                                 // linked neighbourhood (chart <-> map)
  hoveredNbhd: number | null;
  nbhdFlyRequest: number;
  selectNbhd: (id: number | null, opts?: { fly?: boolean }) => void;
  setHoveredNbhd: (id: number | null) => void;
  initialCamera: Camera | null;

  toast: string | null;
  showToast: (t: string) => void;
}

export const useApp = create<AppState>((set, get) => ({
  mode: fromUrl.mode ?? (isPhone() ? "2d" : "3d"),          // phones default to the faster flat map
  setMode: (mode) => set({ mode }),
  legendOpen: !isPhone(),
  toggleLegend: () => set((s) => ({ legendOpen: !s.legendOpen })),
  reducedMotion: prefersReducedMotion(),
  status: "loading",
  error: null,
  setStatus: (status, error = null) => set({ status, error }),

  sheetSnap: fromUrl.selected != null ? "half" : "peek",
  setSheetSnap: (sheetSnap) => set({ sheetSnap }),
  sheetTab: fromUrl.selected != null ? "site" : "filters",
  prevTab: "filters",
  setSheetTab: (t) => set((s) => ({ sheetTab: t, prevTab: t !== "site" ? t : s.prevTab,
                                    sheetSnap: s.sheetSnap === "peek" ? "half" : s.sheetSnap })),
  panelTab: "filters",
  setPanelTab: (panelTab) => set({ panelTab }),
  aboutOpen: false,
  setAboutOpen: (aboutOpen) => set({ aboutOpen }),

  collections: {},
  sites: new Map(),
  addCollection: (file, fc, centers) =>
    set((s) => {
      const sites = new Map(s.sites);
      fc.features.forEach((f) => sites.set(f.properties.id, { props: f.properties, center: centers.get(f.properties.id)!, file }));
      return { collections: { ...s.collections, [file]: fc }, sites };
    }),
  neighbourhoods: new Map(),
  nbhdCollection: null,
  setNeighbourhoods: (neighbourhoods, nbhdCollection) => set({ neighbourhoods, nbhdCollection }),
  quadrantOf: (name) => (name ? get().neighbourhoods.get(name)?.quadrant : undefined),

  filters: fromUrl.filters ?? defaultFilters(),
  setFilters: (filters) => set({ filters }),
  patchFilters: (p) => set((s) => ({ filters: { ...s.filters, ...p } })),
  applyPreset: (id) => {
    const p = PRESETS.find((x) => x.id === id) ?? PRESETS[0];
    set((s) => ({ filters: { ...p.filters, layers: { ...p.filters.layers }, hideNonMatching: s.filters.hideNonMatching } }));
  },
  sortKey: "rank",
  setSortKey: (sortKey) => set({ sortKey }),
  selected: fromUrl.selected ?? null,
  // selecting opens the Site tab (and at least the half sheet); closing returns to the previous tab
  select: (id, opts) =>
    set((s) => id != null
      ? { selected: id, sheetTab: "site", prevTab: s.sheetTab !== "site" ? s.sheetTab : s.prevTab,
          sheetSnap: s.sheetSnap === "peek" ? "half" : s.sheetSnap, flyRequest: opts?.fly ? s.flyRequest + 1 : s.flyRequest }
      : { selected: null, sheetTab: s.sheetTab === "site" ? s.prevTab : s.sheetTab }),
  flyRequest: fromUrl.selected != null && !fromUrl.camera ? 1 : 0,   // shared link without a camera: fly to the site
  hovered: null,
  hoverSource: null,
  setHovered: (hovered, source) => set({ hovered, hoverSource: hovered == null ? null : source }),
  selectedNbhd: null,
  hoveredNbhd: null,
  nbhdFlyRequest: 0,
  selectNbhd: (id, opts) => set((s) => ({ selectedNbhd: id, nbhdFlyRequest: opts?.fly ? s.nbhdFlyRequest + 1 : s.nbhdFlyRequest })),
  setHoveredNbhd: (hoveredNbhd) => set({ hoveredNbhd }),
  initialCamera: fromUrl.camera ?? null,

  toast: null,
  showToast: (toast) => {
    set({ toast });
    window.setTimeout(() => get().toast === toast && set({ toast: null }), 2600);
  },
}));
