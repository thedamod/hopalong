"use client";

import { Crosshair, Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { addLiveBasemap } from "@/lib/openfreemap";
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
type Basemap = "loading" | "live" | "local" | "unavailable";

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

async function campusMap(
  node: HTMLElement,
  pick: (point: Coordinate) => void,
  alive: () => boolean,
  onStatus: (status: Basemap) => void,
): Promise<MapHandle | null> {
  const L = await import("leaflet");
  if (!alive()) return null;
  const bounds = L.latLngBounds([17.140790393316646, 78.134765625], [17.727758609852273, 78.837890625]);
  const map = L.map(node, {
    zoomControl: false,
    attributionControl: false,
    zoomAnimation: false,
    fadeAnimation: false,
    maxBounds: bounds,
    maxBoundsViscosity: 1,
    minZoom: 10,
    maxZoom: 17,
    scrollWheelZoom: false,
  }).setView(node.clientWidth < 500 ? { ...initialCenter, lng: 78.565 } : initialCenter, 12);
  const localMap = L.imageOverlay("/hyderabad.webp", bounds, { pane: "tilePane" }).addTo(map);
  let localMapFailed = false;
  let usingFallback = false;
  localMap.on("error", () => {
    localMapFailed = true;
    if (usingFallback) onStatus("unavailable");
  });
  const removeLiveBasemap = addLiveBasemap(map, (status) => {
    if (status === "live") {
      map.setMaxBounds([[-85, -180], [85, 180]]);
      map.setMinZoom(3);
    } else {
      usingFallback = true;
      map.setMaxBounds(bounds);
      map.setMinZoom(10);
    }
    onStatus(usingFallback && localMapFailed ? "unavailable" : status);
  });
  const route = L.layerGroup().addTo(map);
  const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }));
  resize.observe(node);
  map.on("click", ({ latlng }: L.LeafletMouseEvent) => pick(latlng.wrap()));

  return {
    center: () => map.getCenter().wrap(),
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
        map.fitBounds(L.latLngBounds(from, to), { paddingTopLeft: [75, 65], paddingBottomRight: [145, 65], maxZoom: 14, animate: false });
        add(to, "Drop-off", "to");
      }
      add(from, point || direction === "from-campus" ? "Pickup" : "Drop-off", point || direction === "from-campus" ? "from" : "to");
    },
    destroy: () => { removeLiveBasemap(); resize.disconnect(); map.remove(); },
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
  const map = useRef<MapHandle | null>(null);
  const pick = useRef<(point: Coordinate) => void>(() => {});
  const [basemap, setBasemap] = useState<Basemap>("loading");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    pick.current = (location) => {
      if (picking) onPick({ lat: Number(location.lat.toFixed(6)), lng: Number(location.lng.toFixed(6)), label: "Pinned location" });
    };
  }, [picking, onPick]);

  useEffect(() => {
    if (!node.current) return;
    let disposed = false;
    void campusMap(node.current, (position) => pick.current(position), () => !disposed, setBasemap)
      .then((instance) => {
        if (!instance) return;
        if (disposed) { instance.destroy(); return; }
        map.current = instance;
        setReady(true);
      }).catch(() => { if (!disposed) setBasemap("unavailable"); });
    return () => {
      disposed = true;
      map.current?.destroy();
      map.current = null;
    };
  }, []);

  useEffect(() => { map.current?.route(direction, point); }, [ready, direction, point]);

  const canPick = ready && basemap !== "unavailable";
  return (
    <section aria-label="Trip map" data-basemap={basemap} className={`map-card ${picking ? "map-card--picking" : ""}`}>
      <div className="map-stage" ref={node} />
      {canPick && <div className="map-tools">
        <div className="zoom-stack">
          <Button variant="outline" size="icon" type="button" aria-label="Zoom in" title="Zoom in" onClick={() => map.current?.zoom(1)}><Plus /></Button>
          <Button variant="outline" size="icon" type="button" aria-label="Zoom out" title="Zoom out" onClick={() => map.current?.zoom(-1)}><Minus /></Button>
        </div>
      </div>}
      {picking && canPick && <Crosshair aria-hidden="true" className="map-crosshair" />}
      <div className="map-bottom">
        {canPick && (picking ? <div className="map-picker-actions">
          <Button variant="outline" size="sm" type="button" onClick={() => { const center = map.current?.center(); if (center) pick.current(center); }}>Use map center</Button>
          <Button variant="outline" size="icon" type="button" aria-label="Cancel map selection" onClick={onToggle}><X /></Button>
        </div> : <Button variant="outline" size="sm" type="button" onClick={onToggle}>Choose on map</Button>)}
        {!ready && basemap === "loading" && <span className="map-label" role="status">Loading map…</span>}
        {basemap === "unavailable" && <span className="map-label" role="status">Map unavailable. Choose a suggested place.</span>}
      </div>
      {basemap === "local" && <span role="status" className="sr-only">Using the local Hyderabad map</span>}
      {canPick && <div className="map-attribution"><a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></div>}
    </section>
  );
}
