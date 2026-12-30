import "server-only";
import { and, asc, eq, gt, inArray, isNotNull, isNull, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./index";
import { accountNotBlocked } from "./blocked-riders";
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

function pendingRows(ids?: string[]) {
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
      eq(organizer.emailVerified, true), accountNotBlocked(host.userId), accountNotBlocked(guest.userId), sql`${organizer.email} ~* ${"^[a-z0-9._%+-]+@hyderabad[.]bits-pilani[.]ac[.]in$"}`, ids ? inArray(connection.id, ids) : undefined,
      notExists(db.select({ id: rideNotificationDelivery.connectionId }).from(rideNotificationDelivery)
        .where(eq(rideNotificationDelivery.connectionId, connection.id)))))
    .orderBy(asc(connection.createdAt), asc(connection.id));
}

export async function pendingNotificationIds(limit = 10) {
  await ensureRideNotificationTable();
  const pending = pendingRows().limit(limit).as("pending");
  const rows = await db.select({ id: pending.id }).from(pending);
  return rows.map((row) => row.id);
}

export async function claimRideNotifications(ids: string[]): Promise<RideNotification[]> {
  await ensureRideNotificationTable();
  const pending = (await pendingRows(ids)).filter((row) => verifiedCampusAddress(row.hostEmail));
  if (!pending.length) return [];
  // A simultaneous admin batch and post-response send may select the same
  // request. Only the worker that actually inserted its claim may send mail.
  const claims = await db.insert(rideNotificationDelivery)
    .values(pending.map(({ id }) => ({ connectionId: id })))
    .onConflictDoNothing().returning({ id: rideNotificationDelivery.connectionId });
  const claimed = new Set(claims.map(({ id }) => id));
  return pending.filter(({ id }) => claimed.has(id)).map(({ id, hostEmail, hostName, requesterName, direction, label, leavesAt }) => {
    const [from, to] = direction === "from-campus" ? [CAMPUS.label, label] : [label, CAMPUS.label];
    return { id, hostEmail, hostName, requesterName, from, to, leavesAt: leavesAt.toISOString() };
  });
}

export async function recordRideNotifications(results: { id: string; sent: boolean }[]) {
  if (!results.length) return;
  const sent = inArray(rideNotificationDelivery.connectionId, results.filter((row) => row.sent).map((row) => row.id));
  await db.update(rideNotificationDelivery).set({
    status: sql`case when ${sent} then 'sent' else 'failed' end`,
    sentAt: sql`case when ${sent} then now() end`,
  }).where(inArray(rideNotificationDelivery.connectionId, results.map(({ id }) => id)));
}
