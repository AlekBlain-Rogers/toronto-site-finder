import { useEffect, useRef } from "react";
import maplibregl, { Map as MLMap, type ExpressionSpecification, type GeoJSONSource, type MapGeoJSONFeature } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Point, Polygon } from "geojson";
import { CONTEXT_COLOR, percentileColor, SELECT_COLOR, strength, towerHeight, WARN_COLOR } from "../lib/colors";
import { layerOn } from "../lib/filters";
import { ensureLayer, loadNeighbourhoods } from "../lib/loaders";
import { registerMap, writeUrlSoon } from "../lib/urlSync";
import { useMatches } from "../lib/useMatches";
import type { NeighbourhoodCollection, SiteProps } from "../lib/types";
import { useApp, type SiteRecord, type ViewMode } from "../store";

const BASEMAP = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
const TORONTO_BOUNDS: [[number, number], [number, number]] = [[-79.64, 43.58], [-79.115, 43.856]];
const VIEW_3D = { pitch: 58, bearing: -24 };
const PHONE = () => window.matchMedia("(max-width: 767px)").matches;
const WIDE = () => window.matchMedia("(min-width: 1024px)").matches;
const fitPadding = () => (PHONE() ? { top: 80, bottom: 90, left: 6, right: 6 }
                                  : { top: 90, bottom: 30, left: WIDE() ? 400 : 30, right: 30 });
const PHONE_VIEW = { center: [-79.392, 43.672] as [number, number], zoom2d: 11.4, zoom3d: 12.1 };
const HOVER_COLOR = "#7ef3f7";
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

/** Displacement layer: amber towers in 3D (rings are a separate layer). */
function applyDisplacement(map: MLMap, on: boolean) {
  const color = on ? ["case", ["==", ["get", "displacement_flag"], true], byM(WARN_COLOR, CONTEXT_COLOR, CONTEXT_COLOR), colorByM] : colorByM;
  map.setPaintProperty("site-towers", "fill-extrusion-color", color);
  map.setPaintProperty("site-extrusion", "fill-extrusion-color", color);
  map.setLayoutProperty("disp-ring", "visibility", on ? "visible" : "none");
}

