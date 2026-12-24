"use client";

import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { LANDMARKS, type Point } from "@/lib/trips";
import { Input } from "./ui/input";

type Place = Point & { detail: string };
type SearchResult = { query: string; places: Place[]; failed: boolean };

export function PlaceSearch({ label, onSelect }: { label: string; onSelect: (point: Point) => void }) {
  const [input, setInput] = useState("");
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState<SearchResult>();
  const listId = useId();
  const query = input.trim().replace(/\s+/g, " ");
  const current = result?.query === query ? result : undefined;
  const places = query ? current?.places ?? [] : LANDMARKS;
  const activeId = places[active] ? `${listId}-${active}` : undefined;

  useEffect(() => {
    if (query.length < 3) return;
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
        if (!controller.signal.aborted) setResult({ query, places, failed: false });
      } catch {
        if (!controller.signal.aborted) setResult({ query, places: [], failed: true });
      }
    }

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function select({ label, lat, lng }: Place) {
    onSelect({ label, lat, lng });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      const place = places[active] ?? (query ? places[0] : undefined);
      if (place) select(place);
      return;
    }
    if (!places.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => event.key === "ArrowDown"
        ? (index + 1) % places.length
        : index <= 0 ? places.length - 1 : index - 1);
    }
  }

  const status = !query ? "" : query.length < 3 ? "Type at least 3 characters." : !current ? "Searching places…"
    : current.failed ? "Place search is unavailable. Try again or choose on the map."
      : !places.length ? "No matching places." : "";

  return (
    <div className="place-search">
      <Input
        type="search"
        role="combobox"
        aria-label={label}
        autoFocus
        aria-autocomplete="list"
        aria-expanded={places.length > 0}
        aria-controls={listId}
        aria-activedescendant={activeId}
        placeholder="Search a place or address"
        autoComplete="off"
        maxLength={120}
        value={input}
        onChange={(event) => {
          setActive(-1);
          setInput(event.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      {status && <p className="place-status" role="status">{status}</p>}
      <div id={listId} className="place-list" role="listbox" aria-label="Place results" hidden={!places.length}>
        {places.map((place, index) => (
          <button
            key={`${place.lat},${place.lng},${place.label}`}
            id={`${listId}-${index}`}
            type="button"
            role="option"
            aria-selected={active === index}
            tabIndex={-1}
            onClick={() => select(place)}
          >
            <span>{place.label}</span>
            {place.detail && <small>{place.detail}</small>}
          </button>
        ))}
      </div>
      {query && places.length > 0 && (
        <p className="place-attribution">
          <a href="https://photon.komoot.io/" target="_blank" rel="noreferrer">Photon</a>
          {" · "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
        </p>
      )}
    </div>
  );
}
