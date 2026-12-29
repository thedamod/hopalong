"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { answerRide, removeRide, revealContact } from "@/app/ride-actions";
import { feedReader, pollVisible } from "@/lib/polling";
import { endpoints, tripDate, tripTime, type Connection, type RideSummary, type Trip, type Workspace } from "@/lib/trips";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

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

export function RideWorkspace({ userId, queryClient, onUseTrip }: { userId: string; queryClient: QueryClient; onUseTrip: (trip: Trip) => void }) {
  const section = useRef<HTMLElement>(null);
  const [read] = useState(() => feedReader<Workspace>("/api/workspace"));
  const feed = useQuery({
    queryKey: ["workspace", userId],
    queryFn: async ({ signal, queryKey }) => {
      const data = await read(signal);
      return data ?? queryClient.getQueryData<Workspace>(queryKey)!;
    },
    retry: false,
    staleTime: 15_000,
  }, queryClient);
  const { refetch } = feed;
  useEffect(() => pollVisible(async () => {
    await refetch({ cancelRefetch: false });
  }, 15_000, 60_000, section.current), [refetch]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cancel, setCancel] = useState<Trip | null>(null);
  const [contact, setContact] = useState<{ phone: string; name: string } | null>(null);
  const { trips = [], connections = [] } = feed.data ?? {};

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

  async function showContact(connection: Connection) {
    setBusy(true);
    setError("");
    try {
      const result = await revealContact(connection.id);
      if (result.ok) setContact({ phone: result.value, name: connection.name });
      else setError(result.error);
    } finally { setBusy(false); }
  }

  const activeRequests = new Set(connections
    .filter((item) => item.active && !item.incoming && item.status !== "declined")
    .map((item) => item.ownTripId));
  const loadError = feed.isLoadingError;

  return (
    <section ref={section} className="workspace-sections" id="my-trips" aria-labelledby="my-rides-title" tabIndex={-1}>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div>
        <div className="section-heading"><h2 id="my-rides-title">My rides</h2></div>
        {feed.isLoading && <p className="empty-message" role="status">Loading your rides…</p>}
        {loadError && <div className="empty-message" role="alert">
          Could not load your rides.{" "}
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
        </div>}
        {!feed.isLoading && !loadError && !trips.length && <p className="empty-message">No rides posted yet.</p>}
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
              {item.active && item.status === "accepted" && <Button size="sm" variant="outline" disabled={busy} onClick={() => void showContact(item)}>Contact</Button>}
            </RideRow>;
          })}
        </div>
      </section>}
      <Dialog open={Boolean(cancel)} onOpenChange={(open) => { if (!open && !busy) setCancel(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Cancel this trip?</DialogTitle><DialogDescription>Riders will no longer be able to match or view shared contacts for this trip.</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setCancel(null)}>Keep trip</Button>
            <Button variant="destructive" disabled={busy} onClick={() => { if (cancel) void mutate(() => removeRide(cancel.id)); }}>Cancel trip</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(contact)} onOpenChange={(open) => { if (!open) setContact(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Contact {contact?.name}</DialogTitle><DialogDescription>Coordinate your pickup and fare directly with your ride partner.</DialogDescription></DialogHeader>
          {contact && <div className="contact-number">{contact.phone}</div>}
          {contact && <DialogFooter>
            <Button variant="outline" asChild><a href={`tel:${contact.phone}`}>Call</a></Button>
            <Button asChild><a href={`https://wa.me/${contact.phone.slice(1)}`} target="_blank" rel="noreferrer">Open WhatsApp</a></Button>
          </DialogFooter>}
        </DialogContent>
      </Dialog>
    </section>
  );
}

export function SignOutButton({ onDone, onError }: { onDone: () => void; onError: () => void }) {
  const router = useRouter();
  return <Button variant="ghost" onClick={async () => {
    try {
      const { authClient } = await import("@/lib/auth-client");
      const { error } = await authClient.signOut();
      if (error) onError();
      else { onDone(); router.refresh(); }
    } catch { onError(); }
  }}>Sign out</Button>;
}
