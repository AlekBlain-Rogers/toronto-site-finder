import { useEffect, useRef } from "react";
import maplibregl, { Map as MLMap, type ExpressionSpecification, type GeoJSONSource, type MapGeoJSONFeature } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Point, Polygon } from "geojson";
import { CONTEXT_COLOR, percentileColor, SELECT_COLOR, strength, towerHeight } from "../lib/colors";
import { layerOn } from "../lib/filters";
import { ensureLayer, loadNeighbourhoods } from "../lib/loaders";
import { registerMap, writeUrlSoon } from "../lib/urlSync";
import { useMatches } from "../lib/useMatches";
import type { SiteProps } from "../lib/types";
import { useApp, type SiteRecord, type ViewMode } from "../store";

const BASEMAP = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
const TORONTO_BOUNDS: [[number, number], [number, number]] = [[-79.64, 43.58], [-79.115, 43.856]];
const VIEW_3D = { pitch: 58, bearing: -24 };
const PHONE = () => window.matchMedia("(max-width: 767px)").matches;
const WIDE = () => window.matchMedia("(min-width: 1024px)").matches;
const fitPadding = () => (PHONE() ? { top: 80, bottom: 90, left: 6, right: 6 }
                                  : { top: 90, bottom: 30, left: WIDE() ? 400 : 30, right: 30 });
const DETAIL_ZOOM = 14;                                     // glow points below, parcel shapes above
const SOURCES = ["sites", "site-points", "site-towers"];

// feature-state "m": 2 = matches the filters, 1 = context (faint), 0 = hidden
const M = ["coalesce", ["feature-state", "m"], 2] as unknown as ExpressionSpecification;
const SEL = ["boolean", ["feature-state", "sel"], false] as unknown as ExpressionSpecification;
const byM = (match: unknown, context: unknown, hidden: unknown = 0) =>
  ["case", ["==", M, 2], match, ["==", M, 1], context, hidden] as unknown as ExpressionSpecification;
const colorByM = byM(percentileColor, CONTEXT_COLOR, CONTEXT_COLOR);
const LAYERS_2D = ["site-core", "site-fill", "site-outline", "sel-ring", "sel-outline"];
const LAYERS_3D = ["site-towers", "site-extrusion", "sel-tower", "sel-extrusion"];
const SITE_LAYERS = ["site-core", "site-fill", "site-towers", "site-extrusion"];

/** Paint that depends on mode (glow is subtler in 3D) and on whether a site is selected (dim the rest). */
function applyPaint(map: MLMap, mode: ViewMode, dim: boolean) {
  const k = dim ? 0.45 : 1;
  const glow = mode === "3d" ? 0.12 : 0.28;
  // the selected site keeps full strength; everything else dims while a site is selected
  const keep = (v: number) => ["case", SEL, v, v * k];
  map.setPaintProperty("site-glow", "circle-opacity", byM(keep(glow), 0));
  map.setPaintProperty("site-core", "circle-opacity", byM(keep(0.95), 0.4 * k));
  map.setPaintProperty("site-fill", "fill-opacity", byM(keep(0.5), ["case", SEL, 0.5, 0.07]));
  map.setPaintProperty("site-outline", "line-opacity", byM(keep(0.95), 0.2));
  map.setPaintProperty("site-towers", "fill-extrusion-opacity", dim ? 0.45 : 0.9);
  map.setPaintProperty("site-extrusion", "fill-extrusion-opacity", dim ? 0.45 : 0.88);
}

function cityCamera(map: MLMap) {
  const c = map.cameraForBounds(TORONTO_BOUNDS, { padding: fitPadding() });
  return { zoom: c?.zoom ?? 10, center: (c?.center ?? [-79.385, 43.705]) as maplibregl.LngLatLike };
}

function applyMode(map: MLMap, mode: ViewMode, animate: boolean, moveCamera = true) {
  LAYERS_2D.forEach((id) => map.setLayoutProperty(id, "visibility", mode === "2d" ? "visible" : "none"));
  LAYERS_3D.forEach((id) => map.setLayoutProperty(id, "visibility", mode === "3d" ? "visible" : "none"));
  applyPaint(map, mode, useApp.getState().selected != null);
  if (!moveCamera) return;
  // A tilted camera shows the horizon, so at city scale 3D frames closer (phones: Downtown + Midtown).
  const city = cityCamera(map);
  const atCityScale = map.getZoom() < city.zoom + 1.0;
  const portrait = map.getContainer().clientHeight > map.getContainer().clientWidth;
  let target: maplibregl.CameraOptions;
  if (mode === "3d")
    target = { ...VIEW_3D, ...(atCityScale ? (PHONE() ? { zoom: 12.1, center: [-79.392, 43.672] as [number, number] }
                                                     : { zoom: city.zoom + (portrait ? 0.9 : 0.6), center: city.center }) : {}) };
  else target = { pitch: 0, bearing: 0, ...(atCityScale ? city : {}) };
  if (animate) map.easeTo({ ...target, duration: 1100 });
  else map.jumpTo(target);
}

