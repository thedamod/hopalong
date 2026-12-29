"use client";

import { CarFront, Crosshair, Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import fallbackMap from "../../public/hyderabad.webp";
import { lookupCache } from "@/lib/lookup-cache";
import { addLiveBasemap } from "@/lib/openfreemap";
import { decodePolyline6 } from "@/lib/polyline";
import type { DrivingRoute as RouteResponse } from "@/lib/road-estimates";
import { CAMPUS, endpoints, type Direction, type Point } from "@/lib/trips";
import { Button } from "./ui/button";

type DrivingRoute = Omit<RouteResponse, "geometry"> & { coordinates: [number, number][] };
type Coordinate = Pick<Point, "lat" | "lng">;
type MapHandle = {
  center: () => Coordinate;
  zoom: (step: number) => void;
  route: (direction: Direction, point: Point | null, stops: Point[], driving: DrivingRoute | null) => void;
  destroy: () => void;
};

const routes = lookupCache<DrivingRoute>(12);
const initialCenter = { lat: 17.5070, lng: 78.537 };
type Basemap = "loading" | "live" | "local" | "unavailable";

type PinVariant = "from" | "to" | "stop";

function estimatedDriveTime(seconds: number) {
  if (seconds < 60) return "Under 1 min";
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours ? `About ${hours} hr${remainder ? ` ${remainder} min` : ""}` : `About ${minutes} min`;
}

function pin(label: string, caption: string, variant: PinVariant) {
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
  const removeLiveBasemap = addLiveBasemap(map, (status) => {
    if (status === "live") {
      map.setMaxBounds([[-85, -180], [85, 180]]);
      map.setMinZoom(3);
      onStatus("live");
    } else {
      onStatus("loading");
      L.imageOverlay(fallbackMap.src, bounds, { pane: "tilePane" })
        .on("load", () => { if (alive()) onStatus("local"); })
        .on("error", () => { if (alive()) onStatus("unavailable"); })
        .addTo(map);
      map.setMaxBounds(bounds);
      map.setMinZoom(10);
    }
  });
  const route = L.layerGroup().addTo(map);
  const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }));
  resize.observe(node);
  map.on("click", ({ latlng }: L.LeafletMouseEvent) => pick(latlng.wrap()));

  return {
    center: () => map.getCenter().wrap(),
    zoom: (step) => map.setZoom(map.getZoom() + step, { animate: false }),
    route: (direction, point, stops, driving) => {
      route.clearLayers();
      const [from, to] = point ? endpoints(direction, point) : [CAMPUS];
      const add = (location: Point, caption: string, variant: PinVariant) => {
        L.marker(location, {
          interactive: false, keyboard: false,
          icon: L.divIcon({ html: pin(location.label, caption, variant), className: "map-marker", iconSize: [0, 0], iconAnchor: [0, 0] }),
        }).addTo(route);
      };
      if (to) {
        const tripBounds = L.latLngBounds([from, ...stops, to]);
        if (driving) {
          const path = driving.coordinates.map(([lng, lat]) => L.latLng(lat, lng));
          tripBounds.extend(L.latLngBounds(path));
          L.polyline(path, { color: "#172452", weight: 8, interactive: false }).addTo(route);
          L.polyline(path, { color: "#8da9ff", weight: 5, interactive: false }).addTo(route);
        }
        map.fitBounds(tripBounds, { paddingTopLeft: [28, 65], paddingBottomRight: [Math.min(145, node.clientWidth * 0.4), 65], maxZoom: 14, animate: false });
        stops.forEach((stop, index) => add(stop, `Stop ${index + 1}`, "stop"));
        add(to, "Drop-off", "to");
      }
      add(from, point || direction === "from-campus" ? "Pickup" : "Drop-off", point || direction === "from-campus" ? "from" : "to");
    },
    destroy: () => { removeLiveBasemap(); resize.disconnect(); map.remove(); },
  };
}

export function TripMap({ direction, point, stops, picking, onPick, onToggle }: {
  direction: Direction;
  point: Point | null;
  stops: Point[];
  picking: boolean;
  onPick: (point: Point) => void;
  onToggle: () => void;
}) {
  const node = useRef<HTMLDivElement>(null);
  const map = useRef<MapHandle | null>(null);
  const pick = useRef<(point: Coordinate) => void>(() => {});
  const [basemap, setBasemap] = useState<Basemap>("loading");
  const [ready, setReady] = useState(false);
  const [inView, setInView] = useState(false);
  const [driveResult, setDriveResult] = useState<{ query: string; route: DrivingRoute | null } | null>(null);
  // Renaming a pin does not change the route. Leave user-supplied labels out of the request.
  const query = point ? JSON.stringify({ direction, point, stops }, (key, value) => key === "label" ? "Pin" : value) : null;
  const currentResult = driveResult?.query === query ? driveResult : null;
  const driving = currentResult?.route ?? null;

  useEffect(() => {
    pick.current = (location) => {
      if (picking) onPick({ lat: Number(location.lat.toFixed(6)), lng: Number(location.lng.toFixed(6)), label: "Pinned location" });
    };
  }, [picking, onPick]);

  useEffect(() => {
    if (!node.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setInView(true);
        observer.disconnect();
      }
    });
    observer.observe(node.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!node.current || (!inView && typeof IntersectionObserver !== "undefined")) return;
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
  }, [inView]);

  useEffect(() => {
    if (!query || !ready) return;
    const cached = routes.get(query);
    if (cached) {
      const frame = requestAnimationFrame(() => setDriveResult({ query, route: cached }));
      return () => cancelAnimationFrame(frame);
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/drive-route?geometry=polyline6", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: query,
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Driving route unavailable");
        const { duration, distance, geometry }: RouteResponse = await response.json();
        const coordinates = typeof geometry === "string" ? decodePolyline6(geometry) : geometry.coordinates;
        const route = { duration, distance, coordinates };
        if (!controller.signal.aborted) {
          routes.set(query, route);
          setDriveResult({ query, route });
        }
      } catch {
        if (!controller.signal.aborted) setDriveResult({ query, route: null });
      }
    }, 1250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, ready]);

  useEffect(() => {
    map.current?.route(direction, point, stops, driving);
  }, [ready, direction, point, stops, driving]);

  const canPick = ready && (basemap === "live" || basemap === "local");
  return (
    <section aria-label="Trip map" data-basemap={basemap} className={`map-card ${picking ? "map-card--picking" : ""}`}>
      <div className="map-stage" ref={node} />
      {canPick && query && <div className="map-label map-drive-summary" role="status">
        <CarFront aria-hidden="true" />
        {driving ? <span><strong>{estimatedDriveTime(driving.duration)}</strong><span>{(driving.distance / 1000).toFixed(1)} km · Rough estimate, traffic not included</span></span>
          : currentResult ? "Driving route unavailable" : "Finding driving route…"}
      </div>}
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
        {basemap === "loading" && <span className="map-label" role="status">Loading map…</span>}
        {basemap === "unavailable" && <span className="map-label" role="status">Map unavailable. Choose a suggested place.</span>}
      </div>
      {basemap === "local" && <span role="status" className="sr-only">Using the local Hyderabad map</span>}
      {canPick && <div className="map-attribution">
        <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
        {driving && point && <> · <a href="https://project-osrm.org/" target="_blank" rel="noreferrer">OSRM</a> · <a href={`https://www.openstreetmap.org/fixthemap#map=14/${point.lat}/${point.lng}`} target="_blank" rel="noreferrer">Fix the map</a></>}
      </div>}
    </section>
  );
}
