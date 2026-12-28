import { and, desc, eq, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./index";
import { connection, rideMessage, trip, user } from "./schema";
import type { Chat, MessagePage } from "../messages";
import { CAMPUS } from "../trips";

const first = alias(trip, "first_trip");
const second = alias(trip, "second_trip");

function chats(userId: string, id?: string) {
  const firstIsRequester = eq(first.userId, connection.requesterId);
  const hostDate = sql`case when ${firstIsRequester} then ${second.leavesAt} else ${first.leavesAt} end`;
  const latest = db.select({ body: rideMessage.body, createdAt: rideMessage.createdAt })
    .from(rideMessage).where(eq(rideMessage.connectionId, connection.id))
    .orderBy(desc(rideMessage.sequence)).limit(1).as("latest_message");

  return db.select({
    id: connection.id, name: user.name, lastMessage: latest.body, lastAt: latest.createdAt,
    label: sql<string>`case when ${firstIsRequester} then ${second.label} else ${first.label} end`,
    direction: first.direction,
    active: sql<boolean>`${first.cancelledAt} is null and ${second.cancelledAt} is null and (${hostDate}) > now()`,
  }).from(connection)
    .innerJoin(first, eq(first.id, connection.tripA))
    .innerJoin(second, eq(second.id, connection.tripB))
    .innerJoin(user, eq(user.id, sql`case when ${first.userId} = ${userId} then ${second.userId} else ${first.userId} end`))
    .leftJoinLateral(latest, sql`true`)
    .where(and(
      eq(connection.status, "accepted"),
      or(eq(first.userId, userId), eq(second.userId, userId)),
      id ? eq(connection.id, id) : undefined,
    ))
    .orderBy(desc(sql`coalesce(${latest.createdAt}, ${connection.createdAt})`), desc(connection.id));
}

function serializeChat(row: Awaited<ReturnType<typeof chats>>[number]): Chat {
  const stops = row.direction === "from-campus" ? [CAMPUS.label, row.label] : [row.label, CAMPUS.label];
  return {
    id: row.id, name: row.name, route: stops.join(" → "),
    lastMessage: row.lastMessage, lastAt: row.lastAt?.toISOString() ?? null, active: row.active,
  };
}

export async function listChats(userId: string) {
  return (await chats(userId)).map(serializeChat);
}

export async function findChat(userId: string, id: string) {
  const [row] = await chats(userId, id);
  return row ? serializeChat(row) : null;
}

const pageSize = 50;

export async function listMessages(id: string, before?: number): Promise<MessagePage> {
  const rows = await db.select().from(rideMessage)
    .where(and(eq(rideMessage.connectionId, id), before === undefined ? undefined : lt(rideMessage.sequence, before)))
    .orderBy(desc(rideMessage.sequence)).limit(pageSize + 1);
  return {
    messages: rows.slice(0, pageSize).reverse().map(({ createdAt, ...row }) => ({ ...row, createdAt: createdAt.toISOString() })),
    hasOlder: rows.length > pageSize,
  };
}

export async function createMessage(connectionId: string, senderId: string, id: string, body: string) {
  const [created] = await db.insert(rideMessage).values({ connectionId, senderId, id, body }).onConflictDoNothing().returning();
  const [row] = created ? [created] : await db.select().from(rideMessage)
    .where(and(eq(rideMessage.id, id), eq(rideMessage.connectionId, connectionId), eq(rideMessage.senderId, senderId), eq(rideMessage.body, body)));
  return row ? { ...row, createdAt: row.createdAt.toISOString() } : null;
}
