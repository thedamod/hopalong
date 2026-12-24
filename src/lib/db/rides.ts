import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, ne, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./index";
import { connection, profile, trip, user } from "./schema";
import { CAMPUS, DAYS_AHEAD, distanceKm, MATCH_KM, MATCH_MINUTES, type Connection, type Draft, type Match, type Trip, type Workspace } from "../trips";

const minutesMs = MATCH_MINUTES * 60000;
const first = alias(trip, "first_trip");
const second = alias(trip, "second_trip");

function serialize(row: typeof trip.$inferSelect): Trip {
  return {
    id: row.id,
    point: { label: row.label, lat: row.lat, lng: row.lng },
    direction: row.direction,
    leavesAt: row.leavesAt.toISOString(),
    cancelled: row.cancelledAt !== null,
    upcoming: stillUpcoming(row),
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
  const originLat = draft.point.lat;
  const originLng = draft.point.lng;
  const km = sql<number>`12742 * asin(sqrt(least(1, power(sin(radians(${trip.lat} - ${originLat}::float8) / 2), 2)
    + cos(radians(${trip.lat})) * cos(radians(${originLat}::float8)) * power(sin(radians(${trip.lng} - ${originLng}::float8) / 2), 2))))`;
  const timeDelta = sql<number>`abs(extract(epoch from (${trip.leavesAt} - ${date.toISOString()}::timestamptz)))`;
  const results = await db.select({ trip, name: user.name, km }).from(trip)
    .innerJoin(user, eq(user.id, trip.userId))
    .where(and(
      eq(trip.direction, draft.direction),
      ne(trip.userId, userId),
      isNull(trip.cancelledAt),
      gt(trip.leavesAt, new Date()),
      gte(trip.leavesAt, new Date(date.getTime() - minutesMs)),
      lte(trip.leavesAt, new Date(date.getTime() + minutesMs)),
      lte(km, MATCH_KM),
      notExists(db.select({ id: connection.id }).from(connection).where(or(
        and(eq(connection.tripA, draft.id), eq(connection.tripB, trip.id)),
        and(eq(connection.tripB, draft.id), eq(connection.tripA, trip.id)),
      ))),
    ))
    .orderBy(timeDelta, km, trip.id)
    .limit(30);
  return results.map((row) => ({
    ...serialize(row.trip),
    name: row.name,
    km: row.km,
    minutes: Math.round(Math.abs(row.trip.leavesAt.getTime() - date.getTime()) / 60000),
  }));
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function insertTrip(tx: Transaction, userId: string, draft: Draft) {
  const leavesAt = departure(draft);
  const [created] = await tx.insert(trip).values({
    id: draft.id, userId, direction: draft.direction, leavesAt,
    label: draft.point.label, lat: draft.point.lat, lng: draft.point.lng,
  }).onConflictDoNothing().returning();
  if (created) return created;
  const [existing] = await tx.select().from(trip).where(and(eq(trip.id, draft.id), eq(trip.userId, userId)));
  if (!existing || existing.cancelledAt || existing.direction !== draft.direction ||
      existing.leavesAt.getTime() !== leavesAt.getTime() || existing.lat !== draft.point.lat ||
      existing.lng !== draft.point.lng || existing.label !== draft.point.label) {
    throw new RideError("This trip has changed. Update the form and try again.");
  }
  return existing;
}

export async function publishRide(userId: string, draft: Draft) {
  return db.transaction(async (tx) => serialize(await insertTrip(tx, userId, draft)));
}

function stillUpcoming(row: typeof trip.$inferSelect) {
  return !row.cancelledAt && row.leavesAt.getTime() > Date.now();
}

export async function requestRide(userId: string, draft: Draft, targetId: string) {
  return db.transaction(async (tx) => {
    const own = await insertTrip(tx, userId, draft);
    const [tripA, tripB] = [own.id, targetId].sort();
    const locked = await tx.select().from(trip).where(inArray(trip.id, [tripA, tripB])).orderBy(asc(trip.id)).for("update");
    const source = locked.find((row) => row.id === own.id);
    const target = locked.find((row) => row.id === targetId);
    if (!source || !target || target.userId === userId || !stillUpcoming(source) || !stillUpcoming(target) ||
        source.direction !== target.direction || Math.abs(target.leavesAt.getTime() - source.leavesAt.getTime()) > minutesMs ||
        distanceKm(serialize(source).point, serialize(target).point) > MATCH_KM) {
      throw new RideError("That trip is no longer a match. Refresh the results and try again.");
    }
    await tx.insert(connection).values({ tripA, tripB, requesterId: userId })
      .onConflictDoNothing({ target: [connection.tripA, connection.tripB] });
  });
}

export async function cancelRide(userId: string, id: string) {
  const rows = await db.update(trip).set({ cancelledAt: new Date() })
    .where(and(eq(trip.id, id), eq(trip.userId, userId), isNull(trip.cancelledAt), gt(trip.leavesAt, new Date())))
    .returning({ id: trip.id });
  if (!rows.length) throw new RideError("This trip can no longer be cancelled.");
}

function connectionScope(userId: string) {
  return or(eq(first.userId, userId), eq(second.userId, userId));
}

function connectionRows(userId: string) {
  return db.select({ connection, first, second, name: user.name }).from(connection)
    .innerJoin(first, eq(first.id, connection.tripA))
    .innerJoin(second, eq(second.id, connection.tripB))
    .innerJoin(user, eq(user.id, sql`case when ${first.userId} = ${userId} then ${second.userId} else ${first.userId} end`));
}

export async function listWorkspace(userId: string): Promise<Workspace> {
  const [trips, connections] = await Promise.all([
    db.select().from(trip).where(eq(trip.userId, userId)).orderBy(desc(trip.leavesAt)).limit(100),
    connectionRows(userId).where(connectionScope(userId)).orderBy(desc(connection.createdAt)).limit(100),
  ]);
  return {
    trips: trips.map(serialize),
    connections: connections.map((row): Connection => ({
      id: row.connection.id,
      name: row.name,
      trip: serialize(row.first.userId === userId ? row.second : row.first),
      incoming: row.connection.requesterId !== userId,
      status: row.connection.status,
      active: stillUpcoming(row.first) && stillUpcoming(row.second),
    })),
  };
}

export async function decideRide(userId: string, id: string, status: "accepted" | "declined") {
  const [row] = await connectionRows(userId).where(and(eq(connection.id, id), connectionScope(userId)));
  if (!row || row.connection.requesterId === userId || !stillUpcoming(row.first) || !stillUpcoming(row.second)) {
    throw new RideError("This request is no longer available.");
  }
  const updated = await db.update(connection).set({ status }).where(and(eq(connection.id, id), eq(connection.status, "pending")))
    .returning({ id: connection.id });
  if (!updated.length) throw new RideError("This request has already been answered.");
}

export async function readContact(userId: string, id: string) {
  const now = new Date();
  const [row] = await db.select({ phone: profile.phone }).from(connection)
    .innerJoin(first, eq(first.id, connection.tripA))
    .innerJoin(second, eq(second.id, connection.tripB))
    .innerJoin(profile, eq(profile.userId, sql`case when ${first.userId} = ${userId} then ${second.userId} else ${first.userId} end`))
    .where(and(
      eq(connection.id, id), connectionScope(userId), eq(connection.status, "accepted"),
      isNull(first.cancelledAt), isNull(second.cancelledAt), gt(first.leavesAt, now), gt(second.leavesAt, now),
    ));
  if (!row) throw new RideError("Contact sharing is unavailable for this trip.");
  return row.phone;
}
