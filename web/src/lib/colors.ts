// "Night skyline" percentile ramp: teal -> violet -> magenta -> pale pink.
// Lightness rises monotonically from dim teal to near-white pink, so the order stays readable with
// red-green and blue-yellow colour-vision deficiencies (it never relies on hue alone); brightness, glow
// size and 3D height encode the same percentile redundantly.
import type { ExpressionSpecification } from "maplibre-gl";

// [percentile, colour]; lower percentile = stronger model signal (0.01 = best 0.01%).
export const RAMP: [number, string][] = [
  [0.0, "#ffe3f6"], // best: almost white pink
  [0.1, "#ff8fd8"],
  [0.5, "#f05bd0"], // magenta
  [1.0, "#b072ff"], // violet
  [2.5, "#6f7df2"], // blue-violet
  [5.0, "#2fb3bd"], // teal
  [25.0, "#17666e"], // dim teal (weaker sites in other layers)
];

/** MapLibre colour expression on the `percentile` property. */
export const percentileColor: ExpressionSpecification = [
  "interpolate", ["linear"], ["get", "percentile"],
  ...RAMP.flatMap(([p, c]) => [p, c]),
] as unknown as ExpressionSpecification;

/** 0..1 "strength" used for glow size / opacity: 1 at the very top, ~0.1 at 5%. */
export const strength: ExpressionSpecification = [
  "interpolate", ["linear"], ["get", "percentile"], 0, 1, 0.5, 0.8, 1, 0.6, 2.5, 0.35, 5, 0.15, 25, 0.05,
] as unknown as ExpressionSpecification;

/** Exaggerated tower height (m) for 3D: top sites stand far above the rest. */
export const towerHeight: ExpressionSpecification = [
  "interpolate", ["exponential", 1.6], ["get", "percentile"], 0, 1400, 0.25, 900, 1, 450, 2.5, 160, 5, 60, 25, 25,
] as unknown as ExpressionSpecification;

/** CSS gradient for the legend (best on the left). */
export const legendGradient = `linear-gradient(90deg, ${RAMP.slice(0, 6)
  .map(([, c], i) => `${c} ${(i / 5) * 100}%`)
  .join(", ")})`;

export const QUADRANT_COLORS: Record<string, string> = {
  "Undersupplied hotspot": "#ff6b8a",
  Competitive: "#ffb347",
  Quiet: "#8a94a6",
  Oversupplied: "#5aa9ff",
};
