import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./index";
import { connection, rideMessage, trip, user } from "./schema";
import { RECENT_MESSAGES, type Chat, type MessagePage } from "../messages";
import { privateTag } from "../private-response";
import { CAMPUS } from "../trips";

const first = alias(trip, "first_trip");
const second = alias(trip, "second_trip");

const firstIsRequester = eq(first.userId, connection.requesterId);
const hostDate = sql`case when ${firstIsRequester} then ${second.leavesAt} else ${first.leavesAt} end`;
const active = sql<boolean>`${first.cancelledAt} is null and ${second.cancelledAt} is null and (${hostDate}) > now()`;

function participant(userId: string) {
  return and(
    eq(connection.status, "accepted"),
    or(eq(first.userId, userId), eq(second.userId, userId)),
  );
}

function chats(userId: string, openId?: string) {
  const latest = db.select({ body: sql<string>`left(${rideMessage.body}, 160)`.as("preview"), createdAt: rideMessage.createdAt })
    .from(rideMessage).where(eq(rideMessage.connectionId, connection.id))
    .orderBy(desc(rideMessage.sequence)).limit(1).as("latest_message");

  return db.select({
    id: connection.id, name: user.name, lastMessage: latest.body, lastAt: latest.createdAt,
    label: sql<string>`case when ${firstIsRequester} then ${second.label} else ${first.label} end`,
    direction: first.direction,
    active,
    // Messages are append-only. Check the whole page of indexed sequence numbers
    // because concurrent inserts can commit out of order. Include the hasOlder row.
    sequences: openId ? sql<number[] | null>`case when ${connection.id} = ${openId} then array(
      select ${rideMessage.sequence} from ${rideMessage}
      where ${rideMessage.connectionId} = ${connection.id}
      order by ${rideMessage.sequence} desc limit ${RECENT_MESSAGES + 1}
    ) end` : sql<null>`null`,
  }).from(connection)
    .innerJoin(first, eq(first.id, connection.tripA))
    .innerJoin(second, eq(second.id, connection.tripB))
    .innerJoin(user, eq(user.id, sql`case when ${first.userId} = ${userId} then ${second.userId} else ${first.userId} end`))
    .leftJoinLateral(latest, sql`true`)
    .where(participant(userId))
    .orderBy(desc(sql`coalesce(${latest.createdAt}, ${connection.createdAt})`), desc(connection.id));
}

function serializeChat(row: Awaited<ReturnType<typeof chats>>[number]): Chat {
  const stops = row.direction === "from-campus" ? [CAMPUS.label, row.label] : [row.label, CAMPUS.label];
  return {
    id: row.id, name: row.name, route: stops.join(" → "),
    lastMessage: row.lastMessage, lastAt: row.lastAt?.toISOString() ?? null, active: row.active,
  };
}

export async function listChats(userId: string, openId?: string) {
  const rows = await chats(userId, openId);
  const inbox = rows.map(serializeChat);
  const sequences = rows.find((row) => row.sequences)?.sequences ?? [];
  const tag = privateTag(userId, JSON.stringify([inbox, openId, sequences]));
  return { inbox, sequences, tag };
}

export async function findChat(userId: string, id: string) {
  const [row] = await db.select({ id: connection.id, active }).from(connection)
    .innerJoin(first, eq(first.id, connection.tripA))
    .innerJoin(second, eq(second.id, connection.tripB))
    .where(and(eq(connection.id, id), participant(userId)));
  return row ?? null;
}

const messageFields = {
  id: rideMessage.id, senderId: rideMessage.senderId, sequence: rideMessage.sequence,
  body: rideMessage.body, createdAt: rideMessage.createdAt,
};

export async function listMessages(id: string, before?: number, missing?: number[] | null): Promise<MessagePage> {
  const pageSize = before === undefined ? RECENT_MESSAGES : 50;
  const rows = await db.select(messageFields).from(rideMessage)
    .where(and(eq(rideMessage.connectionId, id),
      before === undefined ? undefined : lt(rideMessage.sequence, before),
      missing ? inArray(rideMessage.sequence, missing) : undefined,
    ))
    .orderBy(desc(rideMessage.sequence)).limit(pageSize + 1);
  return {
    messages: rows.slice(0, pageSize).reverse().map(({ createdAt, ...row }) => ({ ...row, createdAt: createdAt.toISOString() })),
    hasOlder: rows.length > pageSize,
  };
}

export async function createMessage(connectionId: string, senderId: string, id: string, body: string) {
  const [created] = await db.insert(rideMessage).values({ connectionId, senderId, id, body }).onConflictDoNothing().returning(messageFields);
  const [row] = created ? [created] : await db.select(messageFields).from(rideMessage)
    .where(and(eq(rideMessage.id, id), eq(rideMessage.connectionId, connectionId), eq(rideMessage.senderId, senderId), eq(rideMessage.body, body)));
  return row ? { ...row, createdAt: row.createdAt.toISOString() } : null;
}
