import { CAMPUS, distanceKm, localTripTime, type Direction, type Point } from "@/lib/trips";
import { scheduledTransit } from "./schedules";
import type { TransitLeg, TransitOption } from "./types";

// Campus visit guide, Secunderabad Railway Station (Gurudwara Point).
const station = { label: "Secunderabad Railway Station (Gurudwara Point)", lat: 17.434259, lng: 78.501577 };
const toCampus = [470, 500, 530, 590, 660, 720, 780, 850, 905, 965, 1040, 1095, 1155, 1215, 1275];
const fromCampus = [415, 475, 530, 560, 590, 660, 720, 780, 840, 905, 965, 1040, 1095, 1155, 1215];
const MINUTE = 60000;

function campusBus(earliest: number, direction: Direction): TransitLeg | null {
  const night = Date.parse(localTripTime(new Date(earliest)).slice(0, 10) + "T00:00:00+05:30");
  const towardCampus = direction === "to-campus";
  const departures = towardCampus ? toCampus : fromCampus;
  const departure = departures.map((minute) => night + minute * MINUTE).find((time) => time >= earliest);
  if (departure === undefined || departure > earliest + 120 * MINUTE) return null;
  return {
    mode: "bus", route: "212", board: towardCampus ? station.label : CAMPUS.label,
    alight: towardCampus ? CAMPUS.label : station.label,
    departure: new Date(departure).toISOString(), arrival: null,
  };
}

export function campusTransit(point: Point, direction: Direction, leavesAt: string): TransitOption[] {
  const requested = Date.parse(leavesAt);
  const towardCampus = direction === "to-campus";
  const footKm = distanceKm(point, station);
  const options: TransitOption[] = [];
  if (footKm <= 1) {
    const walkMinutes = Math.ceil(footKm * 15);
    const bus = campusBus(requested + (towardCampus ? walkMinutes * MINUTE : 0), direction);
    if (bus) options.push({ legs: [bus], walkMinutes, minutes: null, campusTimetable: true });
  }

  // The campus timetable lists departures only. The city feed reports implausible
  // multi-hour stop times on this service, so its arrival times cannot anchor transfers.
  if (towardCampus) {
    const feederOptions = scheduledTransit(point, station, leavesAt, 1);
    for (const feeder of feederOptions) {
      if (feeder.minutes === null) continue;
      const ready = requested + (feeder.minutes + 3) * MINUTE;
      const bus = campusBus(ready, direction);
      if (!bus || !bus.departure || Date.parse(bus.departure) > requested + 120 * MINUTE) continue;
      const direct = options.find((option) => option.legs.length === 1);
      if (direct && (feeder.legs[0].mode === "bus" || feeder.walkMinutes >= direct.walkMinutes)) continue;
      options.push({ ...feeder, legs: [...feeder.legs, bus], minutes: null, campusTimetable: true });
    }
  } else {
    const bus = campusBus(requested, direction);
    if (bus?.departure) {
      const onward = scheduledTransit(station, point, bus.departure, 1).find((option) => option.legs[0].mode === "metro");
      if (onward) {
        const [metro] = onward.legs;
        options.push({ ...onward, legs: [bus, { ...metro, departure: null, arrival: null }], minutes: null, campusTimetable: true });
      }
    }
  }
  return options;
}
