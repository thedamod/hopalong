import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { distanceKm, localTripTime, type Point } from "@/lib/trips";
import type { TransitLeg, TransitMode, TransitOption } from "./types";

type Calendar = { start: string; end: string; days: number[]; exceptions: Record<string, number> };
type Schedule = {
  stops: [name: string, lat: number, lng: number][];
  routes: [mode: TransitMode, label: string][];
  services: Calendar[];
  patterns: [stop: number, pickup: boolean, dropoff: boolean][][];
  trips: [route: number, service: number, pattern: number, times: number[]][];
};
type Leg = { route: number; board: number; alight: number; departure: number; arrival: number };
type Access = { time: number; walk: number; leg?: Leg };

const DAY = 86400;
const WALK_KM = 1;
const TRANSFER_KM = 0.5;
const GRID_SIZE = 0.01;
let schedule: Schedule | undefined;

function getSchedule() {
  return schedule ??= JSON.parse(gunzipSync(readFileSync(join(process.cwd(), "src/lib/transit/hyderabad.json.gz"))).toString()) as Schedule;
}

function dayServices(data: Schedule, requested: Date) {
  const midnight = Date.parse(localTripTime(requested).slice(0, 10) + "T00:00:00+05:30") / 1000;
  return [-DAY, 0, DAY].map((offset) => {
    const start = midnight + offset;
    const local = new Date((start + 19800) * 1000);
    const date = local.toISOString().slice(0, 10).replaceAll("-", "");
    const weekday = (local.getUTCDay() + 6) % 7;
    const services = data.services.map((calendar) => {
      const exception = calendar.exceptions[date];
      return exception ? exception === 1 : date >= calendar.start && date <= calendar.end && calendar.days[weekday] === 1;
    });
    return { start, services };
  });
}

function walkSeconds(km: number) {
  return Math.ceil(km * 900);
}

function stopPoint([label, lat, lng]: Schedule["stops"][number]): Point {
  return { label, lat, lng };
}

function scanTrips(
  data: Schedule,
  days: ReturnType<typeof dayServices>,
  access: Map<number, Access>,
  start: number,
  end: number,
  visit: (leg: Leg, access: Access) => void,
) {
  for (const day of days) {
    for (const [route, service, pattern, times] of data.trips) {
      if (!day.services[service] || day.start + times.at(-1)! < start || day.start + times[1] > end || times.at(-1)! - times[1] > 3 * 3600) continue;
      let boarding: { stop: number; departure: number; access: Access } | undefined;
      for (const [index, [stop, pickup, dropoff]] of data.patterns[pattern].entries()) {
        const arrival = day.start + times[index * 2];
        if (arrival > end) break;
        if (boarding && dropoff && stop !== boarding.stop && arrival >= boarding.departure) {
          visit({ route, board: boarding.stop, alight: stop, departure: boarding.departure, arrival }, boarding.access);
        }
        const connection = access.get(stop);
        const departure = day.start + times[index * 2 + 1];
        if (!boarding && pickup && connection && departure >= connection.time && departure <= end && connection.leg?.route !== route) {
          boarding = { stop, departure, access: connection };
        }
      }
    }
  }
}

export function scheduledTransit(from: Point, to: Point, leavesAt: string, maxLegs = 2): TransitOption[] {
  const data = getSchedule();
  const date = new Date(leavesAt);
  const start = date.getTime() / 1000;
  const end = start + 2 * 3600;
  const days = dayServices(data, date);
  const origin = new Map<number, Access>();
  const destination = new Map<number, number>();
  const points = data.stops.map(stopPoint);
  for (const [stop, point] of points.entries()) {
    const startDistance = distanceKm(from, point);
    if (startDistance <= WALK_KM) {
      const walk = walkSeconds(startDistance);
      origin.set(stop, { time: start + walk, walk });
    }
    const endDistance = distanceKm(to, point);
    if (endDistance <= WALK_KM) destination.set(stop, walkSeconds(endDistance));
  }
  if (!origin.size || !destination.size) return [];

  const best = new Map<string, { legs: Leg[]; arrival: number; walk: number }>();
  function consider(legs: Leg[], arrival: number, walk: number) {
    const modes = [...new Set(legs.map((leg) => data.routes[leg.route][0]))].sort().join("+");
    if (arrival < (best.get(modes)?.arrival ?? Infinity)) best.set(modes, { legs, arrival, walk });
  }

  const reached = { bus: new Map<number, Access>(), metro: new Map<number, Access>() };
  scanTrips(data, days, origin, start, end, (leg, access) => {
    const finish = destination.get(leg.alight);
    if (finish !== undefined) consider([leg], leg.arrival + finish, access.walk + finish);
    const mode = data.routes[leg.route][0];
    const previous = reached[mode].get(leg.alight);
    if (leg.arrival < (previous?.time ?? Infinity)) reached[mode].set(leg.alight, { time: leg.arrival, walk: access.walk, leg });
  });

  if (maxLegs > 1) {
    const grid = new Map<string, number[]>();
    for (const [stop, point] of points.entries()) {
      const key = `${Math.floor(point.lat / GRID_SIZE)},${Math.floor(point.lng / GRID_SIZE)}`;
      const nearby = grid.get(key);
      if (nearby) nearby.push(stop);
      else grid.set(key, [stop]);
    }
    for (const reachable of Object.values(reached)) {
      const transfers = new Map<number, Access>();
      for (const [stop, access] of reachable) {
        const { lat, lng } = points[stop];
        const y = Math.floor(lat / GRID_SIZE);
        const x = Math.floor(lng / GRID_SIZE);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            for (const next of grid.get(`${y + dy},${x + dx}`) ?? []) {
              const km = distanceKm(points[stop], points[next]);
              if (km > TRANSFER_KM) continue;
              const walk = walkSeconds(km);
              const time = access.time + walk + 120;
              if (time < (transfers.get(next)?.time ?? Infinity)) {
                transfers.set(next, { ...access, time, walk: access.walk + walk });
              }
            }
          }
        }
      }
      if (!transfers.size) continue;
      scanTrips(data, days, transfers, start, end, (leg, access) => {
        const finish = destination.get(leg.alight);
        if (finish !== undefined && access.leg) consider([access.leg, leg], leg.arrival + finish, access.walk + finish);
      });
    }
  }

  return [...best.values()].sort((a, b) => a.arrival - b.arrival).map(({ legs, arrival, walk }) => ({
    legs: legs.map((leg): TransitLeg => {
      const [mode, route] = data.routes[leg.route];
      return {
        mode, route, board: data.stops[leg.board][0], alight: data.stops[leg.alight][0],
        departure: new Date(leg.departure * 1000).toISOString(), arrival: new Date(leg.arrival * 1000).toISOString(),
      };
    }),
    minutes: Math.ceil((arrival - start) / 60),
    walkMinutes: Math.ceil(walk / 60),
  }));
}
