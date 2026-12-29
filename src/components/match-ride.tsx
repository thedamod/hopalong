"use client";

import { useId, useState } from "react";
import { estimateRide } from "@/app/ride-actions";
import type { RoadTimes as Durations } from "@/lib/road-estimates";
import { CAMPUS, tripDate, type Draft, type MatchSummary } from "@/lib/trips";
import { MATCH_WINDOW_MINUTES } from "@/lib/ride-suggestions";
import { RideRow } from "./ride-workspace";
import { Button } from "./ui/button";

function minutes(seconds: number | null) {
  if (seconds === null) return "Unavailable";
  return seconds === 0 ? "0 min" : `≈ ${Math.max(1, Math.round(seconds / 60))} min`;
}

function DriveDiagram({ draft, match, data }: { draft: Draft; match: MatchSummary; data: Durations }) {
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

type Estimate = Extract<Awaited<ReturnType<typeof estimateRide>>, { ok: true }>["value"];

function stopDistance(km: number) {
  if (km === 0) return "Same location";
  return km < 1 ? `${Math.max(1, Math.round(km * 1000))} m away` : `${km.toFixed(1)} km away`;
}

export function MatchRide({ draft, match, onRequest, disabled }: { draft: Draft; match: MatchSummary; onRequest?: (stop: { index: number; label: string }) => void; disabled?: boolean }) {
  const timesId = useId();
  const stopName = (index: number) => index === 0 ? match.point.label : match.stops[index - 1].label;
  const [selectedIndex, setSelectedIndex] = useState(match.nearby[0].index);
  const selected = match.nearby.find((stop) => stop.index === selectedIndex) ?? match.nearby[0];
  const [data, setData] = useState<Estimate>();
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const hasDriveTimes = Boolean(onRequest) && (selected.km > 0 || match.stops.length > 0);

  async function load() {
    if (data) {
      setExpanded(!expanded);
      return;
    }
    setBusy(true);
    setExpanded(true);
    try {
      const result = await estimateRide(draft, match.id, selected.index);
      setData(result.ok ? result.value : null);
    } catch {
      setData(null);
    } finally {
      setBusy(false);
    }
  }

  const sameDay = tripDate(match.leavesAt) === tripDate(draft.leavesAt);
  const timeDifference = match.minutes === 0 ? "Same departure" : sameDay || match.minutes <= MATCH_WINDOW_MINUTES ? `${match.minutes} min apart` : null;
  const stopLabel = draft.direction === "to-campus" ? "Pickup" : "Drop-off";

  return (
    <div className="match-row">
      <RideRow trip={match} person={match.name} detail={[timeDifference, stopDistance(selected.km)].filter(Boolean).join(" · ")} extra={
        match.nearby.length > 1 ? <label className="match-stop-picker">
          <span>{stopLabel}</span>
          <select value={selected.index} disabled={busy} onChange={(event) => {
            setSelectedIndex(Number(event.target.value));
            setData(undefined);
            setExpanded(false);
          }}>
            {match.nearby.map((stop) => <option key={stop.index} value={stop.index}>{stopName(stop.index)} · {stopDistance(stop.km)}</option>)}
          </select>
        </label> : selected.index > 0 && <p>{stopLabel} · {stopName(selected.index)}</p>
      }>
        {hasDriveTimes && (
          <Button size="sm" variant="outline" disabled={busy} aria-expanded={expanded && !busy} aria-controls={timesId} onClick={() => void load()}>
            {busy ? "Checking drive times…" : data === null ? "Retry drive times" : expanded ? "Hide drive times" : "Drive times"}
          </Button>
        )}
        {onRequest && <Button size="sm" variant="outline" disabled={disabled} onClick={() => onRequest({ index: selected.index, label: stopName(selected.index) })}>Request to join</Button>}
      </RideRow>
      {hasDriveTimes && <div id={timesId} className="road-times" hidden={!expanded || busy}>
        {data?.kind === "comparison" && <DriveDiagram draft={draft} match={match} data={data.data} />}
        {data?.kind === "itinerary" && <>
          <h4>Rough drive estimate · {minutes(data.total)}</h4>
          <ol className="ride-estimate-stops">
            {data.places.map((place, index) => <li key={index}>{place}
              {index < data.legs.length && <small> · {minutes(data.legs[index])} to {data.places[index + 1]}</small>}
            </li>)}
          </ol>
          <small className="road-attribution"><a href="https://project-osrm.org/" target="_blank" rel="noreferrer">OSRM estimates</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></small>
        </>}
        {data === null && <p role="status">Road estimates are unavailable.</p>}
      </div>}
    </div>
  );
}
