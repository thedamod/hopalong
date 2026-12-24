"use client";

import { createCollection, useLiveQuery } from "@tanstack/react-db";
import { queryCollectionOptions } from "@tanstack/query-db-collection";
import { QueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { answerRide, removeRide, revealContact } from "@/app/ride-actions";
import { authClient } from "@/lib/auth-client";
import { endpoints, tripDate, tripTime, type Connection, type Trip, type Workspace } from "@/lib/trips";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

export function RideRow({ trip, children, person, status, detail }: { trip: Trip; children?: ReactNode; person?: string; status?: string; detail?: string }) {
  const [from, to] = endpoints(trip.direction, trip.point);
  return (
    <article className="ride-row">
      <div className="ride-route">
        <h3>{from.label}<span className="route-arrow" aria-label="to">→</span>{to.label}</h3>
        {(person || detail) && <p>{[person, detail].filter(Boolean).join(" · ")}</p>}
      </div>
      <time className="ride-time" dateTime={trip.leavesAt}>{tripDate(trip.leavesAt)} · {tripTime(trip.leavesAt)}</time>
      {(status || children) && <div className="ride-actions">{status && <span>{status}</span>}{children}</div>}
    </article>
  );
}

type Entry = { id: string; kind: "trip"; value: Trip } | { id: string; kind: "connection"; value: Connection };

export function RideWorkspace({ userId, onUseTrip }: { userId: string; onUseTrip: (trip: Trip) => void }) {
  const [collection] = useState(() => createCollection(queryCollectionOptions({
    queryKey: ["workspace", userId],
    queryClient: new QueryClient(),
    queryFn: async (): Promise<Entry[]> => {
      const response = await fetch("/api/workspace", { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load your trips.");
      const workspace: Workspace = await response.json();
      return [
        ...workspace.trips.map((value): Entry => ({ id: `trip-${value.id}`, kind: "trip", value })),
        ...workspace.connections.map((value): Entry => ({ id: `connection-${value.id}`, kind: "connection", value })),
      ];
    },
    getKey: (entry) => entry.id,
    refetchInterval: 15000,
    retry: false,
  })));
  const feed = useLiveQuery(collection);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cancel, setCancel] = useState<Trip | null>(null);
  const [contact, setContact] = useState<{ phone: string; name: string } | null>(null);
  const trips = (feed.data ?? []).flatMap((entry) => entry.kind === "trip" ? [entry.value] : []);
  const connections = (feed.data ?? []).flatMap((entry) => entry.kind === "connection" ? [entry.value] : []);

  async function mutate(action: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setBusy(true);
    setError("");
    try {
      const result = await action();
      if (!result.ok) { setError(result.error); return; }
      setCancel(null);
      await collection.utils.refetch();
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

  if (feed.isLoading) return <p className="empty-message" role="status">Loading your trips…</p>;
  if (feed.isLoadingError && !feed.data?.length) return <div className="empty-message" role="alert">
    Could not load your trips.
    <Button variant="outline" onClick={() => void collection.utils.refetch()}>Try again</Button>
  </div>;

  if (!trips.length && !connections.length) return null;

  return (
    <div className="workspace-sections" id="my-trips">
      {error && <p className="inline-error" role="alert">{error}</p>}
      {trips.length > 0 && <section>
        <div className="section-heading"><h2>My trips</h2></div>
        <div className="ride-list">
          {trips.map((trip) => {
            const active = trip.upcoming;
            return <RideRow key={trip.id} trip={trip} status={trip.cancelled ? "Cancelled" : active ? "Upcoming" : "Past trip"}>
              {active && <><Button variant="ghost" size="sm" onClick={() => setCancel(trip)}>Cancel</Button>
                <Button variant="outline" size="sm" onClick={() => onUseTrip(trip)}>Find matches</Button></>}
            </RideRow>;
          })}
        </div>
      </section>}
      {connections.length > 0 && <section>
        <div className="section-heading"><h2>Connections</h2></div>
        <div className="ride-list">
          {connections.map((item) => {
            const status = !item.active ? "Trip closed" : item.status === "accepted" ? "Connected" : item.status === "declined" ? "Declined" : item.incoming ? "Incoming request" : "Awaiting approval";
            return <RideRow key={item.id} trip={item.trip} person={item.name} status={status}>
              {item.active && item.status === "pending" && item.incoming && <>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void mutate(() => answerRide(item.id, "declined"))}>Decline</Button>
                <Button size="sm" disabled={busy} onClick={() => void mutate(() => answerRide(item.id, "accepted"))}>Accept & share</Button>
              </>}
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
    </div>
  );
}

export function SignOutButton({ onDone, onError }: { onDone: () => void; onError: () => void }) {
  const router = useRouter();
  return <Button variant="ghost" onClick={async () => {
    const { error } = await authClient.signOut();
    if (error) onError();
    else { onDone(); router.refresh(); }
  }}>Sign out</Button>;
}
