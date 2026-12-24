"use client";

import { useId, useState } from "react";
import { estimateRide } from "@/app/ride-actions";
import type { RoadTimes as Durations } from "@/lib/road-estimates";
import { CAMPUS, type Draft, type Match } from "@/lib/trips";
import { RideRow } from "./ride-workspace";
import { Button } from "./ui/button";

function minutes(seconds: number | null) {
  if (seconds === null) return "Unavailable";
  return seconds === 0 ? "0 min" : `≈ ${Math.max(1, Math.round(seconds / 60))} min`;
}

function DriveDiagram({ draft, match, data }: { draft: Draft; match: Match; data: Durations }) {
  const toCampus = draft.direction === "to-campus";
  const stop = toCampus ? "pickup" : "drop-off";
  const orders = [
    { title: `Your ${stop} first`, first: draft.point.label, second: match.point.label },
    { title: `${match.name}’s ${stop} first`, first: match.point.label, second: draft.point.label },
  ];

  return (
    <>
      <h4>Estimated drive</h4>
      <div className="drive-orders">
        {orders.map(({ title, first, second }, order) => {
          const places = toCampus ? [first, second, CAMPUS.label] : [CAMPUS.label, first, second];
          const legs = toCampus
            ? [data.between[order], data.direct[1 - order]]
            : [data.direct[order], data.between[order]];

          return (
            <div className="drive-order" key={title}>
              <div className="drive-heading"><h5>{title}</h5><strong>{minutes(data.shared[order])}</strong></div>
              {legs.every((seconds) => seconds !== null) && legs.some(Boolean) && <div className="drive-track" aria-hidden="true">
                {legs.map((seconds, leg) => (
                  <span key={leg} data-leg={leg} style={{ flexGrow: seconds ?? 0 }} />
                ))}
              </div>}
              <ol className="drive-stops" aria-label="Stops in driving order">
                {places.map((place, index) => (
                  <li key={index}>
                    {place}
                    {index < legs.length && <span className="drive-leg-time" data-leg={index}>
                      <span className="sr-only">Drive to {places[index + 1]} </span>
                      {minutes(legs[index])}
                    </span>}
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
      </div>
      <dl className="drive-direct">
        <div><dt>Your direct drive</dt><dd>{minutes(data.direct[0])}</dd></div>
        <div><dt>{match.name}’s direct drive</dt><dd>{minutes(data.direct[1])}</dd></div>
      </dl>
      <small className="road-attribution"><a href="https://project-osrm.org/" target="_blank" rel="noreferrer">OSRM estimates</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></small>
    </>
  );
}

export function MatchRide({ draft, match, onRequest }: { draft: Draft; match: Match; onRequest?: () => void }) {
  const timesId = useId();
  const [data, setData] = useState<Durations | null>();
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const hasDriveTimes = Boolean(onRequest) && match.km > 0;

  async function load() {
    if (data) {
      setExpanded(!expanded);
      return;
    }
    setBusy(true);
    setExpanded(true);
    try {
      const result = await estimateRide(draft, match.id);
      setData(result.ok ? result.value : null);
    } catch {
      setData(null);
    } finally {
      setBusy(false);
    }
  }

  const timeDifference = match.minutes === 0 ? "Same departure" : `${match.minutes} min apart`;
  const distance = match.km === 0 ? "Same stop"
    : match.km < 0.1 ? `${Math.max(1, Math.round(match.km * 1000))} m between stops`
      : `${match.km.toFixed(1)} km between stops`;

  return (
    <div className="match-row">
      <RideRow trip={match} person={match.name} detail={`${timeDifference} · ${distance}`}>
        {hasDriveTimes && (
          <Button size="sm" variant="outline" disabled={busy} aria-expanded={expanded && !busy} aria-controls={timesId} onClick={() => void load()}>
            {busy ? "Checking drive times…" : data === null ? "Retry drive times" : expanded ? "Hide drive times" : "Drive times"}
          </Button>
        )}
        {onRequest && <Button size="sm" variant="outline" onClick={onRequest}>Request contact</Button>}
      </RideRow>
      {hasDriveTimes && <div id={timesId} className="road-times" hidden={!expanded || busy}>
        {data ? <DriveDiagram draft={draft} match={match} data={data} /> : data === null && <p role="status">Road estimates are unavailable.</p>}
      </div>}
    </div>
  );
}
