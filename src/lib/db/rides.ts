import { and, asc, desc, eq, exists, gt, inArray, isNull, lte, ne, notExists, or, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./index";
import { departureMinutesApart } from "../ride-suggestions";
import { connection, profile, trip, user } from "./schema";
import { CAMPUS, DAYS_AHEAD, distanceKm, findNearbyStops, MATCH_KM, stopError, type Connection, type Draft, type Match, type Trip, type Workspace } from "../trips";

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
      and ${guest.cancelledAt} is null
  `;
}

function vacancies(host: { id: SQLWrapper; seatCapacity: SQLWrapper }) {
  return sql<number | null>`${host.seatCapacity} - (
    select count(*)::int ${hostedRequests(host.id)} and ${connection.status} = 'accepted'
  )`;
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

export async function searchRides(userId: string, draft: Draft): Promise<Match[]> {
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
  const results = await db.select({ trip, name: user.name, availableSeats }).from(trip)
    .innerJoin(user, eq(user.id, trip.userId))
    .where(and(
      eq(trip.direction, draft.direction),
      ne(trip.userId, userId),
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
    .orderBy(timeDelta, nearest, trip.id)
    .limit(30);
  return results.flatMap((row) => {
    const ride = serialize(row.trip, row.availableSeats);
    const nearby = findNearbyStops(draft.point, ride);
    return nearby.length ? [{
      ...ride, nearby, name: row.name,
      minutes: departureMinutesApart(row.trip.leavesAt.getTime(), date.getTime()),
    }] : [];
  });
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function insertTrip(tx: Transaction, userId: string, draft: Draft) {
  const leavesAt = departure(draft);
  const stops = draft.stops ?? [];
  for (const [index, stop] of stops.entries()) {
    const error = stopError(stop, draft.point, stops.slice(0, index));
    if (error) throw new RideError(error);
  }
  const [created] = await tx.insert(trip).values({
    id: draft.id, userId, direction: draft.direction, leavesAt,
    label: draft.point.label, lat: draft.point.lat, lng: draft.point.lng, stops, seatCapacity: null,
  }).onConflictDoNothing().returning();
  if (created) return created;
  const [existing] = await tx.select().from(trip).where(and(eq(trip.id, draft.id), eq(trip.userId, userId)));
  if (!existing || existing.cancelledAt || existing.direction !== draft.direction ||
      existing.leavesAt.getTime() !== leavesAt.getTime() || existing.lat !== draft.point.lat ||
      existing.lng !== draft.point.lng || existing.label !== draft.point.label ||
      existing.stops.length !== stops.length || existing.stops.some((stop, index) =>
        stop.label !== stops[index].label || stop.lat !== stops[index].lat || stop.lng !== stops[index].lng)) {
    throw new RideError("This trip has changed. Update the form and try again.");
  }
  return existing;
}

export async function publishRide(userId: string, draft: Draft, seatCapacity: number) {
  await db.transaction(async (tx) => {
    const own = await insertTrip(tx, userId, draft);
    const [published] = await tx.update(trip).set({ seatCapacity })
      .where(and(eq(trip.id, own.id), isNull(trip.seatCapacity), isNull(trip.cancelledAt), gt(trip.leavesAt, new Date())))
      .returning({ id: trip.id });
    if (!published) {
      const [existing] = await tx.select().from(trip).where(eq(trip.id, own.id));
      if (!existing || !stillUpcoming(existing) || existing.seatCapacity !== seatCapacity) {
        throw new RideError("This ride is already posted or is no longer available.");
      }
    }
  });
}

function stillUpcoming(row: typeof trip.$inferSelect) {
  return !row.cancelledAt && row.leavesAt.getTime() > Date.now();
}

export async function requestRide(userId: string, draft: Draft, targetId: string, stopIndex: number) {
  return db.transaction(async (tx) => {
    const own = await insertTrip(tx, userId, draft);
    const [tripA, tripB] = [own.id, targetId].sort();
    const locked = await tx.select().from(trip).where(inArray(trip.id, [tripA, tripB])).orderBy(asc(trip.id)).for("update");
    const source = locked.find((row) => row.id === own.id);
    const target = locked.find((row) => row.id === targetId);
    if (!source || !target || target.userId === userId || !stillUpcoming(source) || !stillUpcoming(target) ||
        source.direction !== target.direction ||
        !findNearbyStops({ label: own.label, lat: own.lat, lng: own.lng }, {
          point: { label: target.label, lat: target.lat, lng: target.lng }, stops: target.stops,
        }).some((stop) => stop.index === stopIndex)) {
      throw new RideError("That ride is no longer a match. Search again.");
    }
    const [existing] = await tx.select().from(connection).where(and(eq(connection.tripA, tripA), eq(connection.tripB, tripB)));
    if (existing) {
      if (existing.requesterId === userId && existing.stopIndex === stopIndex) return;
      throw new RideError("A request already exists for this ride.");
    }
    const [duplicate] = await tx.select({ found: existingRequest(targetId, userId) }).from(trip).where(eq(trip.id, targetId));
    if (duplicate?.found) throw new RideError("You already requested a seat on this ride.");
    await requireVacancy(tx, targetId);
    const [created] = await tx.insert(connection).values({ tripA, tripB, requesterId: userId, stopIndex })
      .returning({ id: connection.id });
    const [host] = await tx.select({ email: user.email, name: user.name, verified: user.emailVerified })
      .from(user).where(eq(user.id, target.userId));
    const [guest] = await tx.select({ name: user.name }).from(user).where(eq(user.id, userId));
    if (!host?.verified || !guest) return;
    const [from, to] = target.direction === "from-campus"
      ? [CAMPUS.label, target.label] : [target.label, CAMPUS.label];
    return {
      id: created.id, hostEmail: host.email, hostName: host.name, requesterName: guest.name,
      from, to, leavesAt: target.leavesAt.toISOString(),
    };
  });
}

async function requireVacancy(tx: Transaction, id: string) {
  const [ride] = await tx.select({ seats: vacancies(trip) }).from(trip).where(eq(trip.id, id));
  if (!ride?.seats || ride.seats < 1) throw new RideError("This ride has no open seats.");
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
  return or(eq(first.userId, userId), eq(second.userId, userId));
}

function connectionRows(userId: string) {
  return db.select({ connection, first, second, firstSeats: vacancies(first), secondSeats: vacancies(second), name: user.name }).from(connection)
    .innerJoin(first, eq(first.id, connection.tripA))
    .innerJoin(second, eq(second.id, connection.tripB))
    .innerJoin(user, eq(user.id, sql`case when ${first.userId} = ${userId} then ${second.userId} else ${first.userId} end`));
}

// Email links are read-only until the authenticated host confirms the decision.
export async function incomingRideRequest(userId: string, id: string) {
  const [row] = await connectionRows(userId).where(and(
    eq(connection.id, id), connectionScope(userId), ne(connection.requesterId, userId),
  ));
  if (!row) return null;
  const host = row.first.userId === userId ? row.first : row.second;
  const guest = row.first.userId === userId ? row.second : row.first;
  if (guest.userId !== row.connection.requesterId) return null;
  const [from, to] = host.direction === "from-campus"
    ? [CAMPUS.label, host.label] : [host.label, CAMPUS.label];
  return {
    id: row.connection.id, name: row.name, from, to, leavesAt: host.leavesAt.toISOString(),
    status: row.connection.status, active: stillUpcoming(host) && !guest.cancelledAt,
    availableSeats: row.first.userId === userId ? row.firstSeats : row.secondSeats,
  };
}

export async function listWorkspace(userId: string): Promise<Workspace> {
  const [trips, connections] = await Promise.all([
    db.select({ trip, availableSeats: vacancies(trip) }).from(trip).where(eq(trip.userId, userId)).orderBy(desc(trip.leavesAt)).limit(100),
    connectionRows(userId).where(connectionScope(userId)).orderBy(desc(connection.createdAt)).limit(100),
  ]);
  return {
    trips: trips.map((row) => serialize(row.trip, row.availableSeats)),
    connections: connections.map((row): Connection => {
      const firstIsGuest = row.first.userId === row.connection.requesterId;
      const host = firstIsGuest ? row.second : row.first;
      const guest = firstIsGuest ? row.first : row.second;
      return {
        id: row.connection.id,
        ownTripId: row.first.userId === userId ? row.first.id : row.second.id,
        name: row.name,
        trip: row.first.userId === userId ? serialize(row.second, row.secondSeats) : serialize(row.first, row.firstSeats),
        incoming: row.connection.requesterId !== userId,
        status: row.connection.status,
        active: stillUpcoming(host) && !guest.cancelledAt,
        rideLeavesAt: host.leavesAt.toISOString(),
        hostSeats: firstIsGuest ? row.secondSeats : row.firstSeats,
        meetingStop: [{ label: host.label, lat: host.lat, lng: host.lng }, ...host.stops][row.connection.stopIndex] ?? null,
      };
    }),
  };
}

export async function decideRide(userId: string, id: string, status: "accepted" | "declined") {
  await db.transaction(async (tx) => {
    const [request] = await tx.select().from(connection).where(eq(connection.id, id));
    if (!request) throw new RideError("This request is no longer available.");
    // Use the same lock order as requestRide, so simultaneous approvals share a seat count.
    const locked = await tx.select().from(trip)
      .where(inArray(trip.id, [request.tripA, request.tripB])).orderBy(asc(trip.id)).for("update");
    const host = locked.find((row) => row.userId === userId && row.userId !== request.requesterId);
    const guest = locked.find((row) => row.userId === request.requesterId);
    if (!host || !guest || !stillUpcoming(host) || guest.cancelledAt) {
      throw new RideError("This request is no longer available.");
    }
    const [current] = await tx.select({ status: connection.status }).from(connection).where(eq(connection.id, id));
    if (current?.status === status) return;
    if (current?.status !== "pending") throw new RideError("This request has already been answered.");
    if (status === "accepted") await requireVacancy(tx, host.id);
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
