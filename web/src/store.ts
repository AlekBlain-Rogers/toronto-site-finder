import { create } from "zustand";

export type ViewMode = "2d" | "3d";

const isPhone = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
  counts: { sites: number; shortlist: number };
  setCounts: (c: AppState["counts"]) => void;
}

export const useApp = create<AppState>((set) => ({
  mode: isPhone() ? "2d" : "3d",          // phones default to the faster flat map
  setMode: (mode) => set({ mode }),
  legendOpen: !isPhone(),
  toggleLegend: () => set((s) => ({ legendOpen: !s.legendOpen })),
  sheetOpen: false,
  setSheetOpen: (sheetOpen) => set({ sheetOpen }),
  reducedMotion: prefersReducedMotion(),
  status: "loading",
  error: null,
  setStatus: (status, error = null) => set({ status, error }),
  counts: { sites: 0, shortlist: 0 },
  setCounts: (counts) => set({ counts }),
}));