/** Combine every loaded layer into the three map sources (polygons, centre points, tower squares). */
function buildSources(sites: Map<number, SiteRecord>, collections: ReturnType<typeof useApp.getState>["collections"]) {
  const polys = Object.values(collections).flatMap((fc) => fc!.features);
  const points: FeatureCollection<Point, SiteProps> = { type: "FeatureCollection", features: [] };
  const towers: FeatureCollection<Polygon, SiteProps> = { type: "FeatureCollection", features: [] };
  for (const [id, r] of sites) {
    const [lon, lat] = r.center;
    points.features.push({ type: "Feature", id, properties: r.props, geometry: { type: "Point", coordinates: [lon, lat] } });
    const dLat = 45 / 111_320, dLon = 45 / (111_320 * Math.cos((lat * Math.PI) / 180));
    towers.features.push({ type: "Feature", id, properties: r.props, geometry: { type: "Polygon", coordinates: [[
      [lon - dLon, lat - dLat], [lon + dLon, lat - dLat], [lon + dLon, lat + dLat], [lon - dLon, lat + dLat], [lon - dLon, lat - dLat]]] } });
  }
  return { polys: { type: "FeatureCollection", features: polys } as FeatureCollection, points, towers };
}

export default function MapView() {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const prevSel = useRef<number | null>(null);
  const handledFly = useRef(0);
  const mode = useApp((s) => s.mode);
  const reducedMotion = useApp((s) => s.reducedMotion);
  const sites = useApp((s) => s.sites);
  const collections = useApp((s) => s.collections);
  const filters = useApp((s) => s.filters);
  const selected = useApp((s) => s.selected);
  const flyRequest = useApp((s) => s.flyRequest);
  const status = useApp((s) => s.status);
  const ready = status === "ready";
  const { matched } = useMatches();

  // ---------------------------------------------------------------- create the map once
  useEffect(() => {
    if (!container.current) return;
    const st = useApp.getState();
    const cam = st.initialCamera;
    const map = new maplibregl.Map({
      container: container.current,
      style: BASEMAP,
      ...(cam ? { center: [cam.lng, cam.lat] as [number, number], zoom: cam.zoom, pitch: cam.pitch, bearing: cam.bearing }
              : { bounds: TORONTO_BOUNDS, fitBoundsOptions: { padding: fitPadding() } }),
      maxPitch: 75,
      attributionControl: false,
      fadeDuration: st.reducedMotion ? 0 : 300,
    });
    mapRef.current = map;
    registerMap(map);
    map.addControl(new maplibregl.AttributionControl({
      compact: true,
      customAttribution: 'Data: <a href="https://open.toronto.ca/" target="_blank" rel="noopener">City of Toronto Open Data</a> (OGL – Toronto), TRCA',
    }), "bottom-right");
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), PHONE() ? "bottom-right" : "top-right");

    map.on("load", async () => {
      try {
        const [nbhd] = await Promise.all([loadNeighbourhoods(), ensureLayer("top_sites_2025")]);
        const firstSymbol = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
        const s = useApp.getState();
        const src = buildSources(s.sites, s.collections);
        map.addSource("nbhd", { type: "geojson", data: nbhd, promoteId: "id" });
        map.addSource("sites", { type: "geojson", data: src.polys, promoteId: "id" });
        map.addSource("site-points", { type: "geojson", data: src.points, promoteId: "id" });
        map.addSource("site-towers", { type: "geojson", data: src.towers, promoteId: "id" });

        map.addLayer({ id: "nbhd-line", type: "line", source: "nbhd",
          paint: { "line-color": "#5b6b8c", "line-opacity": 0.35, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.4, 14, 1.2] } }, firstSymbol);
        // 2D: subtle halo + bright core at city zoom; parcel shapes when zoomed in
        map.addLayer({ id: "site-glow", type: "circle", source: "site-points", maxzoom: DETAIL_ZOOM + 1, paint: {
          "circle-color": percentileColor, "circle-blur": 0.8,
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, ["*", 6, strength], 13, ["*", 15, strength], 15, ["*", 22, strength]] } }, firstSymbol);
        map.addLayer({ id: "site-core", type: "circle", source: "site-points", maxzoom: DETAIL_ZOOM, paint: {
          "circle-color": colorByM,
          // only one zoom interpolation is allowed per expression, so the match/context split sits inside each stop
          "circle-radius": ["interpolate", ["linear"], ["zoom"],
                            9, byM(["+", 1.1, ["*", 2, strength]], 0.8), 13, byM(["+", 2.4, ["*", 3.6, strength]], 1.6)],
          "circle-stroke-width": ["case", SEL, 2, 0], "circle-stroke-color": SELECT_COLOR } }, firstSymbol);
        map.addLayer({ id: "site-fill", type: "fill", source: "sites", minzoom: DETAIL_ZOOM - 1,
          paint: { "fill-color": colorByM } }, firstSymbol);
        map.addLayer({ id: "site-outline", type: "line", source: "sites", minzoom: DETAIL_ZOOM - 1,
          paint: { "line-color": colorByM, "line-width": 1.4, "line-blur": 0.4 } }, firstSymbol);
        // 3D: towers (square footprints at city zoom); when zoomed in, true parcels as low blocks (max ~90 m) so
        // dense areas do not form a wall, with the selected parcel standing clearly above its neighbours
        map.addLayer({ id: "site-towers", type: "fill-extrusion", source: "site-towers", maxzoom: DETAIL_ZOOM, paint: {
          "fill-extrusion-color": colorByM, "fill-extrusion-height": byM(towerHeight, 8), "fill-extrusion-vertical-gradient": true } });
        map.addLayer({ id: "site-extrusion", type: "fill-extrusion", source: "sites", minzoom: DETAIL_ZOOM, paint: {
          "fill-extrusion-color": colorByM, "fill-extrusion-height": byM(["*", 0.12, towerHeight], 3), "fill-extrusion-vertical-gradient": true } });
        // selection highlight (filtered to the selected id)
        const none = ["==", ["get", "id"], -1] as unknown as maplibregl.FilterSpecification;
        map.addLayer({ id: "sel-ring", type: "circle", source: "site-points", filter: none, paint: {
          "circle-radius": 14, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": SELECT_COLOR, "circle-stroke-width": 2.5 } });
        map.addLayer({ id: "sel-outline", type: "line", source: "sites", filter: none, minzoom: DETAIL_ZOOM - 1, paint: {
          "line-color": SELECT_COLOR, "line-width": 3 } });
        map.addLayer({ id: "sel-tower", type: "fill-extrusion", source: "site-towers", filter: none, maxzoom: DETAIL_ZOOM, paint: {
          "fill-extrusion-color": "#fff7fd", "fill-extrusion-height": ["*", 1.04, towerHeight], "fill-extrusion-opacity": 1 } });
        map.addLayer({ id: "sel-extrusion", type: "fill-extrusion", source: "sites", filter: none, minzoom: DETAIL_ZOOM, paint: {
          "fill-extrusion-color": "#fff7fd", "fill-extrusion-height": ["+", 45, ["*", 0.16, towerHeight]], "fill-extrusion-opacity": 1 } });

        // interaction: click a matching or context site to open its card
        const onClick = (e: maplibregl.MapLayerMouseEvent) => {
          const f = e.features?.find((x: MapGeoJSONFeature) => (x.state?.m ?? 2) > 0);
          if (f) useApp.getState().select(Number(f.id ?? f.properties.id), { fly: false });
        };
        SITE_LAYERS.forEach((id) => {
          map.on("click", id, onClick);
          map.on("mouseenter", id, () => (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", id, () => (map.getCanvas().style.cursor = ""));
        });
        map.on("moveend", writeUrlSoon);

        applyMode(map, useApp.getState().mode, false, !cam);
        useApp.getState().setStatus("ready");
        // test hook for the screenshot scripts: data layers added and visible tiles loaded
        const markReady = () => (map.areTilesLoaded() ? ((window as unknown as { __mapReady: boolean }).__mapReady = true)
                                                       : window.setTimeout(markReady, 250));
        markReady();
      } catch (e) {
        useApp.getState().setStatus("error", e instanceof Error ? e.message : String(e));
      }
    });
    // Only an error before the basemap style has loaded means the map cannot be shown; later errors
    // (a missing tile, a slow request) are logged and the app keeps working.
    map.on("error", (e) => {
      console.warn("[map error]", e?.error?.message ?? e);
      if (!map.isStyleLoaded() && useApp.getState().status === "loading")
        useApp.getState().setStatus("error", "The basemap could not be loaded. Check your connection and reload.");
    });
    return () => { registerMap(null); map.remove(); };
  }, []);

  // ---------------------------------------------------------------- lazy layers
  useEffect(() => {
    if (filters.layers.institutional) ensureLayer("institutional_sites_2025").catch(() => {});
    if (filters.layers.zoningUnknown) ensureLayer("zoning_unknown_sites_2025").catch(() => {});
  }, [filters.layers.institutional, filters.layers.zoningUnknown]);

  // a newly loaded layer -> refresh the sources
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const src = buildSources(sites, collections);
    (map.getSource("sites") as GeoJSONSource).setData(src.polys);
    (map.getSource("site-points") as GeoJSONSource).setData(src.points);
    (map.getSource("site-towers") as GeoJSONSource).setData(src.towers);
  }, [collections, sites, ready]);

  // ---------------------------------------------------------------- filters -> feature-state m
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    for (const [id, r] of sites) {
      const m = !layerOn(r.file, filters) ? 0 : matched.has(id) ? 2 : filters.hideNonMatching ? 0 : 1;
      for (const source of SOURCES) map.setFeatureState({ source, id }, { m });
    }
    writeUrlSoon();
  }, [matched, filters, sites, ready]);

  // ---------------------------------------------------------------- mode
  const firstMode = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (firstMode.current) { firstMode.current = false; return; }   // initial mode is applied on load
    applyMode(map, mode, !reducedMotion);
    writeUrlSoon();
  }, [mode, reducedMotion, ready]);

  // ---------------------------------------------------------------- selection highlight + pulse
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const prev = prevSel.current;
    if (prev != null) for (const source of SOURCES) map.setFeatureState({ source, id: prev }, { sel: false });
    if (selected != null) for (const source of SOURCES) map.setFeatureState({ source, id: selected }, { sel: true });
    prevSel.current = selected;
    const filt = ["==", ["get", "id"], selected ?? -1] as unknown as maplibregl.FilterSpecification;
    ["sel-ring", "sel-outline", "sel-tower", "sel-extrusion"].forEach((id) => map.setFilter(id, filt));
    applyPaint(map, useApp.getState().mode, selected != null);
    writeUrlSoon();
    if (selected == null || reducedMotion) { map.setPaintProperty("sel-ring", "circle-radius", 16); return; }
    let raf = 0;
    const t0 = performance.now();
    // pulsing ring (radius 12..26 px, fading out) for three pulses, then a steady ring: continuous
    // repainting would drain phone batteries and keep the map from ever becoming idle
    const tick = (t: number) => {
      if (t - t0 > 4800) {
        map.setPaintProperty("sel-ring", "circle-radius", 16);
        map.setPaintProperty("sel-ring", "circle-stroke-opacity", 1);
        return;
      }
      const k = ((t - t0) % 1600) / 1600;
      map.setPaintProperty("sel-ring", "circle-radius", 12 + 14 * k);
      map.setPaintProperty("sel-ring", "circle-stroke-opacity", 1 - 0.8 * k);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [selected, sites, reducedMotion, ready]);

  // ---------------------------------------------------------------- fly to the selected site
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || flyRequest === handledFly.current || selected == null) return;
    const r = sites.get(selected);
    if (!r) return;                                      // its layer is still loading; runs again when it arrives
    handledFly.current = flyRequest;
    map.flyTo({
      center: r.center, zoom: Math.max(map.getZoom(), 16), pitch: useApp.getState().mode === "3d" ? 60 : 0,
      padding: WIDE() ? { left: 380, right: 420, top: 80, bottom: 40 }
                      : { top: 70, bottom: Math.round(window.innerHeight * 0.5), left: 20, right: 20 },
      duration: reducedMotion ? 0 : 1600, essential: false,
    });
  }, [flyRequest, selected, sites, reducedMotion, ready]);

  // MapLibre sets `position: relative` on its container, so the full-screen box is a wrapper
  return (
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full" role="application" aria-label="Map of Toronto opportunity sites" />
    </div>
  );
}
