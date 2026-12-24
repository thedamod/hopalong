"use client";

import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import { Crosshair, Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CAMPUS, endpoints, type Direction, type Point } from "@/lib/trips";
import { Button } from "./ui/button";

type Coordinate = Pick<Point, "lat" | "lng">;
type MapHandle = {
  center: () => Coordinate;
  zoom: (step: number) => void;
  route: (direction: Direction, point: Point | null) => void;
  destroy: () => void;
};

const initialCenter = { lat: 17.5070, lng: 78.537 };
const MAP_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
let googleConfigured = false;

function pin(label: string, caption: string, variant: "from" | "to") {
  const element = document.createElement("div");
  element.className = `map-pin map-pin--${variant}`;
  const dot = document.createElement("span");
  dot.className = "map-pin-dot";
  const name = document.createElement("span");
  name.className = "map-pin-label";
  const tag = document.createElement("small");
  tag.textContent = caption;
  const text = document.createElement("strong");
  text.textContent = label;
  name.append(tag, text);
  element.append(dot, name);
  return element;
}

async function campusMap(node: HTMLElement, pick: (point: Coordinate) => void, alive: () => boolean): Promise<MapHandle | null> {
  const L = await import("leaflet");
  if (!alive()) return null;
  const bounds = L.latLngBounds([17.140790393316646, 78.134765625], [17.727758609852273, 78.837890625]);
  const map = L.map(node, { zoomControl: false, attributionControl: false, zoomAnimation: false, fadeAnimation: false, maxBounds: bounds, minZoom: 10, maxZoom: 17, scrollWheelZoom: false })
    .setView(initialCenter, 12);
  L.imageOverlay("/hyderabad.webp", bounds).addTo(map);
  const route = L.layerGroup().addTo(map);
  const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }));
  resize.observe(node);
  map.on("click", ({ latlng }: L.LeafletMouseEvent) => pick(latlng));

  return {
    center: () => map.getCenter(),
    zoom: (step) => map.setZoom(map.getZoom() + step, { animate: false }),
    route: (direction, point) => {
      route.clearLayers();
      const [from, to] = point ? endpoints(direction, point) : [CAMPUS];
      const add = (location: Point, caption: string, variant: "from" | "to") => {
        L.marker(location, {
          interactive: false, keyboard: false,
          icon: L.divIcon({ html: pin(location.label, caption, variant), className: "map-marker", iconSize: [0, 0], iconAnchor: [0, 0] }),
        }).addTo(route);
      };
      if (to) {
        L.polyline([from, to], { color: "#ededed", weight: 2, dashArray: "5 7", opacity: 0.67, interactive: false }).addTo(route);
        map.fitBounds(L.latLngBounds(from, to), { paddingTopLeft: [75, 65], paddingBottomRight: [105, 65], maxZoom: 14, animate: false });
        add(to, "Drop-off", "to");
      }
      add(from, point || direction === "from-campus" ? "Pickup" : "Drop-off", point || direction === "from-campus" ? "from" : "to");
    },
    destroy: () => { resize.disconnect(); map.remove(); },
  };
}

