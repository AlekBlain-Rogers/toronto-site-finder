// Keeps the URL hash in sync with the app state and the map camera (history.replaceState, no reloads).
import type { Map as MLMap } from "maplibre-gl";
import { encode } from "./url";
import { useApp } from "../store";

let map: MLMap | null = null;
let timer: number | undefined;

export function registerMap(m: MLMap | null) { map = m; }

export function currentUrl(): string {
  const s = useApp.getState();
  const c = map?.getCenter();
  const hash = encode({
    filters: s.filters, selected: s.selected, mode: s.mode,
    camera: map && c ? { lng: c.lng, lat: c.lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() } : undefined,
  });
  return window.location.origin + window.location.pathname + window.location.search + hash;
}

export function writeUrlNow() {
  window.clearTimeout(timer);
  const url = currentUrl();
  if (url !== window.location.href) window.history.replaceState(null, "", url);
}

export function writeUrlSoon() {
  window.clearTimeout(timer);
  timer = window.setTimeout(writeUrlNow, 200);
}
