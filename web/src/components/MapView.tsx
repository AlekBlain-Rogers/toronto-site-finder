import { useEffect, useRef } from "react";
import maplibregl, { Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { loadNeighbourhoods, loadTopSites, toPoints, toTowers } from "../lib/data";
import { percentileColor, strength, towerHeight } from "../lib/colors";
import { useApp, type ViewMode } from "../store";

const BASEMAP = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
// City of Toronto extent (W, S, E, N) used to frame every screen size
const TORONTO_BOUNDS: [[number, number], [number, number]] = [[-79.64, 43.58], [-79.115, 43.856]];
const VIEW_3D = { pitch: 58, bearing: -24 };
const PHONE = () => window.matchMedia("(max-width: 767px)").matches;
const WIDE = () => window.matchMedia("(min-width: 1024px)").matches;
// Frame the city inside the part of the map that panels do not cover (laptop side panel, phone sheet)
const fitPadding = () => ({ top: 90, bottom: PHONE() ? 110 : 30, left: WIDE() ? 400 : 30, right: 30 });
// Glow markers at city zoom, real parcel shapes when zoomed in
const DETAIL_ZOOM = 14;

const LAYERS_2D = ["site-glow", "site-core", "site-fill", "site-outline"];
const LAYERS_3D = ["site-towers", "site-extrusion"];

/** Flat camera that fits the whole city in the uncovered part of the map. */
function cityCamera(map: MLMap) {
  const c = map.cameraForBounds(TORONTO_BOUNDS, { padding: fitPadding() });
  return { zoom: c?.zoom ?? 10, center: c?.center ?? [-79.385, 43.705] };
}

function applyMode(map: MLMap, mode: ViewMode, animate: boolean) {
  LAYERS_2D.forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", mode === "2d" ? "visible" : "none"));
  LAYERS_3D.forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", mode === "3d" ? "visible" : "none"));
  // the glow halo also reads well under the 3D towers at city zoom
  if (map.getLayer("site-glow")) map.setLayoutProperty("site-glow", "visibility", "visible");
  // A tilted camera shows the horizon, so at city scale 3D zooms in ~0.7 levels and centres a little south
  // to keep Toronto filling the screen; a user who has already zoomed in keeps their view.
  const city = cityCamera(map);
  const atCityScale = map.getZoom() < city.zoom + 1.0;
  const portrait = map.getContainer().clientHeight > map.getContainer().clientWidth;
  const target = mode === "3d"
    ? { ...VIEW_3D, ...(atCityScale ? { zoom: city.zoom + (portrait ? 0.9 : 0.6), center: city.center } : {}) }
    : { pitch: 0, bearing: 0, ...(atCityScale ? city : {}) };
  if (animate) map.easeTo({ ...target, duration: 1100 });
  else map.jumpTo(target);
}

export default function MapView() {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const mode = useApp((s) => s.mode);
  const reducedMotion = useApp((s) => s.reducedMotion);
  const setStatus = useApp((s) => s.setStatus);
  const setCounts = useApp((s) => s.setCounts);

  useEffect(() => {
    if (!container.current) return;
    const phone = PHONE();
    const map = new maplibregl.Map({
      container: container.current,
      style: BASEMAP,
      bounds: TORONTO_BOUNDS,
      fitBoundsOptions: { padding: fitPadding() },
      maxPitch: 75,
      attributionControl: false,
      fadeDuration: reducedMotion ? 0 : 300,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.AttributionControl({
      compact: true,
      customAttribution: 'Data: <a href="https://open.toronto.ca/" target="_blank" rel="noopener">City of Toronto Open Data</a> (OGL – Toronto), TRCA',
    }), "bottom-right");
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), phone ? "bottom-right" : "top-right");
    map.dragRotate.enable();
    map.touchZoomRotate.enableRotation();

    map.on("load", async () => {
      try {
        const [sites, nbhd] = await Promise.all([loadTopSites(), loadNeighbourhoods()]);
        // fix TS-level ids so feature-state works later (highlight / selection)
        sites.features.forEach((f) => (f.id = f.properties.id));
        map.addSource("nbhd", { type: "geojson", data: nbhd, promoteId: "id" });
        map.addSource("sites", { type: "geojson", data: sites, promoteId: "id" });
        map.addSource("site-points", { type: "geojson", data: toPoints(sites), promoteId: "id" });
        map.addSource("site-towers", { type: "geojson", data: toTowers(sites), promoteId: "id" });

        // first symbol layer of the basemap: our data goes below the labels
        const firstSymbol = map.getStyle().layers.find((l) => l.type === "symbol")?.id;

        map.addLayer({ id: "nbhd-line", type: "line", source: "nbhd",
          paint: { "line-color": "#5b6b8c", "line-opacity": 0.35, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.4, 14, 1.2] } }, firstSymbol);

        // --- 2D: soft glow halo + bright core at city zoom, parcel shapes when zoomed in
        map.addLayer({ id: "site-glow", type: "circle", source: "site-points", maxzoom: DETAIL_ZOOM + 1,
          paint: {
            "circle-color": percentileColor,
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, ["*", 9, strength], 13, ["*", 22, strength], 15, ["*", 30, strength]],
            "circle-blur": 1,
            "circle-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0.55, DETAIL_ZOOM, 0.45, DETAIL_ZOOM + 1, 0],
          } }, firstSymbol);
        map.addLayer({ id: "site-core", type: "circle", source: "site-points", maxzoom: DETAIL_ZOOM,
          paint: {
            "circle-color": percentileColor,
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, ["+", 1.2, ["*", 2.2, strength]], 13, ["+", 2.5, ["*", 4, strength]]],
            "circle-opacity": 0.95,
          } }, firstSymbol);
        map.addLayer({ id: "site-fill", type: "fill", source: "sites", minzoom: DETAIL_ZOOM - 1,
          paint: { "fill-color": percentileColor, "fill-opacity": ["interpolate", ["linear"], ["zoom"], DETAIL_ZOOM - 1, 0, DETAIL_ZOOM, 0.55] } }, firstSymbol);
        map.addLayer({ id: "site-outline", type: "line", source: "sites", minzoom: DETAIL_ZOOM - 1,
          paint: { "line-color": percentileColor, "line-width": 1.6, "line-blur": 0.6,
                   "line-opacity": ["interpolate", ["linear"], ["zoom"], DETAIL_ZOOM - 1, 0, DETAIL_ZOOM, 0.95] } }, firstSymbol);

        // --- 3D: exaggerated towers (square footprints at city zoom, true parcels when zoomed in)
        map.addLayer({ id: "site-towers", type: "fill-extrusion", source: "site-towers", maxzoom: DETAIL_ZOOM,
          paint: { "fill-extrusion-color": percentileColor, "fill-extrusion-height": towerHeight,
                   "fill-extrusion-opacity": 0.88, "fill-extrusion-vertical-gradient": true } });
        map.addLayer({ id: "site-extrusion", type: "fill-extrusion", source: "sites", minzoom: DETAIL_ZOOM,
          paint: { "fill-extrusion-color": percentileColor,
                   "fill-extrusion-height": ["*", 0.35, towerHeight],
                   "fill-extrusion-opacity": 0.85, "fill-extrusion-vertical-gradient": true } });

        applyMode(map, useApp.getState().mode, false);
        setCounts({ sites: sites.features.length, shortlist: sites.features.filter((f) => f.properties.shortlist).length });
        setStatus("ready");
        map.once("idle", () => ((window as unknown as { __mapReady: boolean }).__mapReady = true));
      } catch (e) {
        setStatus("error", e instanceof Error ? e.message : String(e));
      }
    });
    map.on("error", (e) => {
      // basemap tile hiccups are non-fatal; only report style failures
      if (String(e?.error?.message ?? "").includes("style")) setStatus("error", "Basemap could not be loaded.");
    });
    return () => map.remove();
  }, [reducedMotion, setCounts, setStatus]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && map.isStyleLoaded() && map.getLayer("site-glow")) applyMode(map, mode, !reducedMotion);
  }, [mode, reducedMotion]);

  // MapLibre sets `position: relative` on its container, so the full-screen box is a wrapper
  return (
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full" role="application" aria-label="Map of Toronto opportunity sites" />
    </div>
  );
}
