import { sql } from "drizzle-orm";
import { check, doublePrecision, index, integer, jsonb, pgEnum, pgTable, serial, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { Point } from "../trips";
import { user } from "./auth-schema";

export * from "./auth-schema";

export const direction = pgEnum("trip_direction", ["from-campus", "to-campus"]);
export const connectionStatus = pgEnum("connection_status", ["pending", "accepted", "declined"]);

export const profile = pgTable("rider_profile", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  phone: text().notNull(),
}, (table) => [check("profile_e164", sql`${table.phone} ~ '^[+][1-9][0-9]{1,14}$'`)]);

export const trip = pgTable("trip", {
  id: uuid().primaryKey(),
  userId: text("user_id").notNull().references(() => profile.userId, { onDelete: "cascade" }),
  direction: direction().notNull(),
  label: text().notNull(),
  lat: doublePrecision().notNull(),
  lng: doublePrecision().notNull(),
  stops: jsonb().$type<Point[]>().notNull().default([]),
  leavesAt: timestamp("leaves_at", { withTimezone: true }).notNull(),
  seatCapacity: integer("seat_capacity").default(1),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
}, (table) => [
  index("trip_matching_idx").on(table.direction, table.leavesAt).where(sql`${table.cancelledAt} is null`),
  index("trip_owner_idx").on(table.userId, table.leavesAt),
  check("trip_seat_capacity", sql`${table.seatCapacity} between 1 and 12`),
  check("trip_coordinates", sql`${table.lat} between -90 and 90 and ${table.lng} between -180 and 180`),
]);

export const connection = pgTable("ride_connection", {
  id: uuid().defaultRandom().primaryKey(),
  tripA: uuid("trip_a").notNull().references(() => trip.id, { onDelete: "cascade" }),
  tripB: uuid("trip_b").notNull().references(() => trip.id, { onDelete: "cascade" }),
  requesterId: text("requester_id").notNull().references(() => profile.userId, { onDelete: "cascade" }),
  stopIndex: integer("stop_index").notNull().default(0),
  status: connectionStatus().notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("connection_pair_idx").on(table.tripA, table.tripB),
  index("connection_trip_b_idx").on(table.tripB),
  check("connection_pair_order", sql`${table.tripA} < ${table.tripB}`),
]);

export const routingRateLimit = pgTable("routing_rate_limit", {
  provider: text().primaryKey(),
  nextRequestAt: timestamp("next_request_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rideMessage = pgTable("ride_message", {
  id: uuid().primaryKey(),
  sequence: serial().notNull().unique(),
  connectionId: uuid("connection_id").notNull().references(() => connection.id, { onDelete: "cascade" }),
  senderId: text("sender_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  body: text().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("ride_message_thread_idx").on(table.connectionId, table.sequence),
  check("ride_message_body", sql`char_length(${table.body}) <= 2000 and ${table.body} ~ '[^[:space:]]'`),
]);

// A persistent claim prevents automatic retries and admin backfills from
// notifying the same ride owner twice for one connection.
export const rideNotificationDelivery = pgTable("ride_notification_delivery", {
  connectionId: uuid("connection_id").primaryKey().references(() => connection.id, { onDelete: "cascade" }),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  status: text().notNull().default("sending"),
}, (table) => [check("ride_notification_status", sql`${table.status} in ('sending', 'sent', 'failed', 'skipped')`)]);
