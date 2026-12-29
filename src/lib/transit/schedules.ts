import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { distanceKm, localTripTime, type Point } from "@/lib/trips";
import { CAMPUS_212_FROM_CAMPUS_MINUTES, CAMPUS_212_TO_CAMPUS_MINUTES } from "./campus-service";
import type { TransitLeg, TransitMode, TransitOption } from "./types";

type Calendar = { start: string; end: string; days: number[]; exceptions: Record<string, number> };
type RawSchedule = {
  stops: [name: string, lat: number, lng: number][];
  routes: [mode: TransitMode, label: string][];
  services: Calendar[];
  patterns: [stop: number, pickup: boolean, dropoff: boolean][][];
  trips: [route: number, service: number, pattern: number, times: number[]][];
};

type ScheduledTrip = {
  firstDep: number;
  times: number[];
  campusTimetable: boolean;
};

type RoutePattern = {
  route: number;
  mode: TransitMode;
  service: number;
  stops: number[];
  pickup: boolean[];
  dropoff: boolean[];
  trips: ScheduledTrip[];
};

type Footpath = { to: number; walk: number; buffer: number };

type ScheduleIndex = {
  stops: RawSchedule["stops"];
  points: Point[];
  routes: RawSchedule["routes"];
  services: Calendar[];
  routePatterns: RoutePattern[];
  stopPatterns: { rp: number; pos: number }[][];
  footpaths: Footpath[][];
};

type InternalLeg = {
  route: number;
  board: number;
  alight: number;
  departure: number;
  arrival: number;
  campusTimetable: boolean;
};

type JourneyNode = {
  arrival: number;
  walk: number;
  usedMetro: 0 | 1;
  leg: InternalLeg;
  prev: JourneyNode | null;
  campusTimetable: boolean;
};

type Candidate = {
  legs: InternalLeg[];
  arrival: number;
  walk: number;
  usedMetro: boolean;
  campusTimetable: boolean;
};

const DAY = 86400;
const WALK_KM = 1;
const BUS_TRANSFER_KM = 0.5;
const HUB_TRANSFER_KM = 0.75;
const GRID_SIZE = 0.01;
const MAX_ROUNDS = 4;
const DEPARTURE_WINDOW_SEC = 2 * 3600;
const MAX_JOURNEY_SEC = 4 * 3600;
const MAX_TRIP_SEC = 3 * 3600;
const SAME_STATION_BUFFER_SEC = 120;
const TRANSFER_BUFFER_SEC = 180;
const TRANSFER_PENALTY_SEC = 240;
const MAX_RESULTS = 5;

let cachedIndex: ScheduleIndex | undefined;

function walkSeconds(km: number) {
  return Math.ceil(km * 900);
}

function stopPoint([label, lat, lng]: RawSchedule["stops"][number]): Point {
  return { label, lat, lng };
}

function normalizeBusTimes(times: number[]): number[] {
  if (times.length < 6) return times;
  const n = times.length / 2;
  let prevDt = 0;
  for (let k = 1; k < n; k++) {
    const dt = times[k * 2] - times[(k - 1) * 2];
    if (dt < prevDt) return times;
    prevDt = dt;
  }
  const rawSpan = times[(n - 1) * 2] - times[0];
  if (rawSpan <= 2 * prevDt) return times;
  const t0 = times[1];
  const out = [times[0], t0];
  for (let k = 1; k < n; k++) {
    out.push(t0 + (times[k * 2] - times[(k - 1) * 2]));
    out.push(t0 + (times[k * 2 + 1] - times[(k - 1) * 2 + 1]));
  }
  return out;
}

