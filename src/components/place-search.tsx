"use client";

import { useEffect, useState, type ReactNode } from "react";
import { lookupCache } from "@/lib/lookup-cache";
import { LANDMARKS, type Point } from "@/lib/trips";
import { Combobox, ComboboxInput, ComboboxItem, ComboboxList } from "./ui/combobox";

type Place = Point & { detail: string };
const searches = lookupCache<Place[]>(64);
type SearchResult = { query: string; places: Place[]; failed: boolean };

export function PlaceSearch({ label, onSelect, children }: { label: string; onSelect: (point: Point) => void; children?: ReactNode }) {
  const [input, setInput] = useState("");
  const [result, setResult] = useState<SearchResult>();
  const query = input.trim().replace(/\s+/g, " ");
  const current = result?.query === query ? result : undefined;
  const places = query ? current?.places ?? [] : LANDMARKS;

  useEffect(() => {
    if (query.length < 3) return;
    const key = query.toLowerCase();
    const cached = searches.get(key);
    if (cached) {
      const frame = requestAnimationFrame(() => setResult({ query, places: cached, failed: false }));
      return () => cancelAnimationFrame(frame);
    }
    const controller = new AbortController();
    let timer = window.setTimeout(() => void search(true), 650);

    async function search(canRetry: boolean) {
      try {
        const response = await fetch("/api/places", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query }),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 429 && canRetry) {
          const seconds = Number(response.headers.get("Retry-After"));
          if (seconds > 0 && seconds <= 2) {
            timer = window.setTimeout(() => void search(false), seconds * 1000);
            return;
          }
        }
        if (!response.ok) throw new Error("Place search failed");
        const { places }: { places: Place[] } = await response.json();
        if (!controller.signal.aborted) {
          searches.set(key, places);
          setResult({ query, places, failed: false });
        }
      } catch {
        if (!controller.signal.aborted) setResult({ query, places: [], failed: true });
      }
    }

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const status = !query ? "" : query.length < 3 ? "Type at least 3 characters." : !current ? "Searching places…"
    : current.failed ? "Place search is unavailable. Try again."
      : !places.length ? "No matching places." : "";

  return (
    <div className="place-search" onKeyDown={(event) => {
      // Enter without an active option must not submit the surrounding trip form.
      if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) event.preventDefault();
    }}>
      <Combobox<Place>
        inline
        autoHighlight={Boolean(query)}
        items={places}
        filter={null}
        itemToStringLabel={(place) => place.label}
        inputValue={input}
        onInputValueChange={setInput}
        onValueChange={(place) => {
          if (place) onSelect({ label: place.label, lat: place.lat, lng: place.lng });
        }}
      >
        <ComboboxInput aria-label={label} autoFocus placeholder="Search a place or address" maxLength={120} />
        <div className="place-options">
          {status && <p className="place-status" role="status">{status}</p>}
          <ComboboxList className="place-list" aria-label="Place results" hidden={!places.length}>
            {(place: Place) => (
              <ComboboxItem key={`${place.lat},${place.lng},${place.label}`} value={place}>
                <span>{place.label}</span>
                {place.detail && <small>{place.detail}</small>}
              </ComboboxItem>
            )}
          </ComboboxList>
          {query && places.length > 0 && (
            <p className="place-attribution">
              <a href="https://photon.komoot.io/" target="_blank" rel="noreferrer">Photon</a>
              {" · "}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
            </p>
          )}
          {children}
        </div>
      </Combobox>
    </div>
  );
}
