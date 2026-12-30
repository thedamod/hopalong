import { and, asc, desc, eq, exists, gt, inArray, isNotNull, isNull, lte, ne, notExists, or, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./index";
import { accountNotBlocked } from "./blocked-riders";
import { departureMinutesApart, MATCH_WINDOW_MINUTES } from "../ride-suggestions";
import { connection, profile, trip, user } from "./schema";
import { CAMPUS, CAMPUS_TIME_ZONE, DAYS_AHEAD, distanceKm, findNearbyStops, MATCH_KM, rideSummary, stopError, type Connection, type Draft, type Match, type Trip, type Workspace } from "../trips";

const first = alias(trip, "first_trip");
const second = alias(trip, "second_trip");

function hostedRequests(hostId: SQLWrapper | string) {
  const guest = alias(trip, "guest_trip");
  return sql`
    from ${connection}
    join ${trip} as guest_trip on ${guest.id} = case
      when ${connection.tripA} = ${hostId} then ${connection.tripB} else ${connection.tripA} end
    where (${connection.tripA} = ${hostId} or ${connection.tripB} = ${hostId})
      and ${connection.requesterId} = ${guest.userId}
      and ${guest.cancelledAt} is null and ${accountNotBlocked(guest.userId)}
  `;
}

function vacancies(host: { id: SQLWrapper; seatCapacity: SQLWrapper }) {
  return sql<number | null>`case when ${host.seatCapacity} is not null then ${host.seatCapacity} - (
    select count(*)::int ${hostedRequests(host.id)} and ${connection.status} = 'accepted'
  ) end`;
}

function existingRequest(hostId: SQLWrapper | string, userId: string) {
  return sql`exists (select 1 ${hostedRequests(hostId)}
    and ${connection.requesterId} = ${userId} and ${connection.status} in ('pending', 'accepted'))`;
}

function serialize(row: typeof trip.$inferSelect, availableSeats: number | null): Trip {
  return {
    id: row.id,
    point: { label: row.label, lat: row.lat, lng: row.lng },
    stops: row.stops,
    direction: row.direction,
    leavesAt: row.leavesAt.toISOString(),
    cancelled: row.cancelledAt !== null,
    upcoming: stillUpcoming(row),
    availableSeats: availableSeats === null ? null : Math.max(0, availableSeats),
  };
}

export class RideError extends Error {}

// Every trip references a rider profile with a non-null, validated phone.
// Let the existing FK gate inserts atomically. Operations on existing rides
// already require ownership or membership through those same trips.
export function missingRiderProfile(error: unknown) {
  const cause = error instanceof Error ? error.cause : null;
  return cause instanceof Error && "code" in cause && cause.code === "23503" &&
    "constraint" in cause && cause.constraint === "trip_user_id_rider_profile_user_id_fk";
}

function departure(draft: Draft) {
  const date = new Date(draft.leavesAt);
  const now = Date.now();
  if (date.getTime() <= now || date.getTime() > now + DAYS_AHEAD * 86400000) {
    throw new RideError("Choose a departure in the next 30 days.");
  }
  if (distanceKm(draft.point, CAMPUS) < 0.35) {
    throw new RideError("Choose an off-campus location at least 350 m from the main gate.");
  }
  return date;
}

export async function riderPhone(userId: string) {
  const [row] = await db.select({ phone: profile.phone }).from(profile).where(eq(profile.userId, userId));
  return row?.phone ?? null;
}

export async function savePhone(userId: string, phone: string) {
  await db.insert(profile).values({ userId, phone }).onConflictDoUpdate({ target: profile.userId, set: { phone } });
}

export async function searchRides(userId: string, draft: Draft, targetId?: string): Promise<Match[]> {
  const date = departure(draft);
  const availableSeats = vacancies(trip);
  const originLat = draft.point.lat;
  const originLng = draft.point.lng;
  function distance(lat: SQLWrapper, lng: SQLWrapper) {
    return sql`12742 * asin(sqrt(least(1, power(sin(radians(${lat} - ${originLat}::float8) / 2), 2)
      + cos(radians(${lat})) * cos(radians(${originLat}::float8)) * power(sin(radians(${lng} - ${originLng}::float8) / 2), 2))))`;
  }
  const nearest = sql<number>`least(
    ${distance(trip.lat, trip.lng)},
    (select min(${distance(sql`(point->>'lat')::float8`, sql`(point->>'lng')::float8`)})
      from jsonb_array_elements(${trip.stops}) as waypoint(point))
  )`;
  const timeDelta = sql<number>`abs(extract(epoch from (${trip.leavesAt} - ${date.toISOString()}::timestamptz)))`;
  // Keep close matches first and reserve the remaining slots for same-day options.
  const otherDayFallback = sql`(${timeDelta} > ${MATCH_WINDOW_MINUTES * 60}
    and (${trip.leavesAt} at time zone ${CAMPUS_TIME_ZONE})::date
      <> (${date.toISOString()}::timestamptz at time zone ${CAMPUS_TIME_ZONE})::date)`;
  // A profile with no matches still returns one row. This replaces the
  // separate phone lookup on every search, estimate and background refresh.
  const results = await db.select({ trip, name: user.name, availableSeats }).from(profile)
    .leftJoin(trip, and(
      targetId ? eq(trip.id, targetId) : undefined,
      eq(trip.direction, draft.direction),
      isNotNull(trip.seatCapacity),
      ne(trip.userId, userId),
      accountNotBlocked(trip.userId),
      isNull(trip.cancelledAt),
      gt(trip.leavesAt, new Date()),
      gt(availableSeats, 0),
      sql`not ${existingRequest(trip.id, userId)}`,
      lte(nearest, MATCH_KM),
      notExists(db.select({ id: connection.id }).from(connection).where(or(
        and(eq(connection.tripA, draft.id), eq(connection.tripB, trip.id)),
        and(eq(connection.tripB, draft.id), eq(connection.tripA, trip.id)),
      ))),
    ))
    .leftJoin(user, eq(user.id, trip.userId))
    .where(eq(profile.userId, userId))
    .orderBy(...(targetId ? [] : [otherDayFallback, timeDelta, nearest, trip.id]))
    .limit(targetId ? 1 : 30);
  if (!results.length) throw new RideError("Add your phone number to continue.");
  return results.flatMap((row) => {
    if (!row.trip || row.name === null) return [];
    const ride = serialize(row.trip, row.availableSeats);
    const nearby = findNearbyStops(draft.point, ride);
    return nearby.length ? [{
      ...ride, nearby, name: row.name,
      minutes: departureMinutesApart(row.trip.leavesAt.getTime(), date.getTime()),
    }] : [];
  });
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function tripValues(userId: string, draft: Draft, seatCapacity: number | null) {
  const leavesAt = departure(draft);
  const stops = draft.stops ?? [];
  for (const [index, stop] of stops.entries()) {
    const error = stopError(stop, draft.point, stops.slice(0, index));
    if (error) throw new RideError(error);
  }
  return {
    id: draft.id, userId, direction: draft.direction, leavesAt,
    label: draft.point.label, lat: draft.point.lat, lng: draft.point.lng, stops, seatCapacity,
  };
}

function sameDraft(existing: typeof trip.$inferSelect, draft: ReturnType<typeof tripValues>) {
  return existing.userId === draft.userId && !existing.cancelledAt && existing.direction === draft.direction &&
    existing.leavesAt.getTime() === draft.leavesAt.getTime() && existing.lat === draft.lat &&
    existing.lng === draft.lng && existing.label === draft.label &&
    existing.stops.length === draft.stops.length && existing.stops.every((stop, index) =>
      stop.label === draft.stops[index].label && stop.lat === draft.stops[index].lat && stop.lng === draft.stops[index].lng);
}

export async function publishRide(userId: string, draft: Draft, seatCapacity: number) {
  const values = tripValues(userId, draft, seatCapacity);
  // An existing request-only trip can be published exactly once. Check the
  // original owner, itinerary and departure under the conflict row lock.
  const [published] = await db.insert(trip).values(values).onConflictDoUpdate({
    target: trip.id, set: { seatCapacity },
    setWhere: and(
      eq(trip.userId, userId), isNull(trip.cancelledAt), gt(trip.leavesAt, new Date()),
      isNull(trip.seatCapacity),
      sql`(${trip.direction}, ${trip.leavesAt}, ${trip.label}, ${trip.lat}, ${trip.lng}, ${trip.stops})
          = (excluded.direction, excluded.leaves_at, excluded.label, excluded.lat, excluded.lng, excluded.stops)`,
    ),
  }).returning({ id: trip.id });
  if (published) return;
  // Only a retry or a conflict needs another read. Don't update an already
  // published ride just to acknowledge an idempotent retry.
  const [existing] = await db.select().from(trip).where(and(eq(trip.id, draft.id), eq(trip.userId, userId)));
  if (!existing || !sameDraft(existing, values)) throw new RideError("This trip has changed. Update the form and try again.");
  if (!stillUpcoming(existing) || existing.seatCapacity !== seatCapacity) {
    throw new RideError("This ride is already posted or is no longer available.");
  }
}

function stillUpcoming(row: Pick<typeof trip.$inferSelect, "cancelledAt" | "leavesAt">) {
  return !row.cancelledAt && row.leavesAt.getTime() > Date.now();
}

export async function requestRide(userId: string, draft: Draft, targetId: string, stopIndex: number) {
  const own = tripValues(userId, draft, null);
  return db.transaction(async (tx) => {
    await tx.insert(trip).values(own).onConflictDoNothing();
    const [tripA, tripB] = [own.id, targetId].sort();
    const locked = await tx.select().from(trip).where(inArray(trip.id, [tripA, tripB])).orderBy(asc(trip.id)).for("update");
    const source = locked.find((row) => row.id === own.id);
    const target = locked.find((row) => row.id === targetId);
    if (!source || !sameDraft(source, own)) throw new RideError("This trip has changed. Update the form and try again.");
    if (!target || target.userId === userId || !stillUpcoming(source) || !stillUpcoming(target) ||
        source.direction !== target.direction ||
        !findNearbyStops({ label: own.label, lat: own.lat, lng: own.lng }, {
          point: { label: target.label, lat: target.lat, lng: target.lng }, stops: target.stops,
        }).some((stop) => stop.index === stopIndex)) {
      throw new RideError("That ride is no longer a match. Search again.");
    }
    // Take a fresh snapshot after acquiring both trip locks. A concurrent
    // approval or duplicate submission may have committed while we waited.
    const [state] = await tx.select({
      requesterId: connection.requesterId, stopIndex: connection.stopIndex,
      duplicate: existingRequest(trip.id, userId), seats: vacancies(trip),
    }).from(trip)
      .leftJoin(connection, and(eq(connection.tripA, tripA), eq(connection.tripB, tripB)))
      .where(and(eq(trip.id, targetId), accountNotBlocked(trip.userId)));
    if (!state) throw new RideError("That ride is no longer available.");
    if (state.requesterId !== null) {
      if (state.requesterId === userId && state.stopIndex === stopIndex) return;
      throw new RideError("A request already exists for this ride.");
    }
    if (state.duplicate) throw new RideError("You already requested a seat on this ride.");
    requireVacancy(state.seats);
    const [created] = await tx.insert(connection).values({ tripA, tripB, requesterId: userId, stopIndex })
      .returning({ id: connection.id });
    // The notification claim looks up verified recipients after the transaction.
    return created;
  });
}

function requireVacancy(seats: number | null) {
  if (!seats || seats < 1) throw new RideError("This ride has no open seats.");
}

export async function cancelRide(userId: string, id: string) {
  const now = new Date();
  const host = alias(trip, "requested_trip");
  const activeRequest = db.select({ id: connection.id }).from(connection)
    .innerJoin(host, or(
      and(eq(connection.tripA, trip.id), eq(connection.tripB, host.id)),
      and(eq(connection.tripB, trip.id), eq(connection.tripA, host.id)),
    ))
    .where(and(eq(connection.requesterId, userId), inArray(connection.status, ["pending", "accepted"]),
      isNull(host.cancelledAt), gt(host.leavesAt, now)));
  const rows = await db.update(trip).set({ cancelledAt: now })
    .where(and(eq(trip.id, id), eq(trip.userId, userId), isNull(trip.cancelledAt),
      or(gt(trip.leavesAt, now), exists(activeRequest))))
    .returning({ id: trip.id });
  if (!rows.length) throw new RideError("This trip can no longer be cancelled.");
}

function connectionScope(userId: string) {
  return and(or(eq(first.userId, userId), eq(second.userId, userId)), accountNotBlocked(first.userId), accountNotBlocked(second.userId));
}

function connectionRows(userId: string) {
  return db.select({ connection, first, second, firstSeats: vacancies(first), secondSeats: vacancies(second), name: user.name }).from(connection)
    .innerJoin(first, eq(first.id, connection.tripA))
    .innerJoin(second, eq(second.id, connection.tripB))
    .innerJoin(user, eq(user.id, sql`case when ${first.userId} = ${userId} then ${second.userId} else ${first.userId} end`));
}

// Email links are read-only until the authenticated host confirms the decision.
export async function incomingRideRequest(userId: string, id: string) {
  const host = alias(trip, "host");
  const guest = alias(trip, "guest");
  const [row] = await db.select({
    id: connection.id, status: connection.status, name: user.name,
    direction: host.direction, label: host.label, leavesAt: host.leavesAt,
    hostCancelled: host.cancelledAt, guestCancelled: guest.cancelledAt, availableSeats: vacancies(host),
  }).from(connection)
    .innerJoin(host, and(eq(host.userId, userId), or(eq(host.id, connection.tripA), eq(host.id, connection.tripB))))
    .innerJoin(guest, and(eq(guest.userId, connection.requesterId),
      eq(guest.id, sql`case when ${host.id} = ${connection.tripA} then ${connection.tripB} else ${connection.tripA} end`)))
    .innerJoin(user, eq(user.id, guest.userId))
    .where(and(eq(connection.id, id), ne(connection.requesterId, userId), accountNotBlocked(guest.userId)));
  if (!row) return null;
  const [from, to] = row.direction === "from-campus"
    ? [CAMPUS.label, row.label] : [row.label, CAMPUS.label];
  return {
    id: row.id, name: row.name, from, to, leavesAt: row.leavesAt.toISOString(),
    status: row.status, active: !row.hostCancelled && !row.guestCancelled && row.leavesAt.getTime() > Date.now(),
    availableSeats: row.availableSeats,
  };
}

export async function listWorkspace(userId: string): Promise<Workspace | null> {
  const [trips, connections] = await Promise.all([
    // An onboarded rider with no trips still has a profile row. Don't read their phone.
    db.select({ trip, availableSeats: vacancies(trip) }).from(profile)
      .leftJoin(trip, eq(trip.userId, profile.userId)).where(eq(profile.userId, userId))
      .orderBy(desc(trip.leavesAt), trip.id).limit(100),
    connectionRows(userId).where(connectionScope(userId)).orderBy(desc(connection.createdAt), connection.id).limit(100),
  ]);
  if (!trips.length) return null;
  return {
    trips: trips.flatMap((row) => row.trip ? [serialize(row.trip, row.availableSeats)] : []),
    connections: connections.map((row): Connection => {
      const firstIsGuest = row.first.userId === row.connection.requesterId;
      const host = firstIsGuest ? row.second : row.first;
      const guest = firstIsGuest ? row.first : row.second;
      const meeting = row.connection.stopIndex === 0 ? host : host.stops[row.connection.stopIndex - 1];
      return {
        id: row.connection.id,
        ownTripId: row.first.userId === userId ? row.first.id : row.second.id,
        name: row.name,
        trip: rideSummary(row.first.userId === userId ? serialize(row.second, row.secondSeats) : serialize(row.first, row.firstSeats)),
        incoming: row.connection.requesterId !== userId,
        status: row.connection.status,
        active: stillUpcoming(host) && !guest.cancelledAt,
        rideLeavesAt: host.leavesAt.toISOString(),
        hostSeats: firstIsGuest ? row.secondSeats : row.firstSeats,
        meetingStop: meeting ? { label: meeting.label } : null,
      };
    }),
  };
}

// Only lock trips, in the same order as requestRide. Decisions read the
// current status and seats in a fresh snapshot after acquiring these locks.
export function lockRequestTrips(tx: Transaction, id: string) {
  return tx.select({
    id: trip.id, userId: trip.userId, requesterId: connection.requesterId,
    cancelledAt: trip.cancelledAt, leavesAt: trip.leavesAt, seatCapacity: trip.seatCapacity,
  }).from(connection)
    .innerJoin(trip, or(eq(trip.id, connection.tripA), eq(trip.id, connection.tripB)))
    .where(eq(connection.id, id)).orderBy(asc(trip.id)).for("update", { of: trip });
}

export async function decideRide(userId: string, id: string, status: "accepted" | "declined") {
  await db.transaction(async (tx) => {
    const locked = await lockRequestTrips(tx, id);
    const host = locked.find((row) => row.userId === userId && row.userId !== row.requesterId);
    const guest = locked.find((row) => row.userId === row.requesterId);
    if (!host || !guest || !stillUpcoming(host) || guest.cancelledAt) {
      throw new RideError("This request is no longer available.");
    }
    const [current] = await tx.select({
      status: connection.status, seats: status === "accepted" ? vacancies(trip) : sql<null>`null`,
    }).from(connection).innerJoin(trip, eq(trip.id, host.id)).where(and(eq(connection.id, id), accountNotBlocked(guest.userId)));
    if (!current) throw new RideError("This request is no longer available.");
    if (current?.status === status) return;
    if (current?.status !== "pending") throw new RideError("This request has already been answered.");
    if (status === "accepted") requireVacancy(current.seats);
    await tx.update(connection).set({ status }).where(eq(connection.id, id));
  });
}

export async function readContact(userId: string, id: string) {
  const now = new Date();
  const [row] = await db.select({ phone: profile.phone }).from(connection)
    .innerJoin(first, eq(first.id, connection.tripA))
    .innerJoin(second, eq(second.id, connection.tripB))
    .innerJoin(profile, eq(profile.userId, sql`case when ${first.userId} = ${userId} then ${second.userId} else ${first.userId} end`))
    .where(and(
      eq(connection.id, id), connectionScope(userId), eq(connection.status, "accepted"),
      isNull(first.cancelledAt), isNull(second.cancelledAt),
      gt(sql`case when ${first.userId} = ${connection.requesterId} then ${second.leavesAt} else ${first.leavesAt} end`, now),
    ));
  if (!row) throw new RideError("Contact sharing is unavailable for this trip.");
  return row.phone;
}
