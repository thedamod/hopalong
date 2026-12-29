import type { z } from "zod";
import type { draftSchema, pointSchema } from "./trip-schemas";

export const CAMPUS = { label: "BITS Hyderabad", detail: "Campus main gate", lat: 17.54735, lng: 78.57228 };
export const LANDMARKS = [
  { label: "Secunderabad Junction", detail: "Railway station", lat: 17.4331, lng: 78.5011 },
  { label: "Jubilee Bus Station", detail: "Bus terminal · Secunderabad", lat: 17.4515, lng: 78.4997 },
  { label: "Rajiv Gandhi International Airport", detail: "Airport · Shamshabad", lat: 17.2403, lng: 78.4294 },
  { label: "Shamirpet", detail: "North Hyderabad", lat: 17.5967, lng: 78.5762 },
];
export const MATCH_KM = 3;
export const CAMPUS_TIME_ZONE = "Asia/Kolkata";
export const DAYS_AHEAD = 30;
export const MAX_STOPS = 4;
export const MAX_VACANCIES = 12;

export type Point = z.infer<typeof pointSchema>;
export type Direction = "from-campus" | "to-campus";

export type Draft = z.infer<typeof draftSchema>;

export type Trip = Draft & { stops: Point[]; cancelled: boolean; upcoming: boolean; availableSeats: number | null };
export type NearbyStop = { index: number; point: Point; km: number };
export type Match = Trip & { name: string; minutes: number; nearby: NearbyStop[] };
type Label = Pick<Point, "label">;
export type RideSummary = Pick<Trip, "direction" | "leavesAt" | "upcoming" | "availableSeats"> & {
  point: Label;
  stops: Label[];
};
export type MatchSummary = RideSummary & Pick<Match, "id" | "name" | "minutes"> & {
  nearby: Pick<NearbyStop, "index" | "km">[];
};

// Other riders' coordinates stay on the server. Only the rider's own reusable
// trips need full points for the map and follow-up searches.
export function rideSummary(trip: Trip): RideSummary {
  const { direction, leavesAt, upcoming, availableSeats } = trip;
  return {
    direction, leavesAt, upcoming, availableSeats,
    point: { label: trip.point.label }, stops: trip.stops.map(({ label }) => ({ label })),
  };
}

export function matchSummary(match: Match): MatchSummary {
  const { id, name, minutes } = match;
  return { ...rideSummary(match), id, name, minutes, nearby: match.nearby.map(({ index, km }) => ({ index, km })) };
}

export type Connection = {
  id: string;
  name: string;
  ownTripId: string;
  trip: RideSummary;
  incoming: boolean;
  status: "pending" | "accepted" | "declined";
  active: boolean;
  rideLeavesAt: string;
  hostSeats: number | null;
  meetingStop: Label | null;
};
export type Workspace = { trips: Trip[]; connections: Connection[] };

export function endpoints<T extends Label>(direction: Direction, point: T) {
  return direction === "from-campus" ? [CAMPUS, point] : [point, CAMPUS];
}

export function distanceKm(a: Point, b: Point) {
  const radians = Math.PI / 180;
  const halfChord = Math.sin((b.lat - a.lat) * radians / 2) ** 2
    + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin((b.lng - a.lng) * radians / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, halfChord)));
}

export function findNearbyStops(origin: Point, ride: Pick<Trip, "point" | "stops">): NearbyStop[] {
  return [ride.point, ...ride.stops]
    .map((point, index) => ({ index, point, km: distanceKm(origin, point) }))
    .filter(({ km }) => km <= MATCH_KM)
    .sort((a, b) => a.km - b.km || a.index - b.index);
}

export function stopError(point: Point, endpoint: Point | null, otherStops: Point[]) {
  if (distanceKm(point, CAMPUS) < 0.35) return "Choose a stop away from the campus gate.";
  if ([...(endpoint ? [endpoint] : []), ...otherStops].some((other) => distanceKm(point, other) < 0.05)) {
    return "This stop is already on the route.";
  }
  return null;
}

let dateFormat: Intl.DateTimeFormat | undefined;
let timeFormat: Intl.DateTimeFormat | undefined;

export function tripDate(value: string) {
  dateFormat ??= new Intl.DateTimeFormat("en-IN", { timeZone: CAMPUS_TIME_ZONE, weekday: "short", day: "numeric", month: "short" });
  return dateFormat.format(new Date(value));
}

export function tripTime(value: string) {
  timeFormat ??= new Intl.DateTimeFormat("en-IN", { timeZone: CAMPUS_TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true });
  return timeFormat.format(new Date(value));
}

export function localTripTime(value: Date) {
  return new Date(value.getTime() + 330 * 60000).toISOString().slice(0, 16);
}

export function exampleTrips(): Match[] {
  const base = Math.ceil(Date.now() / 1800000) * 1800000 + 3600000;
  return [
    { id: "example-station", name: "Ananya S.", point: LANDMARKS[0], stops: [LANDMARKS[1]], direction: "from-campus", leavesAt: new Date(base).toISOString() },
    { id: "example-airport", name: "Rohan M.", point: LANDMARKS[2], direction: "from-campus", leavesAt: new Date(base + 7200000).toISOString() },
    { id: "example-bus", name: "Meera R.", point: LANDMARKS[1], direction: "to-campus", leavesAt: new Date(base + 10800000).toISOString() },
  ].map((trip) => ({ ...trip, direction: trip.direction as Direction, stops: trip.stops ?? [], cancelled: false, upcoming: true, availableSeats: 1, minutes: 0, nearby: [] }));
}
