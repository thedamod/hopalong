"""Build the compressed runtime schedule from the two Hyderabad GTFS archives."""
import csv
import gzip
import io
import json
import sys
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]


def rows(archive, entry):
    if entry in archive.namelist():
        with archive.open(entry) as source:
            yield from csv.DictReader(io.TextIOWrapper(source, encoding="utf-8-sig"))


def seconds(value):
    hours, minutes, remainder = map(int, value.split(":"))
    return hours * 3600 + minutes * 60 + remainder


def normalize_bus_times(times):
    """Fix TGSRTC GTFS cumulative timestamp bug where raw[k] = raw[k-1] + elapsed[k]."""
    if len(times) < 6:
        return times
    arr_deltas = [times[k * 2] - times[(k - 1) * 2] for k in range(1, len(times) // 2)]
    raw_span = times[-2] - times[0]
    if raw_span > 2 * arr_deltas[-1] and all(arr_deltas[i] >= arr_deltas[i - 1] for i in range(1, len(arr_deltas))):
        t0 = times[1]
        out = [times[0], t0]
        for k in range(1, len(times) // 2):
            out.append(t0 + (times[k * 2] - times[(k - 1) * 2]))
            out.append(t0 + (times[k * 2 + 1] - times[(k - 1) * 2 + 1]))
        return out
    return times


def add_feed(data, filename, mode):
    with ZipFile(filename) as archive:
        stop_ids = {}
        for row in rows(archive, "stops.txt"):
            stop_ids[row["stop_id"]] = len(data["stops"])
            data["stops"].append([row["stop_name"], float(row["stop_lat"]), float(row["stop_lon"])])

        route_ids = {}
        for row in rows(archive, "routes.txt"):
            route_id = row["route_id"]
            label = route_id.title() + " Line" if mode == "metro" else row.get("route_short_name") or row["route_long_name"]
            route_ids[route_id] = len(data["routes"])
            data["routes"].append([mode, label])

        calendars = {}
        for row in rows(archive, "calendar.txt"):
            days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
            calendars[row["service_id"]] = {
                "start": row["start_date"], "end": row["end_date"], "days": [int(row[day]) for day in days], "exceptions": {},
            }
        for row in rows(archive, "calendar_dates.txt"):
            calendar = calendars.setdefault(row["service_id"], {"start": "", "end": "", "days": [], "exceptions": {}})
            calendar["exceptions"][row["date"]] = int(row["exception_type"])
        service_ids = {service: len(data["services"]) + i for i, service in enumerate(calendars)}
        data["services"].extend(calendars.values())

        times = defaultdict(list)
        for row in rows(archive, "stop_times.txt"):
            if row["arrival_time"] and row["departure_time"]:
                times[row["trip_id"]].append((
                    int(row["stop_sequence"]),
                    stop_ids[row["stop_id"]],
                    seconds(row["arrival_time"]),
                    seconds(row["departure_time"]),
                    int(row.get("pickup_type") or 0) == 0,
                    int(row.get("drop_off_type") or 0) == 0,
                ))

        pattern_ids = {}
        for row in rows(archive, "trips.txt"):
            stop_times = sorted(times.pop(row["trip_id"], []))
            if len(stop_times) < 2:
                continue
            pattern = tuple((stop, pickup, dropoff) for _, stop, _, _, pickup, dropoff in stop_times)
            if pattern not in pattern_ids:
                pattern_ids[pattern] = len(data["patterns"])
                data["patterns"].append(pattern)
            flat_times = [time for _, _, arrive, leave, _, _ in stop_times for time in (arrive, leave)]
            if mode == "bus":
                flat_times = normalize_bus_times(flat_times)
            data["trips"].append((
                route_ids[row["route_id"]],
                service_ids[row["service_id"]],
                pattern_ids[pattern],
                flat_times,
            ))


def main():
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python scripts/import-transit.py <bus.zip> <metro.zip>")
    data = {key: [] for key in ("stops", "routes", "services", "patterns", "trips")}
    add_feed(data, sys.argv[1], "bus")
    add_feed(data, sys.argv[2], "metro")
    data_file = ROOT / "src/lib/transit/hyderabad.json.gz"
    data_file.write_bytes(gzip.compress(json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode(), mtime=0))
    print(f"{len(data['trips']):,} trips from {len(data['routes']):,} routes")


if __name__ == "__main__":
    main()
