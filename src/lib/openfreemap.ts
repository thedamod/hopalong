import type { Map as LeafletMap } from "leaflet";
import type { TransformStyleFunction } from "maplibre-gl";

const STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
const VECTOR_SOURCE = "openmaptiles";
const PANE_NAME = "openfreemap";

const mapPalette: TransformStyleFunction = (_, style) => ({
  ...style,
  layers: style.layers.map((layer) => {
    if (layer.type === "background") {
      return { ...layer, paint: { ...layer.paint, "background-color": "#171a21" } };
    }
    if (layer.type === "fill" && layer.id === "water") {
      return { ...layer, paint: { ...layer.paint, "fill-color": "#202e43" } };
    }
    if (layer.type === "line" && layer.id === "highway_minor") {
      return { ...layer, paint: { ...layer.paint, "line-color": "#303743" } };
    }
    if (layer.type === "line" && ["highway_major_casing", "highway_motorway_casing"].includes(layer.id)) {
      return { ...layer, paint: { ...layer.paint, "line-color": "#425069" } };
    }
    if (layer.type === "symbol" && layer.id.startsWith("place_")) {
      return { ...layer, paint: { ...layer.paint, "text-color": "#a0aabc" } };
    }
    return layer;
  }),
});

export function addLiveBasemap(map: LeafletMap, onStatus: (status: "live" | "local") => void) {
  const pane = map.createPane(PANE_NAME);
  pane.classList.add("map-live-pane");
  let finished = false;
  let disposeLayer: (() => void) | undefined;
  const deadline = window.setTimeout(fallback, 10000);

  function stop() {
    if (finished) return;
    finished = true;
    window.clearTimeout(deadline);
    disposeLayer?.();
    pane.remove();
  }

  function fallback() {
    if (finished) return;
    stop();
    onStatus("local");
  }

  if (typeof WebGL2RenderingContext === "undefined") {
    fallback();
    return stop;
  }

  void import("@maplibre/maplibre-gl-leaflet").then(({ maplibreGL }) => {
    if (finished) return;
    const options = {
      pane: PANE_NAME,
      attributionControl: false as const,
      interactive: false,
      fadeDuration: 0,
    };
    const layer = maplibreGL(options);
    try {
      layer.addTo(map);
    } catch (error) {
      // The bridge's normal removal requires a successfully constructed WebGL map.
      if (!layer.getMaplibreMap()) layer.onRemove = () => layer;
      map.removeLayer(layer);
      throw error;
    }

    const live = layer.getMaplibreMap();
    let receivedTile = false;
    let showing = false;
    disposeLayer = () => map.removeLayer(layer);

    live.on("sourcedata", (event) => {
      // MapLibre emits a tile on successful tile loads and no tile on metadata updates.
      if (event.sourceId === VECTOR_SOURCE && event.tile) receivedTile = true;
    });
    live.on("idle", () => {
      if (showing || !receivedTile) return;
      showing = true;
      window.clearTimeout(deadline);
      pane.classList.add("map-live-pane--visible");
      onStatus("live");
    });
    live.on("error", (event) => {
      const failure = event as typeof event & { sourceId?: string; tile?: unknown };
      if (event.error?.name === "AbortError") return;
      if (!live.getSource(VECTOR_SOURCE) || failure.sourceId === VECTOR_SOURCE || failure.tile) queueMicrotask(fallback);
    });
    live.on("webglcontextlost", () => queueMicrotask(fallback));
    live.setStyle(STYLE_URL, { transformStyle: mapPalette });
  }).catch(fallback);

  return stop;
}
