import { z } from "zod";

export const CAMPUS = { label: "BITS Hyderabad", detail: "Campus main gate", lat: 17.54735, lng: 78.57228 };
export const LANDMARKS = [
  { label: "Secunderabad Junction", detail: "Railway station", lat: 17.4331, lng: 78.5011 },
  { label: "Jubilee Bus Station", detail: "Bus terminal · Secunderabad", lat: 17.4515, lng: 78.4997 },
  { label: "Rajiv Gandhi International Airport", detail: "Airport · Shamshabad", lat: 17.2403, lng: 78.4294 },
  { label: "Shamirpet", detail: "North Hyderabad", lat: 17.5967, lng: 78.5762 },
];
export const MATCH_MINUTES = 30;
export const MATCH_KM = 3;
export const CAMPUS_TIME_ZONE = "Asia/Kolkata";
export const DAYS_AHEAD = 30;

export const pointSchema = z.object({
  label: z.string().trim().min(1).max(120),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type Point = z.infer<typeof pointSchema>;
export type Direction = "from-campus" | "to-campus";

export const draftSchema = z.object({
  id: z.uuid(),
  point: pointSchema,
  direction: z.enum(["from-campus", "to-campus"]),
  leavesAt: z.iso.datetime(),
});
export type Draft = z.infer<typeof draftSchema>;

export type Trip = Draft & { cancelled: boolean; upcoming: boolean };
export type Match = Trip & { name: string; minutes: number; km: number };
export type Connection = {
  id: string;
  name: string;
  trip: Trip;
  incoming: boolean;
  status: "pending" | "accepted" | "declined";
  active: boolean;
};
export type Workspace = { trips: Trip[]; connections: Connection[] };

export function endpoints(direction: Direction, point: Point) {
  return direction === "from-campus" ? [CAMPUS, point] : [point, CAMPUS];
}

export function distanceKm(a: Point, b: Point) {
  const radians = Math.PI / 180;
  const halfChord = Math.sin((b.lat - a.lat) * radians / 2) ** 2
    + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin((b.lng - a.lng) * radians / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, halfChord)));
}

export function tripDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: CAMPUS_TIME_ZONE, weekday: "short", day: "numeric", month: "short" }).format(new Date(value));
}

export function tripTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: CAMPUS_TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(value));
}

export function localTripTime(value: Date) {
  return new Date(value.getTime() + 330 * 60000).toISOString().slice(0, 16);
}

export function exampleTrips(): Match[] {
  const base = Math.ceil(Date.now() / 1800000) * 1800000 + 3600000;
  return [
    { id: "example-station", name: "Ananya S.", point: LANDMARKS[0], direction: "from-campus", leavesAt: new Date(base).toISOString() },
    { id: "example-airport", name: "Rohan M.", point: LANDMARKS[2], direction: "from-campus", leavesAt: new Date(base + 7200000).toISOString() },
    { id: "example-bus", name: "Meera R.", point: LANDMARKS[1], direction: "to-campus", leavesAt: new Date(base + 10800000).toISOString() },
  ].map((trip) => ({ ...trip, direction: trip.direction as Direction, cancelled: false, upcoming: true, minutes: 0, km: 0 }));
}
