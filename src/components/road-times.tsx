"use client";

import { useState } from "react";
import { estimateRide } from "@/app/ride-actions";
import type { RoadTimes as Durations } from "@/lib/road-estimates";
import type { Draft, Match } from "@/lib/trips";
import { Button } from "./ui/button";

function minutes(seconds: number | null) {
  if (seconds === null) return "Unavailable";
  return seconds === 0 ? "0 min" : `~${Math.max(1, Math.round(seconds / 60))} min`;
}

export function RoadTimes({ draft, match }: { draft: Draft; match: Match }) {
  const [data, setData] = useState<Durations | null>();
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    try {
      const result = await estimateRide(draft, match.id);
      setData(result.ok ? result.value : null);
    } catch {
      setData(null);
    } finally {
      setBusy(false);
    }
  }

  if (data === undefined || data === null) return (
    <div className="road-times">
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void load()}>{busy ? "Checking drive times…" : data === null ? "Retry drive times" : "Drive times"}</Button>
      {data === null && <small role="status">Road estimates are unavailable.</small>}
    </div>
  );

  return <div className="road-times">
    <dl>
      <div><dt>{draft.direction === "to-campus" ? "Between pickups" : "Between drop-offs"} · you to them</dt><dd>{minutes(data.between[0])}</dd></div>
      <div><dt>Your direct trip</dt><dd>{minutes(data.direct[0])}</dd></div>
      <div><dt>{match.name}’s direct trip</dt><dd>{minutes(data.direct[1])}</dd></div>
      <div><dt>Shared drive · your stop first</dt><dd>{minutes(data.shared[0])}</dd></div>
      <div><dt>Shared drive · their stop first</dt><dd>{minutes(data.shared[1])}</dd></div>
    </dl>
    <small className="road-attribution"><a href="https://project-osrm.org/" target="_blank" rel="noreferrer">OSRM estimates</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></small>
  </div>;
}