function addCampus212Trips(data: RawSchedule, groups: Map<string, RoutePattern>) {
  const route212 = data.routes.findIndex(([mode, label]) => mode === "bus" && label === "212");
  if (route212 < 0) return;

  const bitsStop = (stop: number) => data.stops[stop][0].toLowerCase().includes("bits pilani");
  const secStop = (stop: number) => data.stops[stop][0].toLowerCase() === "secunderabad";

  let fromTemplate: RoutePattern | undefined;
  let toTemplate: RoutePattern | undefined;

  for (const rp of groups.values()) {
    if (rp.route !== route212 || !rp.trips.length) continue;
    const first = rp.stops[0];
    const last = rp.stops[rp.stops.length - 1];
    if (bitsStop(first) && secStop(last) && (!fromTemplate || rp.trips.length > fromTemplate.trips.length)) {
      fromTemplate = rp;
    }
    if (secStop(first) && bitsStop(last) && (!toTemplate || rp.trips.length > toTemplate.trips.length)) {
      toTemplate = rp;
    }
  }

  const supplement = (template: RoutePattern | undefined, minutes: number[]) => {
    if (!template || !template.trips.length) return;
    const base = template.trips[0].times;
    const offsets = base.map((time) => time - base[1]);
    const existingStarts = template.trips.map((trip) => trip.firstDep);

    for (const minute of minutes) {
      const startSec = minute * 60;
      if (existingStarts.some((existing) => Math.abs(existing - startSec) <= 900)) continue;
      template.trips.push({
        firstDep: startSec,
        times: offsets.map((offset) => startSec + offset),
        campusTimetable: true,
      });
    }
  };

  supplement(fromTemplate, CAMPUS_212_FROM_CAMPUS_MINUTES);
  supplement(toTemplate, CAMPUS_212_TO_CAMPUS_MINUTES);
}

