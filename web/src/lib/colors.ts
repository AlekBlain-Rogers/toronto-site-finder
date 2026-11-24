// "Night skyline" rank ramp: teal -> violet -> magenta -> pale pink (near-white only for the top 0.25%).
// Lightness rises monotonically from dim teal to near-white pink, so the order stays readable with
// red-green and blue-yellow colour-vision deficiencies (it never relies on hue alone); glow size and 3D height
// encode the same rank redundantly.
import type { ExpressionSpecification } from "maplibre-gl";

// [percentile, colour]; lower percentile = higher rank (0.01 = best 0.01%).
export const RAMP: [number, string][] = [
  [0.0, "#fff0fa"],  // very best: near-white pink (top 0.25% only)
  [0.25, "#ff9be0"],
  [0.6, "#f05bd0"],  // magenta
  [1.2, "#b072ff"],  // violet
  [2.5, "#6f7df2"],  // blue-violet
  [5.0, "#2fb3bd"],  // teal
  [25.0, "#17666e"], // dim teal (weaker sites in the institutional layer)
];

const ramp = (): ExpressionSpecification =>
  ["interpolate", ["linear"], ["get", "percentile"], ...RAMP.flatMap(([p, c]) => [p, c])] as unknown as ExpressionSpecification;

/** MapLibre colour expression on the `percentile` property. */
export const percentileColor: ExpressionSpecification = ramp();

/** 0..1 "strength" used for glow size: 1 at the very top, ~0.15 at 5%. */
export const strength: ExpressionSpecification = [
  "interpolate", ["linear"], ["get", "percentile"], 0, 1, 0.25, 0.85, 1, 0.6, 2.5, 0.35, 5, 0.15, 25, 0.05,
] as unknown as ExpressionSpecification;

/** Tower height (m) for 3D on a square-root-like curve: ~760 m at the top, ~450 m at 1%, ~60 m at 5%. */
export const towerHeight: ExpressionSpecification = [
  "interpolate", ["linear"], ["get", "percentile"], 0, 760, 0.25, 640, 1, 450, 2.5, 270, 5, 60, 25, 25,
] as unknown as ExpressionSpecification;

/** CSS gradient for the legend (best on the left). Positions follow the 0..5% tick marks. */
export const legendGradient = `linear-gradient(90deg, #fff0fa 0%, #ff9be0 9%, #f05bd0 20%, #b072ff 38%, #6f7df2 65%, #2fb3bd 100%)`;

export const QUADRANT_COLORS: Record<string, string> = {
  "Undersupplied hotspot": "#ff6b8a",
  Competitive: "#ffb347",
  Quiet: "#8a94a6",
  Oversupplied: "#5aa9ff",
};

export const CONTEXT_COLOR = "#56617a"; // non-matching sites (faint context points)
export const SELECT_COLOR = "#ffffff";
export const WARN_COLOR = "#ffb347";