/** Bounding box of a neighbourhood polygon. */
function bbox(coords: number[][][] | number[][][][]): [[number, number], [number, number]] {
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  const walk = (c: unknown): void => {
    if (typeof (c as number[])[0] === "number") { const [x, y] = c as number[]; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    else (c as unknown[]).forEach(walk);
  };
  walk(coords);
  return [[x0, y0], [x1, y1]];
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
    target = { ...VIEW_3D, ...(atCityScale ? (PHONE() ? { zoom: PHONE_VIEW.zoom3d, center: PHONE_VIEW.center }
                                                     : { zoom: city.zoom + (portrait ? 0.9 : 0.6), center: city.center }) : {}) };
  else target = { pitch: 0, bearing: 0, ...(atCityScale ? (PHONE() ? { zoom: PHONE_VIEW.zoom2d, center: PHONE_VIEW.center } : city) : {}) };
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
  const builtFrom = useRef<unknown>(null);             // collections the sources were last built from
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
      // shared links restore their saved camera; phones otherwise open on Downtown + Midtown
      ...(cam ? { center: [cam.lng, cam.lat] as [number, number], zoom: cam.zoom, pitch: cam.pitch, bearing: cam.bearing }
              : PHONE() ? { center: PHONE_VIEW.center, zoom: st.mode === "3d" ? PHONE_VIEW.zoom3d : PHONE_VIEW.zoom2d,
                            pitch: st.mode === "3d" ? VIEW_3D.pitch : 0, bearing: st.mode === "3d" ? VIEW_3D.bearing : 0 }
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
    // phones / tablets: start the credits folded into their (i) button (MapLibre opens them until the first drag),
    // so the text doesn't sit on top of the legend; the full credits are also in the About panel
    if (window.matchMedia("(max-width: 1023px)").matches) map.once("idle", () => {
      const el = map.getContainer().querySelector(".maplibregl-ctrl-attrib.maplibregl-compact");
      el?.classList.remove("maplibregl-compact-show");
      el?.removeAttribute("open");
    });

    map.on("load", async () => {
      try {
        const [nbhd] = await Promise.all([loadNeighbourhoods(), ensureLayer("top_sites_2025")]);
        const firstSymbol = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
        const s = useApp.getState();
        const src = buildSources(s.sites, s.collections);
        builtFrom.current = s.collections;
        map.addSource("nbhd", { type: "geojson", data: nbhd, promoteId: "id" });
        map.addSource("sites", { type: "geojson", data: src.polys, promoteId: "id" });
        map.addSource("site-points", { type: "geojson", data: src.points, promoteId: "id" });
        map.addSource("site-towers", { type: "geojson", data: src.towers, promoteId: "id" });

        const NSEL = ["boolean", ["feature-state", "nsel"], false] as unknown as ExpressionSpecification;
        const NHOV = ["boolean", ["feature-state", "nhov"], false] as unknown as ExpressionSpecification;
        map.addLayer({ id: "nbhd-fill", type: "fill", source: "nbhd", paint: {
          "fill-color": "#9fb4ff", "fill-opacity": ["case", NSEL, 0.12, NHOV, 0.06, 0] } }, firstSymbol);
        map.addLayer({ id: "nbhd-line", type: "line", source: "nbhd", paint: {
          "line-color": ["case", NSEL, "#e6ecff", NHOV, "#b9c6ec", "#5b6b8c"],
          "line-opacity": ["case", NSEL, 0.95, NHOV, 0.8, 0.35],
          "line-width": ["case", NSEL, 3.5, NHOV, 2.2, ["interpolate", ["linear"], ["zoom"], 9, 0.4, 14, 1.2]] } }, firstSymbol);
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
        // displacement layer: amber rings around flagged sites (only those that match the filters)
        map.addLayer({ id: "disp-ring", type: "circle", source: "site-points",
          filter: ["==", ["get", "displacement_flag"], true], layout: { visibility: "none" }, paint: {
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 3.5, 13, 7, 16, 12], "circle-color": "rgba(0,0,0,0)",
            "circle-stroke-color": WARN_COLOR, "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 9, 1.2, 14, 2.2],
            "circle-stroke-opacity": byM(0.95, 0) } });
        // linked hover (list <-> map)
        map.addLayer({ id: "hov-ring", type: "circle", source: "site-points", filter: none, paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 9, 15, 18], "circle-color": "rgba(126,243,247,0.15)",
          "circle-stroke-color": HOVER_COLOR, "circle-stroke-width": 2 } });

        // interaction: a site under the pointer wins; otherwise the neighbourhood
        const siteAt = (pt: maplibregl.PointLike) => map.queryRenderedFeatures(pt, { layers: SITE_LAYERS.filter((l) => map.getLayer(l)) })
          .find((x: MapGeoJSONFeature) => (x.state?.m ?? 2) > 0);
        map.on("click", (e) => {
          const f = siteAt(e.point);
          if (f) { useApp.getState().select(Number(f.id ?? f.properties.id), { fly: false }); return; }
          const n = map.queryRenderedFeatures(e.point, { layers: ["nbhd-fill"] })[0];
          useApp.getState().selectNbhd(n ? Number(n.id) : null);
        });
        let frame = 0;
        map.on("mousemove", (e) => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            const f = siteAt(e.point);
            map.getCanvas().style.cursor = f ? "pointer" : "";
            const id = f ? Number(f.id ?? f.properties.id) : null;
            const st = useApp.getState();
            if (id !== st.hovered && (id != null || st.hoverSource === "map")) st.setHovered(id, "map");
            const n = f ? null : map.queryRenderedFeatures(e.point, { layers: ["nbhd-fill"] })[0];
            const nid = n ? Number(n.id) : null;
            if (nid !== st.hoveredNbhd) st.setHoveredNbhd(nid);
          });
        });
        map.getCanvas().addEventListener("mouseleave", () => {
          const st = useApp.getState();
          if (st.hoverSource === "map") st.setHovered(null, "map");
          st.setHoveredNbhd(null);
        });
        map.on("moveend", writeUrlSoon);

        applyMode(map, useApp.getState().mode, false, !cam && !PHONE());
        applyDisplacement(map, useApp.getState().filters.displacementLayer);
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
    if (!map || !ready || builtFrom.current === collections) return;   // nothing new since the sources were built
    builtFrom.current = collections;
    const src = buildSources(sites, collections);
    (map.getSource("sites") as GeoJSONSource).setData(src.polys);
    (map.getSource("site-points") as GeoJSONSource).setData(src.points);
    (map.getSource("site-towers") as GeoJSONSource).setData(src.towers);
  }, [collections, sites, ready]);

  // ---------------------------------------------------------------- filters -> feature-state m
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    // ~6,600 sites x 3 sources: apply in chunks of 1,500 per animation frame so no single task blocks input
    const entries = [...sites];
    let i = 0, raf = 0;
    const step = () => {
      const end = Math.min(i + 1500, entries.length);
      for (; i < end; i++) {
        const [id, r] = entries[i];
        const m = !layerOn(r.file, filters) ? 0 : matched.has(id) ? 2 : filters.hideNonMatching ? 0 : 1;
        for (const source of SOURCES) map.setFeatureState({ source, id }, { m });
      }
      if (i < entries.length) raf = requestAnimationFrame(step);
    };
    step();
    writeUrlSoon();
    return () => cancelAnimationFrame(raf);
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

  // ---------------------------------------------------------------- displacement layer
  useEffect(() => {
    const map = mapRef.current;
    if (map && ready) applyDisplacement(map, filters.displacementLayer);
  }, [filters.displacementLayer, ready]);

  // ---------------------------------------------------------------- linked hover (list <-> map)
  const hovered = useApp((s) => s.hovered);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.setFilter("hov-ring", ["==", ["get", "id"], hovered ?? -1] as unknown as maplibregl.FilterSpecification);
  }, [hovered, ready]);

  // ---------------------------------------------------------------- neighbourhood highlight + fly (chart <-> map)
  const selectedNbhd = useApp((s) => s.selectedNbhd);
  const hoveredNbhd = useApp((s) => s.hoveredNbhd);
  const nbhdFly = useApp((s) => s.nbhdFlyRequest);
  const nbhdCollection = useApp((s) => s.nbhdCollection);
  const prevNbhd = useRef<{ sel: number | null; hov: number | null }>({ sel: null, hov: null });
  const handledNbhdFly = useRef(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const p = prevNbhd.current;
    if (p.sel != null) map.setFeatureState({ source: "nbhd", id: p.sel }, { nsel: false });
    if (p.hov != null) map.setFeatureState({ source: "nbhd", id: p.hov }, { nhov: false });
    if (selectedNbhd != null) map.setFeatureState({ source: "nbhd", id: selectedNbhd }, { nsel: true });
    if (hoveredNbhd != null) map.setFeatureState({ source: "nbhd", id: hoveredNbhd }, { nhov: true });
    prevNbhd.current = { sel: selectedNbhd, hov: hoveredNbhd };
    if (selectedNbhd != null && nbhdFly !== handledNbhdFly.current && nbhdCollection) {
      handledNbhdFly.current = nbhdFly;
      const f = (nbhdCollection as NeighbourhoodCollection).features.find((x) => x.properties.id === selectedNbhd);
      if (f) map.fitBounds(bbox(f.geometry.coordinates as number[][][]), {
        padding: WIDE() ? { left: 420, right: 60, top: 100, bottom: 60 } : { top: 90, bottom: Math.round(window.innerHeight * 0.5), left: 30, right: 30 },
        duration: reducedMotion ? 0 : 1300, maxZoom: 15 });
    }
  }, [selectedNbhd, hoveredNbhd, nbhdFly, nbhdCollection, ready, reducedMotion]);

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
