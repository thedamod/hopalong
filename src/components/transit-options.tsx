"use client";

import { Fragment, useEffect, useState } from "react";
import { lookupCache } from "@/lib/lookup-cache";
import { tripTime, type Direction, type Point } from "@/lib/trips";
import type { TransitLeg, TransitMode, TransitOption } from "@/lib/transit/types";

const schedules = lookupCache<TransitOption[]>(32);
type Track = TransitMode | "transfer";

function TransitStop({ name, arrival, departure, incoming, outgoing }: {
  name: string;
  arrival?: string | null;
  departure?: string | null;
  incoming?: Track;
  outgoing?: Track;
}) {
  const transferHere = incoming && outgoing && incoming !== "transfer" && outgoing !== "transfer";

  return (
    <li className="transit-stop">
      <span className="transit-stop-rail" aria-hidden="true">
        <span className="transit-rail-in" data-track={incoming} />
        <span className="transit-rail-out" data-track={outgoing} />
        <span className="transit-stop-dot" data-track={transferHere ? undefined : outgoing ?? incoming} data-transfer={transferHere || undefined} />
      </span>
      <span>
        {name}
        {transferHere && <small className="transit-same-stop">Transfer</small>}
      </span>
      {(arrival || departure !== undefined) && <span className="transit-times">
        {arrival && <time dateTime={arrival}><span className="sr-only">Arrives </span>{tripTime(arrival)}</time>}
        {departure === null && <small>Check departure</small>}
        {departure && <time dateTime={departure}><span className="sr-only">Departs </span>{tripTime(departure)}</time>}
      </span>}
    </li>
  );
}

function TransitRoute({ legs }: { legs: TransitLeg[] }) {
  return (
    <ol className="transit-route" aria-label="Stops in travel order">
      {legs.map((leg, index) => {
        const previous = legs[index - 1];
        const next = legs[index + 1];
        const transferHere = next?.board === leg.alight;
        return (
          <Fragment key={`${leg.mode}:${leg.route}:${leg.board}:${leg.departure}`}>
            {previous?.alight !== leg.board && (
              <TransitStop name={leg.board} departure={leg.departure} incoming={previous && "transfer"} outgoing={leg.mode} />
            )}
            <TransitStop
              name={leg.alight}
              arrival={leg.arrival}
              departure={transferHere ? next.departure : undefined}
              incoming={leg.mode}
              outgoing={transferHere ? next.mode : next && "transfer"}
            />
            {next && !transferHere && <li className="transit-transfer">Transfer</li>}
          </Fragment>
        );
      })}
    </ol>
  );
}

export function TransitOptions({ point, direction, date, time }: { point: Point | null; direction: Direction; date: string; time: string }) {
  const timestamp = Date.parse(`${date}T${time}:00+05:30`);
  const body = point && Number.isFinite(timestamp) ? JSON.stringify({ point: { lat: point.lat, lng: point.lng, label: "Pin" }, direction, leavesAt: new Date(timestamp).toISOString() }) : null;
  const [result, setResult] = useState<{ query: string; options: TransitOption[] | null }>();
  const current = result?.query === body ? result : undefined;

  useEffect(() => {
    if (!body) return;
    const cached = schedules.get(body);
    if (cached) {
      const frame = requestAnimationFrame(() => setResult({ query: body, options: cached }));
      return () => cancelAnimationFrame(frame);
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/transit", {
          method: "POST", headers: { "Content-Type": "application/json" }, body, signal: controller.signal,
        });
        if (!response.ok) throw new Error("Transit lookup failed");
        const { options }: { options: TransitOption[] } = await response.json();
        if (!controller.signal.aborted) {
          schedules.set(body, options);
          setResult({ query: body, options });
        }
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
          <article className="transit-option" key={option.legs.map((leg) => `${leg.mode}:${leg.route}:${leg.board}:${leg.departure}`).join("/")}>
            <div className="transit-option-heading">
              <strong className="transit-services">
                {option.legs.map((leg, index) => (
                  <Fragment key={`${leg.mode}:${leg.route}:${leg.board}:${leg.departure}`}>
                    {index > 0 && <span className="transit-service-arrow">{" → "}</span>}
                    <span className="transit-service" data-track={leg.mode}>{leg.mode === "bus" ? "Bus" : "Metro"} {leg.route}</span>
                  </Fragment>
                ))}
              </strong>
              <span>{option.minutes === null ? "Arrival varies" : `~${option.minutes} min total`}</span>
            </div>
            <TransitRoute legs={option.legs} />
            {option.walkMinutes > 0 && <small className="transit-walk">~{option.walkMinutes} min walking</small>}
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