function buildIndex(raw: RawSchedule): ScheduleIndex {
  const points = raw.stops.map(stopPoint);
  const stopCount = raw.stops.length;
  const isMetroStop = new Uint8Array(stopCount);
  const groups = new Map<string, RoutePattern>();

  for (const [route, service, patternId, rawTimes] of raw.trips) {
    const mode = raw.routes[route][0];
    const times = mode === "bus" ? normalizeBusTimes(rawTimes) : rawTimes;
    const duration = times[times.length - 1] - times[1];
    if (duration < 0 || duration > MAX_TRIP_SEC) continue;

    const pattern = raw.patterns[patternId];
    if (mode === "metro") {
      for (const [stop] of pattern) isMetroStop[stop] = 1;
    }

    const key = `${route}:${service}:${patternId}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        route,
        mode,
        service,
        stops: pattern.map(([stop]) => stop),
        pickup: pattern.map(([, pickup]) => pickup),
        dropoff: pattern.map(([, , dropoff]) => dropoff),
        trips: [],
      };
      groups.set(key, group);
    }
    group.trips.push({ firstDep: times[1], times, campusTimetable: false });
  }

  addCampus212Trips(raw, groups);

  const routePatterns = [...groups.values()];
  const stopPatterns: { rp: number; pos: number }[][] = Array.from({ length: stopCount }, () => []);
  for (let rpIdx = 0; rpIdx < routePatterns.length; rpIdx++) {
    const rp = routePatterns[rpIdx];
    rp.trips.sort((a, b) => a.firstDep - b.firstDep);
    for (let pos = 0; pos < rp.stops.length - 1; pos++) {
      if (rp.pickup[pos]) stopPatterns[rp.stops[pos]].push({ rp: rpIdx, pos });
    }
  }

  const grid = new Map<string, number[]>();
  for (let stop = 0; stop < stopCount; stop++) {
    const key = `${Math.floor(points[stop].lat / GRID_SIZE)},${Math.floor(points[stop].lng / GRID_SIZE)}`;
    const cell = grid.get(key);
    if (cell) cell.push(stop);
    else grid.set(key, [stop]);
  }

  const footpaths: Footpath[][] = Array.from({ length: stopCount }, () => []);
  for (let from = 0; from < stopCount; from++) {
    const { lat, lng } = points[from];
    const y = Math.floor(lat / GRID_SIZE);
    const x = Math.floor(lng / GRID_SIZE);
    const list = footpaths[from];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const to of grid.get(`${y + dy},${x + dx}`) ?? []) {
          if (to === from) continue;
          const isHub = isMetroStop[from] === 1 || isMetroStop[to] === 1;
          const maxKm = isHub ? HUB_TRANSFER_KM : BUS_TRANSFER_KM;
          const km = distanceKm(points[from], points[to]);
          if (km > maxKm) continue;
          const sameStation = isMetroStop[from] === 1 && isMetroStop[to] === 1 && km <= 0.25;
          list.push({
            to,
            walk: walkSeconds(km),
            buffer: sameStation ? SAME_STATION_BUFFER_SEC : TRANSFER_BUFFER_SEC,
          });
        }
      }
    }
  }

  return { stops: raw.stops, points, routes: raw.routes, services: raw.services, routePatterns, stopPatterns, footpaths };
}

function getIndex(): ScheduleIndex {
  if (!cachedIndex) {
    const raw = JSON.parse(gunzipSync(readFileSync(join(process.cwd(), "src/lib/transit/hyderabad.json.gz"))).toString()) as RawSchedule;
    cachedIndex = buildIndex(raw);
  }
  return cachedIndex;
}

function dayServices(index: ScheduleIndex, requested: Date) {
  const midnight = Date.parse(localTripTime(requested).slice(0, 10) + "T00:00:00+05:30") / 1000;
  return [-DAY, 0, DAY].map((offset) => {
    const start = midnight + offset;
    const local = new Date((start + 19800) * 1000);
    const date = local.toISOString().slice(0, 10).replaceAll("-", "");
    const weekday = (local.getUTCDay() + 6) % 7;
    const active = new Uint8Array(index.services.length);
    for (let i = 0; i < index.services.length; i++) {
      const calendar = index.services[i];
      const exception = calendar.exceptions[date];
      active[i] = (exception ? exception === 1 : date >= calendar.start && date <= calendar.end && calendar.days[weekday] === 1) ? 1 : 0;
    }
    return { start, active };
  });
}

function earliestTripAt(
  trips: ScheduledTrip[],
  pos: number,
  dayStart: number,
  readyAt: number,
  maxDep: number,
): number {
  const depIndex = pos * 2 + 1;
  const maxOffset = trips[trips.length - 1].times[depIndex] - trips[0].firstDep;
  const minFirstDep = readyAt - dayStart - Math.max(0, maxOffset);
  let lo = 0;
  let hi = trips.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (trips[mid].firstDep < minFirstDep) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < trips.length; i++) {
    const dep = dayStart + trips[i].times[depIndex];
    if (dep >= readyAt) return dep <= maxDep ? i : -1;
    if (dayStart + trips[i].firstDep > maxDep) break;
  }
  return -1;
}

function reconstruct(node: JourneyNode, finishWalk: number): Candidate {
  const legs: InternalLeg[] = [];
  let cursor: JourneyNode | null = node;
  while (cursor) {
    legs.push(cursor.leg);
    cursor = cursor.prev;
  }
  legs.reverse();
  return {
    legs,
    arrival: node.arrival + finishWalk,
    walk: node.walk + finishWalk,
    usedMetro: node.usedMetro === 1,
    campusTimetable: node.campusTimetable,
  };
}

function routeSignature(index: ScheduleIndex, legs: InternalLeg[]) {
  return legs.map((leg) => `${index.routes[leg.route][0]}:${index.routes[leg.route][1]}`).join(">");
}

function modeSignature(index: ScheduleIndex, legs: InternalLeg[]) {
  return [...new Set(legs.map((leg) => index.routes[leg.route][0]))].sort().join("+");
}

function corridorSignature(index: ScheduleIndex, legs: InternalLeg[]) {
  return legs.map((leg) => {
    const [mode, label] = index.routes[leg.route];
    const base = mode === "bus" ? label.split(/[\/\s]/)[0].replace(/[A-Z]+$/, "") || label : label;
    return `${mode}:${base}`;
  }).join(">");
}

function scoreCandidate(candidate: Candidate) {
  return candidate.arrival + (candidate.legs.length - 1) * TRANSFER_PENALTY_SEC + Math.floor(candidate.walk * 0.25);
}

function hasPrefix(longer: InternalLeg[], shorter: InternalLeg[]) {
  if (longer.length <= shorter.length) return false;
  return shorter.every((leg, idx) => longer[idx].route === leg.route);
}

function metroSeconds(index: ScheduleIndex, legs: InternalLeg[]) {
  return legs.reduce((sum, leg) => sum + (index.routes[leg.route][0] === "metro" ? leg.arrival - leg.departure : 0), 0);
}

function rankCandidates(index: ScheduleIndex, candidates: Candidate[]): Candidate[] {
  // Keep only the best journey for each exact route sequence.
  const byRoute = new Map<string, Candidate>();
  for (const candidate of candidates) {
    const key = routeSignature(index, candidate.legs);
    const existing = byRoute.get(key);
    if (!existing || scoreCandidate(candidate) < scoreCandidate(existing)) byRoute.set(key, candidate);
  }

  // First remove silly tiny hops that should never dominate genuine itineraries:
  // - < 2 min final bus hop when a shorter route already reached the destination
  // - trivial < 5 min metro hop when a shorter bus-only route already arrived earlier
  const all = [...byRoute.values()];
  const viable = all.filter((candidate) => {
    const last = candidate.legs[candidate.legs.length - 1];
    const hasBetterShorter = all.some((other) => other.legs.length < candidate.legs.length && other.arrival <= candidate.arrival);
    if (candidate.legs.length > 1 && last.arrival - last.departure < 120 && hasBetterShorter) {
      return false;
    }
    if (candidate.usedMetro && metroSeconds(index, candidate.legs) < 300 && hasBetterShorter) {
      return false;
    }
    return true;
  });

  // Now drop strictly dominated itineraries among the viable candidates.
  const fastestDirect = viable
    .filter((candidate) => candidate.legs.length === 1)
    .sort((a, b) => a.arrival - b.arrival)[0];

  const pruned = viable.filter((candidate) => {
    if (fastestDirect && candidate.legs.length > 1 && candidate.arrival >= fastestDirect.arrival) {
      return false;
    }
    return !viable.some((other) => {
      if (other === candidate) return false;
      // Same prefix route(s) plus extra leg(s) that arrive later (unless adding a substantive metro leg).
      if (hasPrefix(candidate.legs, other.legs) && other.arrival <= candidate.arrival &&
          (candidate.usedMetro === other.usedMetro || metroSeconds(index, candidate.legs) < 300)) {
        return true;
      }
      // Strictly dominated within the same metro/bus mode family: more legs and worse arrival.
      if (modeSignature(index, other.legs) === modeSignature(index, candidate.legs) &&
          other.legs.length < candidate.legs.length && other.arrival <= candidate.arrival) {
        return true;
      }
      return false;
    });
  });

  const unique = pruned.sort((a, b) => scoreCandidate(a) - scoreCandidate(b) || a.arrival - b.arrival);
  if (unique.length <= 1) return unique;

  const picked: Candidate[] = [];
  const usedKeys = new Set<string>();
  const usedModes = new Set<string>();
  const usedCorridors = new Set<string>();

  const take = (candidate: Candidate) => {
    const routeKey = routeSignature(index, candidate.legs);
    if (usedKeys.has(routeKey)) return;
    usedKeys.add(routeKey);
    usedModes.add(modeSignature(index, candidate.legs));
    usedCorridors.add(corridorSignature(index, candidate.legs));
    picked.push(candidate);
  };

  // 1. Best overall itinerary.
  take(unique[0]);

  // 2. Best itinerary with fewest transfers (if fewer than best overall).
  const fewestTransfers = [...unique].sort(
    (a, b) => a.legs.length - b.legs.length || scoreCandidate(a) - scoreCandidate(b),
  )[0];
  if (fewestTransfers && fewestTransfers.legs.length < unique[0].legs.length) take(fewestTransfers);

  // 3. Best itinerary per distinct mode combination (bus, metro, bus+metro).
  for (const candidate of unique) {
    if (picked.length >= MAX_RESULTS) break;
    if (!usedModes.has(modeSignature(index, candidate.legs))) take(candidate);
  }

  // 4. Fill remaining slots with distinct corridors first, then fastest remaining options.
  for (const candidate of unique) {
    if (picked.length >= MAX_RESULTS) break;
    if (usedCorridors.has(corridorSignature(index, candidate.legs))) continue;
    take(candidate);
  }
  for (const candidate of unique) {
    if (picked.length >= MAX_RESULTS) break;
    take(candidate);
  }

  return picked.sort((a, b) => a.arrival - b.arrival || a.legs.length - b.legs.length);
}

export function scheduledTransit(from: Point, to: Point, leavesAt: string, maxLegs = MAX_ROUNDS): TransitOption[] {
  const index = getIndex();
  const date = new Date(leavesAt);
  const start = date.getTime() / 1000;
  const maxBoardTime = start + DEPARTURE_WINDOW_SEC;
  const maxArrival = start + MAX_JOURNEY_SEC;
  const days = dayServices(index, date);
  const stopCount = index.stops.length;

  const destination = new Map<number, number>();
  const originStops: { stop: number; time: number; walk: number }[] = [];

  for (let stop = 0; stop < stopCount; stop++) {
    const point = index.points[stop];
    // One degree of latitude spans over 110 km. Skip distant stops before
    // evaluating either great-circle distance.
    const nearFrom = Math.abs(from.lat - point.lat) <= WALK_KM / 110;
    const nearTo = Math.abs(to.lat - point.lat) <= WALK_KM / 110;
    if (!nearFrom && !nearTo) continue;
    const startKm = nearFrom ? distanceKm(from, point) : Infinity;
    if (startKm <= WALK_KM) {
      const walk = walkSeconds(startKm);
      originStops.push({ stop, time: start + walk, walk });
    }
    const endKm = nearTo ? distanceKm(to, point) : Infinity;
    if (endKm <= WALK_KM) destination.set(stop, walkSeconds(endKm));
  }
  if (!originStops.length || !destination.size) return [];

  // Two-state label tracking: state 0 = bus-only, state 1 = includes at least one metro leg.
  // Keeping both prevents slightly faster bus-only schedules from hiding traffic-proof metro routes.
  const STATE_COUNT = 2;
  const stateIdx = (stop: number, usedMetro: 0 | 1) => stop * STATE_COUNT + usedMetro;
  const rounds = Math.max(1, Math.min(maxLegs, MAX_ROUNDS));
  const bestOverall = new Float64Array(stopCount * STATE_COUNT).fill(Infinity);
  const candidates: Candidate[] = [];

  let boardTime = new Float64Array(stopCount * STATE_COUNT).fill(Infinity);
  let boardWalk = new Float64Array(stopCount * STATE_COUNT);
  let boardNode: (JourneyNode | null)[] = new Array(stopCount * STATE_COUNT).fill(null);
  let marked = new Set<number>();

  for (const origin of originStops) {
    const slot = stateIdx(origin.stop, 0);
    if (origin.time < boardTime[slot]) {
      boardTime[slot] = origin.time;
      boardWalk[slot] = origin.walk;
      boardNode[slot] = null;
      marked.add(origin.stop);
    }
  }

  for (let round = 1; round <= rounds && marked.size > 0; round++) {
    const legMaxBoard = round === 1 ? maxBoardTime : maxArrival;
    const queue = new Map<number, number>();
    for (const stop of marked) {
      for (const { rp, pos } of index.stopPatterns[stop]) {
        const existing = queue.get(rp);
        if (existing === undefined || pos < existing) queue.set(rp, pos);
      }
    }

    const roundArr = new Float64Array(stopCount * STATE_COUNT).fill(Infinity);
    const roundNode: (JourneyNode | null)[] = new Array(stopCount * STATE_COUNT).fill(null);
    const improved = new Set<number>();

    // Scan each marked route-pattern once per prior mode state (0 = bus-only, 1 = has metro).
    const priorStates: (0 | 1)[] = round === 1 ? [0] : [0, 1];

    for (const [rpIdx, startPos] of queue) {
      const rp = index.routePatterns[rpIdx];
      if (!rp.trips.length) continue;
      // No more transfers are possible on the final leg. Only lines that
      // stop within walking distance of the destination can produce a result.
      if (round === rounds && !rp.stops.some((stop) => destination.has(stop))) continue;

      for (const priorMetro of priorStates) {
        const nextMetro: 0 | 1 = priorMetro === 1 || rp.mode === "metro" ? 1 : 0;

        for (const day of days) {
          if (!day.active[rp.service]) continue;
          const firstPossible = day.start + rp.trips[0].firstDep;
          const lastTrip = rp.trips[rp.trips.length - 1];
          const lastPossible = day.start + lastTrip.times[lastTrip.times.length - 1];
          if (lastPossible < start || firstPossible > maxArrival) continue;

          let activeTrip = -1;
          let boardStop = -1;
          let boardDep = 0;
          let boardWalkSec = 0;
          let prevNode: JourneyNode | null = null;
          let boardCampus = false;

          for (let pos = startPos; pos < rp.stops.length; pos++) {
            const stop = rp.stops[pos];

            if (activeTrip !== -1 && rp.dropoff[pos] && stop !== boardStop) {
              const arrival = day.start + rp.trips[activeTrip].times[pos * 2];
              if (arrival > maxArrival) break;
              const slot = stateIdx(stop, nextMetro);
              if (arrival >= boardDep && arrival < bestOverall[slot]) {
                bestOverall[slot] = arrival;
                const node: JourneyNode = {
                  arrival,
                  walk: boardWalkSec,
                  usedMetro: nextMetro,
                  leg: {
                    route: rp.route,
                    board: boardStop,
                    alight: stop,
                    departure: boardDep,
                    arrival,
                    campusTimetable: boardCampus,
                  },
                  prev: prevNode,
                  campusTimetable: boardCampus || (prevNode?.campusTimetable ?? false),
                };
                roundArr[slot] = arrival;
                roundNode[slot] = node;
                improved.add(slot);

                const finishWalk = destination.get(stop);
                if (finishWalk !== undefined) {
                  candidates.push(reconstruct(node, finishWalk));
                }
              }
            }

            if (rp.pickup[pos] && pos < rp.stops.length - 1) {
              const slot = stateIdx(stop, priorMetro);
              const ready = boardTime[slot];
              const prior = boardNode[slot];
              if (ready <= legMaxBoard && prior?.leg.route !== rp.route) {
                const currentDep = activeTrip !== -1 ? day.start + rp.trips[activeTrip].times[pos * 2 + 1] : Infinity;
                if (ready < currentDep) {
                  const candidateTrip = earliestTripAt(rp.trips, pos, day.start, ready, legMaxBoard);
                  if (candidateTrip !== -1) {
                    const dep = day.start + rp.trips[candidateTrip].times[pos * 2 + 1];
                    if (dep < currentDep) {
                      activeTrip = candidateTrip;
                      boardStop = stop;
                      boardDep = dep;
                      boardWalkSec = boardWalk[slot];
                      prevNode = prior;
                      boardCampus = rp.trips[candidateTrip].campusTimetable;
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    if (round === rounds || !improved.size) break;

    const nextBoardTime = new Float64Array(stopCount * STATE_COUNT).fill(Infinity);
    const nextBoardWalk = new Float64Array(stopCount * STATE_COUNT);
    const nextBoardNode: (JourneyNode | null)[] = new Array(stopCount * STATE_COUNT).fill(null);
    const nextMarked = new Set<number>();

    const offerNext = (stop: number, usedMetro: 0 | 1, time: number, walk: number, node: JourneyNode) => {
      if (time > maxArrival) return;
      const slot = stateIdx(stop, usedMetro);
      if (time < nextBoardTime[slot]) {
        nextBoardTime[slot] = time;
        nextBoardWalk[slot] = walk;
        nextBoardNode[slot] = node;
        nextMarked.add(stop);
      }
    };

    for (const slot of improved) {
      const stop = slot >> 1;
      const usedMetro = (slot & 1) as 0 | 1;
      const node = roundNode[slot]!;
      const arr = roundArr[slot];
      const sameBuffer = index.routes[node.leg.route][0] === "metro" ? SAME_STATION_BUFFER_SEC : TRANSFER_BUFFER_SEC;
      offerNext(stop, usedMetro, arr + sameBuffer, node.walk, node);
      for (const fp of index.footpaths[stop]) {
        offerNext(fp.to, usedMetro, arr + fp.walk + fp.buffer, node.walk + fp.walk, node);
      }
    }

    boardTime = nextBoardTime;
    boardWalk = nextBoardWalk;
    boardNode = nextBoardNode;
    marked = nextMarked;
  }

  return rankCandidates(index, candidates).map((candidate) => ({
    legs: candidate.legs.map((leg): TransitLeg => {
      const [mode, route] = index.routes[leg.route];
      return {
        mode,
        route,
        board: index.stops[leg.board][0],
        alight: index.stops[leg.alight][0],
        departure: new Date(leg.departure * 1000).toISOString(),
        arrival: new Date(leg.arrival * 1000).toISOString(),
      };
    }),
    minutes: Math.ceil((candidate.arrival - start) / 60),
    walkMinutes: Math.ceil(candidate.walk / 60),
    ...(candidate.campusTimetable ? { campusTimetable: true } : {}),
  }));
}