const googleStyle: google.maps.MapTypeStyle[] = [
  { elementType: "geometry", stylers: [{ color: "#171a21" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#a0aabc" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#171a21" }] },
  { featureType: "road", elementType: "geometry.fill", stylers: [{ color: "#313845" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#1c2028" }] },
  { featureType: "road.highway", elementType: "geometry.fill", stylers: [{ color: "#48546b" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#202e43" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ visibility: "on" }, { color: "#1b2929" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
];

async function googleMap(
  node: HTMLElement, searchNode: HTMLElement, key: string, pick: (point: Coordinate) => void, searchFailed: () => void, alive: () => boolean,
): Promise<MapHandle | null> {
  if (!googleConfigured) {
    setOptions({ key, v: "weekly" });
    googleConfigured = true;
  }
  const { Map, OverlayView, Polyline } = await importLibrary("maps") as google.maps.MapsLibrary;
  if (!alive()) return null;
  const map = new Map(node, {
    center: initialCenter, zoom: 12, disableDefaultUI: true, clickableIcons: false,
    keyboardShortcuts: true, gestureHandling: "cooperative", styles: googleStyle,
    backgroundColor: "#171a21", renderingType: google.maps.RenderingType.RASTER,
  });
  const click = map.addListener("click", (event: google.maps.MapMouseEvent) => {
    if (event.latLng) pick(event.latLng.toJSON());
  });
  const line = new Polyline({ map, clickable: false, strokeOpacity: 0, icons: [{
    icon: { path: "M 0,-1 0,1", strokeOpacity: 0.7, strokeColor: "#ededed", scale: 2 },
    offset: "0", repeat: "11px",
  }] });
  let markers: google.maps.OverlayView[] = [];
  let disposed = false;
  let selected = 0;
  function addMarker(location: Point, caption: string, variant: "from" | "to") {
    const element = pin(location.label, caption, variant);
    element.style.position = "absolute";
    const overlay = new OverlayView();
    overlay.onAdd = () => { overlay.getPanes()?.overlayLayer.append(element); };
    overlay.onRemove = () => element.remove();
    overlay.draw = () => {
      const pixel = overlay.getProjection().fromLatLngToDivPixel(new google.maps.LatLng(location));
      if (pixel) element.style.transform = `translate(${pixel.x}px, ${pixel.y}px)`;
    };
    overlay.setMap(map);
    markers.push(overlay);
  }

  void (importLibrary("places") as Promise<google.maps.PlacesLibrary>).then(({ PlaceAutocompleteElement }) => {
    if (disposed) return;
    const search = new PlaceAutocompleteElement({
      placeholder: "Search a place on Google Maps",
      includedRegionCodes: ["in"],
      locationBias: { center: initialCenter, radius: 40000 },
    });
    search.addEventListener("gmp-select", async (event) => {
      const version = ++selected;
      try {
        const place = (event as google.maps.places.PlacePredictionSelectEvent).placePrediction.toPlace();
        await place.fetchFields({ fields: ["location"] });
        if (!disposed && version === selected && place.location) {
          map.setCenter(place.location);
          map.setZoom(16);
        }
      } catch { if (!disposed && version === selected) searchFailed(); }
    });
    search.addEventListener("gmp-error", searchFailed);
    searchNode.replaceChildren(search);
  }).catch(() => { if (!disposed) searchFailed(); });

  return {
    center: () => map.getCenter()?.toJSON() ?? initialCenter,
    zoom: (step) => map.setZoom((map.getZoom() ?? 12) + step),
    route: (direction, point) => {
      markers.forEach((marker) => marker.setMap(null));
      markers = [];
      const [from, to] = point ? endpoints(direction, point) : [CAMPUS];
      line.setPath(to ? [from, to] : []);
      if (to) {
        map.fitBounds(new google.maps.LatLngBounds().extend(from).extend(to), { top: 70, bottom: 60, left: 70, right: 105 });
        addMarker(to, "Drop-off", "to");
      }
      addMarker(from, point || direction === "from-campus" ? "Pickup" : "Drop-off", point || direction === "from-campus" ? "from" : "to");
    },
    destroy: () => {
      disposed = true;
      markers.forEach((marker) => marker.setMap(null));
      line.setMap(null);
      click.remove();
      searchNode.replaceChildren();
    },
  };
}

export function TripMap({ direction, point, picking, onPick, onToggle }: {
  direction: Direction;
  point: Point | null;
  picking: boolean;
  onPick: (point: Point) => void;
  onToggle: () => void;
}) {
  const node = useRef<HTMLDivElement>(null);
  const searchNode = useRef<HTMLDivElement>(null);
  const map = useRef<MapHandle | null>(null);
  const pick = useRef<(point: Coordinate) => void>(() => {});
  const [provider, setProvider] = useState<"loading" | "google" | "local" | "failed">("loading");
  const [searchError, setSearchError] = useState(false);

  useEffect(() => {
    pick.current = (location) => {
      if (picking) onPick({ lat: Number(location.lat.toFixed(6)), lng: Number(location.lng.toFixed(6)), label: "Pinned location" });
    };
  }, [picking, onPick]);

  useEffect(() => {
    if (!node.current || !searchNode.current) return;
    const host = node.current;
    const search = searchNode.current;
    const globalWindow = window as Window & { gm_authFailure?: () => void };
    const previousFailure = globalWindow.gm_authFailure;
    let disposed = false;
    let fallback = false;

    async function loadLocal() {
      if (disposed || fallback) return;
      fallback = true;
      map.current?.destroy();
      map.current = null;
      host.replaceChildren();
      try {
        const instance = await campusMap(host, (position) => pick.current(position), () => !disposed);
        if (!instance) return;
        if (disposed) { instance.destroy(); return; }
        map.current = instance;
        setProvider("local");
      } catch { if (!disposed) setProvider("failed"); }
    }

    if (MAP_KEY) {
      globalWindow.gm_authFailure = () => { previousFailure?.(); void loadLocal(); };
      void googleMap(host, search, MAP_KEY, (position) => pick.current(position), () => setSearchError(true), () => !disposed && !fallback)
        .then((instance) => {
          if (!instance) return;
          if (disposed || fallback) { instance.destroy(); return; }
          map.current = instance;
          setProvider("google");
        }).catch(loadLocal);
    } else {
      void loadLocal();
    }
    return () => {
      disposed = true;
      if (MAP_KEY) globalWindow.gm_authFailure = previousFailure;
      map.current?.destroy();
      map.current = null;
      host.replaceChildren();
    };
  }, []);

  useEffect(() => { map.current?.route(direction, point); }, [provider, direction, point]);

  const ready = provider === "google" || provider === "local";
  return (
    <section aria-label="Trip map" className={`map-card ${picking ? "map-card--picking" : ""}`}>
      <div className="map-stage" ref={node} />
      <div className="map-top">
        {provider === "google" && <span className="sr-only">Google Maps</span>}
        <div ref={searchNode} className="map-search" hidden={!picking || provider !== "google" || searchError} />
      </div>
      {ready && <div className="map-tools">
        <div className="zoom-stack">
          <Button variant="outline" size="icon" type="button" aria-label="Zoom in" title="Zoom in" onClick={() => map.current?.zoom(1)}><Plus /></Button>
          <Button variant="outline" size="icon" type="button" aria-label="Zoom out" title="Zoom out" onClick={() => map.current?.zoom(-1)}><Minus /></Button>
        </div>
      </div>}
      {picking && ready && <Crosshair aria-hidden="true" className="map-crosshair" />}
      <div className="map-bottom">
        {ready && (picking ? <div className="map-picker-actions">
          <Button variant="outline" size="sm" type="button" onClick={() => { const center = map.current?.center(); if (center) pick.current(center); }}>Use map center</Button>
          <Button variant="outline" size="icon" type="button" aria-label="Cancel map selection" onClick={onToggle}><X /></Button>
        </div> : <Button variant="outline" size="sm" type="button" onClick={onToggle}>Choose on map</Button>)}
        {provider === "loading" && <span className="map-label" role="status">Loading map…</span>}
        {provider === "failed" && <span className="map-label" role="status">Map unavailable. Choose a suggested place.</span>}
      </div>
      {provider === "local" && <div className="map-attribution"><a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></div>}
    </section>
  );
}
