import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./index";
import { isBlockedEmail } from "../blocked-access";
import { connection, trip, user } from "./schema";
import { lockRequestTrips, RideError } from "./rides";

export const ADMIN_RIDE_PAGE_SIZE = 50;
export type AdminRideFilter = "all" | "upcoming" | "past" | "cancelled";

export async function listAdminRides(page: number, filter: AdminRideFilter) {
  const now = new Date();
  const guest = alias(trip, "admin_guest");
  const requester = alias(user, "admin_requester");
  type Member = { id: string; name: string; email: string; status: "accepted" | "pending" };
  // Aggregate members on the paginated host query so ride rows aren't
  // duplicated over the wire and both lists share the same snapshot.
  const members = sql<Member[]>`coalesce((
    select json_agg(json_build_object('id', ${connection.id}, 'name', ${requester.name},
      'email', ${requester.email}, 'status', ${connection.status}) order by ${connection.createdAt}, ${connection.id})
    from ${connection}
    join ${trip} as admin_guest on ${guest.id} = case when ${connection.tripA} = ${trip.id}
      then ${connection.tripB} else ${connection.tripA} end
    join ${user} as admin_requester on ${requester.id} = ${guest.userId}
    where (${connection.tripA} = ${trip.id} or ${connection.tripB} = ${trip.id})
      and ${guest.userId} = ${connection.requesterId} and ${guest.cancelledAt} is null
      and ${connection.status} in ('pending', 'accepted')
  ), '[]'::json)`;
  const rows = await db.select({
    members,
    id: trip.id, direction: trip.direction, label: trip.label, stops: trip.stops,
    leavesAt: trip.leavesAt, seatCapacity: trip.seatCapacity, cancelledAt: trip.cancelledAt,
    organizerName: user.name, organizerEmail: user.email,
  }).from(trip).innerJoin(user, eq(trip.userId, user.id))
    .where(and(isNotNull(trip.seatCapacity),
      filter === "upcoming" ? and(isNull(trip.cancelledAt), gt(trip.leavesAt, now)) :
      filter === "past" ? and(isNull(trip.cancelledAt), lte(trip.leavesAt, now)) :
      filter === "cancelled" ? isNotNull(trip.cancelledAt) : undefined,
    ))
    .orderBy(filter === "upcoming" ? asc(trip.leavesAt) : desc(trip.leavesAt), asc(trip.id))
    .limit(ADMIN_RIDE_PAGE_SIZE + 1).offset((page - 1) * ADMIN_RIDE_PAGE_SIZE);
  const rides = rows.slice(0, ADMIN_RIDE_PAGE_SIZE);
  return {
    rides: rides.map((ride) => ({
      ...ride,
      active: !ride.cancelledAt && ride.leavesAt.getTime() > now.getTime(),
    })),
    hasMore: rows.length > ADMIN_RIDE_PAGE_SIZE,
  };
}

// A soft cancellation preserves the existing history and revokes new matches/requests.
export async function adminCancelRide(id: string) {
  const now = new Date();
  const rows = await db.update(trip).set({ cancelledAt: now })
    .where(and(eq(trip.id, id), isNotNull(trip.seatCapacity),
      isNull(trip.cancelledAt), gt(trip.leavesAt, now)))
    .returning({ id: trip.id });
  if (!rows.length) throw new RideError("This ride is no longer available to cancel.");
}

// Use the same trip lock order as requestRide and decideRide to serialize moderation
// with the organizer's approvals. Revoking an accepted request frees its seat.
export async function adminRemoveRider(rideId: string, connectionId: string) {
  await db.transaction(async (tx) => {
    const locked = await lockRequestTrips(tx, connectionId);
    if (!locked.length) throw new RideError("This rider is no longer on the ride.");
    const host = locked.find((row) => row.id === rideId && row.userId !== row.requesterId);
    const guest = locked.find((row) => row.userId === row.requesterId);
    if (!host || host.seatCapacity === null || host.cancelledAt || host.leavesAt.getTime() <= Date.now() ||
        !guest || guest.cancelledAt) {
      throw new RideError("This rider is no longer on an active ride.");
    }
    const removed = await tx.update(connection).set({ status: "declined" })
      .where(and(eq(connection.id, connectionId), inArray(connection.status, ["accepted", "pending"])))
      .returning({ id: connection.id });
    if (!removed.length) throw new RideError("This rider has already been removed.");
  });
}

// Preserve evidence, but cancel every uncancelled trip belonging to this exact
// blocked account, including request-only trips and past spam records.
export async function adminCancelBlockedAccountRides(email: string) {
  if (!isBlockedEmail(email, process.env.RYDE_BLOCKED_EMAILS)) throw new RideError("Account is not on the blocklist.");
  const target = email.trim().toLowerCase();
  const rows = await db.update(trip).set({ cancelledAt: new Date() })
    .where(and(isNull(trip.cancelledAt), inArray(trip.userId,
      db.select({ id: user.id }).from(user).where(sql`lower(trim(${user.email})) = ${target}`))))
    .returning({ published: trip.seatCapacity });
  return { published: rows.filter(row => row.published !== null).length, requests: rows.filter(row => row.published === null).length };
}
