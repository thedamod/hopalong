import "server-only";
import { and, asc, eq, gt, isNotNull, isNull, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./index";
import { connection, rideNotificationDelivery, trip, user } from "./schema";
import { CAMPUS } from "../trips";
import { verifiedCampusAddress, type RideNotification } from "../ride-email";

let ready: Promise<void> | undefined;

// The existing production database may predate this additive migration. Ensure
// the new delivery table only when notifications are enabled, with concurrent
// cold starts serialized by an advisory transaction lock.
export function ensureRideNotificationTable() {
  if (!ready) {
    ready = db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('ryde-notification-delivery-v1'))`);
      await tx.execute(sql`
        create table if not exists ride_notification_delivery (
          connection_id uuid primary key,
          attempted_at timestamptz not null default now(), sent_at timestamptz,
          status text not null default 'sending',
          constraint ride_notification_status check (status in ('sending','sent','failed','skipped')),
          constraint ride_notification_delivery_connection_id_ride_connection_id_fk
            foreign key (connection_id) references ride_connection(id) on delete cascade
        )
      `);
    }).catch(error => { ready = undefined; throw error; });
  }
  return ready;
}

const host = alias(trip, "notification_host");
const guest = alias(trip, "notification_guest");
const organizer = alias(user, "notification_organizer");
const requester = alias(user, "notification_requester");

function pendingRows(id?: string) {
  return db.select({
    id: connection.id, hostEmail: organizer.email, hostName: organizer.name,
    requesterName: requester.name, direction: host.direction, label: host.label,
    leavesAt: host.leavesAt,
  }).from(connection)
    .innerJoin(guest, and(or(eq(guest.id, connection.tripA), eq(guest.id, connection.tripB)), eq(guest.userId, connection.requesterId)))
    .innerJoin(host, or(and(eq(guest.id, connection.tripA), eq(host.id, connection.tripB)),
      and(eq(guest.id, connection.tripB), eq(host.id, connection.tripA))))
    .innerJoin(organizer, eq(organizer.id, host.userId))
    .innerJoin(requester, eq(requester.id, guest.userId))
    .where(and(eq(connection.status, "pending"), isNotNull(host.seatCapacity),
      isNull(host.cancelledAt), isNull(guest.cancelledAt), gt(host.leavesAt, new Date()),
      eq(organizer.emailVerified, true), sql`${organizer.email} ~* ${"^[a-z0-9._%+-]+@hyderabad[.]bits-pilani[.]ac[.]in$"}`, id ? eq(connection.id, id) : undefined,
      notExists(db.select({ id: rideNotificationDelivery.connectionId }).from(rideNotificationDelivery)
        .where(eq(rideNotificationDelivery.connectionId, connection.id)))))
    .orderBy(asc(connection.createdAt), asc(connection.id));
}

export async function pendingNotificationIds(limit = 10) {
  await ensureRideNotificationTable();
  return (await pendingRows().limit(limit)).map(row => row.id);
}

export async function claimRideNotification(id: string): Promise<RideNotification | null> {
  await ensureRideNotificationTable();
  const [row] = await pendingRows(id).limit(1);
  if (!row || !verifiedCampusAddress(row.hostEmail)) return null;
  const [claim] = await db.insert(rideNotificationDelivery).values({ connectionId: id }).onConflictDoNothing()
    .returning({ id: rideNotificationDelivery.connectionId });
  if (!claim) return null;
  const [from, to] = row.direction === "from-campus" ? [CAMPUS.label, row.label] : [row.label, CAMPUS.label];
  return { id, hostEmail: row.hostEmail, hostName: row.hostName, requesterName: row.requesterName,
    from, to, leavesAt: row.leavesAt.toISOString() };
}

export async function recordRideNotification(id: string, status: "sent" | "failed") {
  await db.update(rideNotificationDelivery).set({ status, sentAt: status === "sent" ? new Date() : null })
    .where(eq(rideNotificationDelivery.connectionId, id));
}
