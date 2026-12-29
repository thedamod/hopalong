import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./index";
import { connection, trip, user } from "./schema";
import { RideError } from "./rides";

export const ADMIN_RIDE_PAGE_SIZE = 50;
export type AdminRideFilter = "all" | "upcoming" | "past" | "cancelled";

export async function listAdminRides(page: number, filter: AdminRideFilter) {
  const now = new Date();
  const rows = await db.select({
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
  if (!rides.length) return { rides: [], hasMore: false };

  const host = alias(trip, "admin_host");
  const guest = alias(trip, "admin_guest");
  const members = await db.select({
    rideId: host.id, id: connection.id, name: user.name, email: user.email, status: connection.status,
  }).from(connection)
    .innerJoin(guest, and(
      or(eq(guest.id, connection.tripA), eq(guest.id, connection.tripB)),
      eq(guest.userId, connection.requesterId),
    ))
    .innerJoin(host, and(
      or(eq(host.id, connection.tripA), eq(host.id, connection.tripB)),
      // The guest owns one trip; the other trip is the hosted ride.
      or(and(eq(guest.id, connection.tripA), eq(host.id, connection.tripB)),
         and(eq(guest.id, connection.tripB), eq(host.id, connection.tripA))),
    ))
    .innerJoin(user, eq(user.id, guest.userId))
    .where(and(inArray(host.id, rides.map((ride) => ride.id)), isNull(guest.cancelledAt),
      inArray(connection.status, ["pending", "accepted"])))
    .orderBy(asc(connection.createdAt), asc(connection.id));
  const membersByRide = new Map<string, typeof members>();
  for (const member of members) {
    const group = membersByRide.get(member.rideId);
    if (group) group.push(member);
    else membersByRide.set(member.rideId, [member]);
  }
  return {
    rides: rides.map((ride) => ({
      ...ride,
      active: !ride.cancelledAt && ride.leavesAt.getTime() > now.getTime(),
      members: membersByRide.get(ride.id) ?? [],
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
    const [request] = await tx.select().from(connection).where(eq(connection.id, connectionId));
    if (!request) throw new RideError("This rider is no longer on the ride.");
    const locked = await tx.select().from(trip)
      .where(inArray(trip.id, [request.tripA, request.tripB])).orderBy(asc(trip.id)).for("update");
    const host = locked.find((row) => row.id === rideId && row.userId !== request.requesterId);
    const guest = locked.find((row) => row.userId === request.requesterId);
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
