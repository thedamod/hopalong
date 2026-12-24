"use client";

import { useEffect, useState } from "react";
import { tripTime, type Direction, type Point } from "@/lib/trips";
import type { TransitOption } from "@/lib/transit/types";

export function TransitOptions({ point, direction, date, time }: { point: Point | null; direction: Direction; date: string; time: string }) {
  const timestamp = Date.parse(`${date}T${time}:00+05:30`);
  const body = point && Number.isFinite(timestamp) ? JSON.stringify({ point, direction, leavesAt: new Date(timestamp).toISOString() }) : null;
  const [result, setResult] = useState<{ query: string; options: TransitOption[] | null }>();
  const current = result?.query === body ? result : undefined;

  useEffect(() => {
    if (!body) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/transit", {
          method: "POST", headers: { "Content-Type": "application/json" }, body, signal: controller.signal,
        });
        if (!response.ok) throw new Error("Transit lookup failed");
        const { options }: { options: TransitOption[] } = await response.json();
        if (!controller.signal.aborted) setResult({ query: body, options });
      } catch {
        if (!controller.signal.aborted) setResult({ query: body, options: null });
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [body]);

  if (!point) return <p className="empty-message">Choose an off-campus stop to see schedules.</p>;
  if (!body) return <p className="empty-message">Choose a departure date and time.</p>;
  return (
    <div className="transit-options">
      {!current && <p className="empty-message" role="status">Looking up schedules…</p>}
      {current?.options === null && <p className="empty-message" role="status">Schedules are temporarily unavailable.</p>}
      {current?.options?.length === 0 && <p className="empty-message" role="status">No scheduled route found nearby within two hours of departure.</p>}
      <div className="transit-list">
        {current?.options?.map((option) => (
          <article className="transit-option" key={option.legs.map((leg) => `${leg.route}:${leg.departure}`).join("/")}>
            <div className="transit-option-heading">
              <strong>{option.legs.map((leg) => leg.mode === "bus" ? `Bus ${leg.route}` : `Metro ${leg.route}`).join(" → ")}</strong>
              <span>{option.minutes === null ? "Arrival varies" : `~${option.minutes} min total`}</span>
            </div>
            {option.legs.map((leg) => (
              <div className="transit-leg" key={`${leg.route}:${leg.departure}`}>
                <span>{leg.board} → {leg.alight}</span>
                <span>{leg.departure ? tripTime(leg.departure) : "Check departure at station"}{leg.arrival ? ` – ${tripTime(leg.arrival)}` : ""}</span>
              </div>
            ))}
            {option.walkMinutes > 0 && <small>~{option.walkMinutes} min walking</small>}
          </article>
        ))}
      </div>
      {!!current?.options?.length && <p className="transit-attribution">
        <a href="https://mobilitydatabase.org/feeds/gtfs/mdb-3361" target="_blank" rel="noreferrer">TGSRTC bus data</a>
        {current.options.some((option) => option.campusTimetable) && <>{" · "}<a href="https://www.bits-pilani.ac.in/hyderabad/campus-visit/" target="_blank" rel="noreferrer">BITS campus bus timetable</a></>}
        {" · "}
        <a href="https://hmrl.co.in/open-data/" target="_blank" rel="noreferrer">Contains data provided by Hyderabad Metro Rail Ltd.</a>
      </p>}
    </div>
  );
}
