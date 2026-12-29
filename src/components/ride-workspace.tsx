"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { answerRide, removeRide, revealContact } from "@/app/ride-actions";
import { feedReader, pollVisible } from "@/lib/polling";
import { endpoints, tripDate, tripTime, type Connection, type RideSummary, type Trip, type Workspace } from "@/lib/trips";
import { Button } from "./ui/button";

const RideDialog = dynamic(() => import("./ride-dialog"));

export function RideRow({ trip, children, person, status, detail, extra, leavesAt = trip.leavesAt }: { trip: RideSummary; children?: ReactNode; person?: string; status?: string; detail?: string; extra?: ReactNode; leavesAt?: string }) {
  const [from, to] = endpoints(trip.direction, trip.point);
  const seats = trip.availableSeats;
  const seatLabel = trip.upcoming && seats !== null
    ? seats === 0 ? "Full" : `${seats} open ${seats === 1 ? "seat" : "seats"}`
    : null;
  const summary = [person, detail, seatLabel].filter(Boolean).join(" · ");
  return (
    <article className="ride-row">
      <div className="ride-route">
        <h3>{from.label}<span className="route-arrow" aria-label="to">→</span>{to.label}</h3>
        {trip.stops.length > 0 && <p>Via {trip.stops.map((stop) => stop.label).join(" → ")}</p>}
        {summary && <p>{summary}</p>}
        {extra}
      </div>
      <time className="ride-time" dateTime={leavesAt}>{tripDate(leavesAt)} · {tripTime(leavesAt)}</time>
      {(status || children) && <div className="ride-actions">{status && <span>{status}</span>}{children}</div>}
    </article>
  );
}

export function RideWorkspace({ refreshVersion, onUseTrip }: { refreshVersion: number; onUseTrip: (trip: Trip) => void }) {
  const section = useRef<HTMLElement>(null);
  // Both the validator and the last good result belong to this rider's mounted workspace.
  const [read] = useState(() => feedReader<Workspace>("/api/workspace"));
  const [data, setData] = useState<Workspace | null>();
  const pending = useRef<AbortController | null>(null);
  const refetch = useCallback(() => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    return read(controller.signal).then((next) => {
      if (next && !controller.signal.aborted) setData(next);
    }, () => {
      if (!controller.signal.aborted) setData((last) => last ?? null);
    }).finally(() => {
      if (pending.current === controller) pending.current = null;
    });
  }, [read]);

  useEffect(() => {
    void refetch();
    const dispose = pollVisible(async () => {
      if (!pending.current) await refetch();
    }, 15_000, 60_000, section.current);
    return () => {
      dispose();
      pending.current?.abort();
    };
  }, [refetch, refreshVersion]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cancel, setCancel] = useState<Trip | null>(null);
  const [contact, setContact] = useState<{ phone: string; name: string; trigger: HTMLButtonElement } | null>(null);
  const { trips = [], connections = [] } = data ?? {};

  async function mutate(action: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setBusy(true);
    setError("");
    try {
      const result = await action();
      if (!result.ok) { setError(result.error); return; }
      setCancel(null);
      await refetch();
    } finally { setBusy(false); }
  }

  async function showContact(connection: Connection, trigger: HTMLButtonElement) {
    setBusy(true);
    setError("");
    try {
      const result = await revealContact(connection.id);
      if (result.ok) setContact({ phone: result.value, name: connection.name, trigger });
      else setError(result.error);
    } finally { setBusy(false); }
  }

  const activeRequests = new Set(connections
    .filter((item) => item.active && !item.incoming && item.status !== "declined")
    .map((item) => item.ownTripId));

  return (
    <section ref={section} className="workspace-sections" id="my-trips" aria-labelledby="my-rides-title" tabIndex={-1}>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div>
        <div className="section-heading"><h2 id="my-rides-title">My rides</h2></div>
        {data === undefined && <p className="empty-message" role="status">Loading your rides…</p>}
        {data === null && <div className="empty-message" role="alert">
          Could not load your rides.{" "}
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
        </div>}
        {data && !trips.length && <p className="empty-message">No rides posted yet.</p>}
        {trips.length > 0 && <div className="ride-list">
          {trips.map((trip) => {
            const active = trip.upcoming;
            return <RideRow key={trip.id} trip={trip} status={trip.cancelled ? "Cancelled" : active ? trip.availableSeats === null ? "Request only" : "Upcoming" : "Past trip"}>
              {(active || activeRequests.has(trip.id)) &&
                <Button variant="ghost" size="sm" onClick={() => setCancel(trip)}>Cancel</Button>}
              {active && <Button variant="outline" size="sm" onClick={() => onUseTrip(trip)}>Find matches</Button>}
            </RideRow>;
          })}
        </div>}
      </div>
      {connections.length > 0 && <section>
        <div className="section-heading"><h2>Connections</h2></div>
        <div className="ride-list">
          {connections.map((item) => {
            const full = (item.hostSeats ?? 0) < 1;
            const status = !item.active ? "Trip closed" : item.status === "accepted" ? "Connected" : item.status === "declined" ? "Declined" : item.incoming ? full ? "Ride full" : "Incoming request" : "Awaiting approval";
            return <RideRow key={item.id} trip={item.trip} person={item.name} status={status} leavesAt={item.rideLeavesAt}
              detail={item.meetingStop ? `${item.trip.direction === "to-campus" ? "Pickup" : "Drop-off"} · ${item.meetingStop.label}` : undefined}>
              {item.active && item.status === "pending" && item.incoming && <>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void mutate(() => answerRide(item.id, "declined"))}>Decline</Button>
                <Button size="sm" disabled={busy || full} onClick={() => void mutate(() => answerRide(item.id, "accepted"))}>Approve & share</Button>
              </>}
              {item.status === "accepted" && <Button size="sm" asChild><Link prefetch={false} href={`/messages?chat=${item.id}`}>Message</Link></Button>}
              {item.active && item.status === "accepted" && <Button size="sm" variant="outline" disabled={busy} onClick={(event) => void showContact(item, event.currentTarget)}>Contact</Button>}
            </RideRow>;
          })}
        </div>
      </section>}
      {cancel && <RideDialog
        title="Cancel this trip?"
        description="Riders will no longer be able to match or view shared contacts for this trip."
        onClose={() => { if (!busy) setCancel(null); }}
        footer={<>
          <Button variant="outline" disabled={busy} onClick={() => setCancel(null)}>Keep trip</Button>
          <Button variant="destructive" disabled={busy} onClick={() => void mutate(() => removeRide(cancel.id))}>Cancel trip</Button>
        </>}
      />}
      {contact && <RideDialog
        title={`Contact ${contact.name}`}
        description="Coordinate your pickup and fare directly with your ride partner."
        returnFocus={contact.trigger}
        onClose={() => setContact(null)}
        footer={<>
          <Button variant="outline" asChild><a href={`tel:${contact.phone}`}>Call</a></Button>
          <Button asChild><a href={`https://wa.me/${contact.phone.slice(1)}`} target="_blank" rel="noreferrer">Open WhatsApp</a></Button>
        </>}
      >
        <div className="contact-number">{contact.phone}</div>
      </RideDialog>}
    </section>
  );
}
