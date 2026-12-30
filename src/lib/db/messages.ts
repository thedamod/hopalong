import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./index";
import { accountNotBlocked } from "./blocked-riders";
import { connection, rideMessage, trip, user } from "./schema";
import { HISTORY_BYTES, HISTORY_MESSAGES, RECENT_BYTES, RECENT_MESSAGES, type Chat, type MessagePage } from "../messages";
import { feedTag } from "../private-response";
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
    accountNotBlocked(first.userId), accountNotBlocked(second.userId),
  );
}

// Track the whole sequence window in the validator, even when a byte limit
// excludes older bodies. The index scan is bounded before the running sum.
// Always include at least one complete message so every cursor can advance.
type WindowRow = [sequence: number] | [sequence: number, own: boolean, createdAt: number, body: string];

function messageWindowQuery(userId: string, before?: number, missing?: number[]) {
  const size = before === undefined ? RECENT_MESSAGES : HISTORY_MESSAGES;
  const budget = before === undefined ? RECENT_BYTES : HISTORY_BYTES;
  return sql<WindowRow[] | null>`(
    select json_agg(case when pos = 1 or (pos <= ${size} and bytes <= ${budget}) then
      json_build_array(seq, own, ms, body) else json_build_array(seq) end order by seq desc)
    from (
      select recent.*, row_number() over newest as pos,
        sum(octet_length(body)) over newest as bytes
      from (
        select ${rideMessage.sequence} as seq, ${rideMessage.body} as body,
          ${rideMessage.senderId} = ${userId} as own,
          floor(extract(epoch from ${rideMessage.createdAt}) * 1000)::bigint as ms
        from ${rideMessage}
        where ${rideMessage.connectionId} = ${connection.id}
          ${before === undefined ? sql.empty() : sql`and ${rideMessage.sequence} < ${before}`}
          ${missing ? sql`and ${inArray(rideMessage.sequence, missing)}` : sql.empty()}
        order by ${rideMessage.sequence} desc limit ${size + 1}
      ) recent window newest as (order by seq desc)
    ) numbered
  )`;
}

function page(rows: WindowRow[] | null): MessagePage {
  const messages = (rows ?? []).flatMap((row) => {
    if (row.length === 1) return [];
    const [sequence, own, createdAt, body] = row;
    return [{ sequence, own, createdAt, body }];
  }).reverse();
  return { messages, hasOlder: messages.length < (rows?.length ?? 0) };
}

function chats(userId: string, openId: string | undefined, polling: boolean) {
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
    initial: openId && !polling ? sql<WindowRow[] | null>`case when ${connection.id} = ${openId}
      then ${messageWindowQuery(userId)} end` : sql<null>`null`,
    sequences: openId && polling ? sql<number[] | null>`case when ${connection.id} = ${openId} then array(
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

export async function listChats(userId: string, openId?: string, polling = false) {
  const rows = await chats(userId, openId, polling);
  const inbox = rows.map(serializeChat);
  const index = openId ? inbox.findIndex((row) => row.id === openId) : -1;
  const open = rows[index];
  const sequences = open?.sequences ?? open?.initial?.map(([sequence]) => sequence) ?? [];
  const thread = open && !polling ? page(open.initial) : null;
  const { tag, inboxPrefix } = feedTag(userId, openId, inbox, index, sequences);
  return { inbox, index, sequences, tag, inboxPrefix, thread };
}

function authorizedChat(userId: string, id: string) {
  return and(eq(connection.id, id), participant(userId));
}

export async function readMessagePage(userId: string, id: string, before?: number, missing?: number[]) {
  const [row] = await db.select({ rows: messageWindowQuery(userId, before, missing) }).from(connection)
    .innerJoin(first, eq(first.id, connection.tripA))
    .innerJoin(second, eq(second.id, connection.tripB))
    .where(authorizedChat(userId, id));
  return row ? page(row.rows) : null;
}

const receipt = { sequence: rideMessage.sequence, createdAt: rideMessage.createdAt };

export async function createMessage(connectionId: string, senderId: string, id: string, body: string) {
  // Authorize the insert in the same snapshot as the write. Only retries and
  // rejected writes need a second read to distinguish a conflict from a 404.
  const inserted = await db.execute<{ sequence: number; ms: string }>(sql`
    insert into ${rideMessage} (id, connection_id, sender_id, body)
    select ${id}::uuid, ${connection.id}, ${senderId}, ${body} from ${connection}
    join ${trip} as first_trip on ${first.id} = ${connection.tripA}
    join ${trip} as second_trip on ${second.id} = ${connection.tripB}
    where ${authorizedChat(senderId, connectionId)} and ${active}
    on conflict do nothing
    returning sequence, floor(extract(epoch from created_at) * 1000)::bigint as ms
  `);
  const created = inserted.rows[0];
  if (created) return { sequence: created.sequence, createdAt: Number(created.ms) };
  const [row] = await db.select({ ...receipt, active }).from(connection)
    .innerJoin(first, eq(first.id, connection.tripA))
    .innerJoin(second, eq(second.id, connection.tripB))
    .leftJoin(rideMessage, and(eq(rideMessage.id, id), eq(rideMessage.connectionId, connection.id),
      eq(rideMessage.senderId, senderId), eq(rideMessage.body, body)))
    .where(authorizedChat(senderId, connectionId));
  if (!row) return 404;
  if (!row.active || row.sequence === null || !row.createdAt) return 409;
  return { sequence: row.sequence, createdAt: row.createdAt.getTime() };
}
