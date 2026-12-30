"use client";

import {
  ArrowDownUp, BusFront, ChevronDown,
} from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { connectRide, findRides, postRide, updatePhone } from "@/app/ride-actions";
import { pollVisible } from "@/lib/polling";
import { departureMinutesApart, rideSuggestions, shouldPromptToPost } from "@/lib/ride-suggestions";
import { CAMPUS, DAYS_AHEAD, MATCH_KM, MAX_STOPS, MAX_VACANCIES, distanceKm, findNearbyStops, localTripTime, stopError, tripDate, tripTime, type Direction, type Draft, type Match, type MatchSummary, type Point, type Trip } from "@/lib/trips";
import { TripMap } from "./trip-map";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

const RideDialog = dynamic(() => import("./ride-dialog"));
const RideWorkspace = dynamic(() => import("./ride-workspace").then((mod) => mod.RideWorkspace));
const MatchRide = dynamic(() => import("./match-ride").then((mod) => mod.MatchRide), {
  loading: () => <p className="empty-message" role="status">Loading ride…</p>,
});
const PlaceSearch = dynamic(() => import("./place-search").then((mod) => mod.PlaceSearch), {
  loading: () => <p role="status">Loading search…</p>,
});
const TransitOptions = dynamic(() => import("./transit-options").then((mod) => mod.TransitOptions), {
  loading: () => <p role="status">Loading schedules…</p>,
});

type Modal = "account" | "request" | "publish" | "no-match" | null;
type Endpoint = "pickup" | "drop-off";
type Props = {
  user: { id: string; email: string; phone: string | null } | null;
  configured: boolean;
  admin: boolean;
  examples: Match[];
  suggestedDate: string;
  today: string;
  dateLimit: string;
  failedSignIn: boolean;
};

export function HopAlong({ user, configured, admin, examples, suggestedDate, today, dateLimit, failedSignIn }: Props) {
  const router = useRouter();
  const [workspaceVersion, setWorkspaceVersion] = useState(0);
  const [transitOpen, setTransitOpen] = useState(false);
  const [direction, setDirection] = useState<Direction>("from-campus");
  const [point, setPoint] = useState<Point | null>(null);
  const [stops, setStops] = useState<Point[]>([]);
  const [date, setDate] = useState(suggestedDate.slice(0, 10));
  const [time, setTime] = useState(suggestedDate.slice(11, 16));
  const [modal, setModal] = useState<Modal>(user && !user.phone || failedSignIn ? "account" : null);
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [onboarded, setOnboarded] = useState(Boolean(user?.phone));
  const [editing, setEditing] = useState<Endpoint | "stop" | null>(null);
  const [pinSide, setPinSide] = useState<Endpoint | null>(null);
  const [manualPin, setManualPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState(failedSignIn ? "Google sign-in didn’t finish. Try signing in again." : "");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<{ draft: Draft; rides: MatchSummary[]; posted: boolean; tag?: string } | null>(null);
  const [seatCount, setSeatCount] = useState("1");
  const [pendingMatch, setPendingMatch] = useState<{ match: MatchSummary; stop: { index: number; label: string } } | null>(null);
  const pickupTrigger = useRef<HTMLButtonElement>(null);
  const dropOffTrigger = useRef<HTMLButtonElement>(null);
  const stopTrigger = useRef<HTMLButtonElement>(null);
  const results = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!user) return;
    const frame = requestAnimationFrame(() => {
      const saved = sessionStorage.getItem("hopalong:trip-draft");
      if (!saved) return;
      sessionStorage.removeItem("hopalong:trip-draft");
      try {
        const draft = JSON.parse(saved) as { direction: Direction; point: Point | null; stops?: Point[]; date: string; time: string };
        setDirection(draft.direction);
        setPoint(draft.point);
        setStops(draft.stops ?? []);
        setManualPin(draft.point?.label === "Pinned location");
        setDate(draft.date);
        setTime(draft.time);
      } catch { /* An invalid stored draft can be discarded. */ }
    });
    return () => cancelAnimationFrame(frame);
  }, [user]);

  useEffect(() => {
    if (!editing) return;
    const trigger = editing === "stop" ? stopTrigger : editing === "pickup" ? pickupTrigger : dropOffTrigger;
    function dismissOutside(event: MouseEvent) {
      if (event.target instanceof Node && !trigger.current?.closest("[data-place-editor]")?.contains(event.target)) {
        setEditing((current) => current === editing ? null : current);
      }
    }
    document.addEventListener("click", dismissOutside);
    return () => document.removeEventListener("click", dismissOutside);
  }, [editing]);

  const searchedDraft = result?.draft;
  const searchTag = result?.tag;
  useEffect(() => {
    if (!configured || !searchedDraft || busy || modal) return;
    return pollVisible(async (signal) => {
      if (Date.parse(searchedDraft.leavesAt) <= Date.now()) return;
      try {
        const { id, point, direction, leavesAt } = searchedDraft;
        const response = await findRides({ id, point, direction, leavesAt }, searchTag);
        if (!signal.aborted && response.ok && response.value) {
          const update = response.value;
          setResult((previous) => previous?.draft === searchedDraft ? { ...previous, ...update } : previous);
        }
      } catch {
        // Keep the last results while a background refresh is unavailable.
      }
    }, 15_000, 60_000, results.current);
  }, [searchedDraft, searchTag, configured, busy, modal]);

  function open(next: Modal) {
    setDialogError("");
    setModal(next);
  }

  function closeDialog() {
    if (!busy) open(null);
  }

  function invalidate() {
    setResult(null);
    setError("");
    setNotice("");
  }

  const outsideSide: Endpoint = direction === "from-campus" ? "drop-off" : "pickup";

  function choosePoint(value: Point, side: Endpoint, fromMap = false) {
    if (side !== outsideSide) setStops((current) => [...current].reverse());
    setDirection(side === "pickup" ? "to-campus" : "from-campus");
    setPoint(value);
    setManualPin(fromMap);
    setPinSide(null);
    setEditing(null);
    invalidate();
  }

  function selectCampus(side: Endpoint) {
    if (side === outsideSide) setStops((current) => [...current].reverse());
    setDirection(side === "pickup" ? "from-campus" : "to-campus");
    setEditing(null);
    invalidate();
  }

  function pickOnMap(side: Endpoint) {
    setEditing(null);
    setPinSide(side);
    requestAnimationFrame(() => {
      const map = document.getElementById("map-panel");
      if (map && window.matchMedia("(max-width: 760px)").matches) map.scrollIntoView({ block: "nearest" });
    });
  }

  function requireAccount() {
    if (user && onboarded) return false;
    open("account");
    return true;
  }

  function draftFromForm(): Draft | null {
    if (!point) { setError("Choose an off-campus location."); return null; }
    const value = new Date(`${date}T${time}:00+05:30`);
    const now = Date.now();
    if (!Number.isFinite(value.getTime()) || value.getTime() <= now || value.getTime() > now + DAYS_AHEAD * 86400000) {
      setError("Choose a departure in the next 30 days.");
      return null;
    }
    if (distanceKm(point, CAMPUS) < 0.35) {
      setError("Choose an off-campus location at least 350 m from the main gate.");
      return null;
    }
    if (!point.label.trim()) { setError("Add a name for your pinned location."); return null; }
    for (const [index, stop] of stops.entries()) {
      const issue = stopError(stop, point, stops.slice(0, index));
      if (issue) { setError(issue); return null; }
    }
    return { id: crypto.randomUUID(), point: { ...point, label: point.label.trim() }, stops, direction, leavesAt: value.toISOString() };
  }

  async function search(draft: Draft, posted = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (configured) {
        const response = await findRides(draft);
        if (!response.ok) { setError(response.error); return; }
        if (!response.value) return;
        setResult({ draft, ...response.value, posted });
        if (shouldPromptToPost(response.value.rides, configured, posted)) {
          setSeatCount("1");
          open("no-match");
        }
      } else {
        const now = Date.now();
        const rides = examples.flatMap((example) => {
          const nearby = findNearbyStops(draft.point, example);
          const minutes = departureMinutesApart(Date.parse(draft.leavesAt), Date.parse(example.leavesAt));
          const departure = Date.parse(example.leavesAt);
          return draft.direction === example.direction && nearby.length && departure > now
            ? [{ ...example, nearby, minutes }] : [];
        }).sort((a, b) => a.minutes - b.minutes);
        setResult({ draft, rides, posted });
      }
      requestAnimationFrame(() => {
        const panel = results.current;
        if (panel && panel.getBoundingClientRect().top > window.innerHeight * 0.82) panel.scrollIntoView({ block: "start" });
      });
    } catch { setError("Could not search for rides. Try again."); } finally { setBusy(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const draft = draftFromForm();
    if (!draft || (configured && requireAccount())) return;
    void search(result?.draft ?? draft, result?.posted ?? false);
  }

  function useTrip(trip: Trip) {
    const local = localTripTime(new Date(trip.leavesAt));
    setDirection(trip.direction);
    setPoint(trip.point);
    setStops(trip.stops);
    setManualPin(trip.point.label === "Pinned location");
    setDate(local.slice(0, 10));
    setTime(local.slice(11, 16));
    setPinSide(null);
    setEditing(null);
    document.getElementById("plan")?.scrollIntoView({ block: "start" });
    void search(trip, trip.availableSeats !== null);
  }

  async function publish(event: FormEvent) {
    event.preventDefault();
    if (!result || requireAccount()) return;
    setBusy(true);
    setDialogError("");
    try {
      const response = await postRide(result.draft, Number(seatCount));
      if (!response.ok) { setDialogError(response.error); return; }
      setResult({ ...result, posted: true });
      open(null);
      setNotice("Trip posted.");
      setWorkspaceVersion((version) => version + 1);
    } catch { setDialogError("Could not post your trip. Try again."); } finally { setBusy(false); }
  }

  async function confirmRequest() {
    if (!result || !pendingMatch) return;
    setDialogError("");
    setBusy(true);
    try {
      const { match, stop } = pendingMatch;
      const response = await connectRide(result.draft, match.id, stop.index);
      if (!response.ok) { setDialogError(response.error); return; }
      setResult({ ...result, tag: undefined, rides: result.rides.filter((trip) => trip.id !== match.id) });
      open(null);
      setNotice(`Request sent to ${match.name}.`);
      setWorkspaceVersion((version) => version + 1);
    } catch { setDialogError("Could not send the request. Try again."); } finally { setBusy(false); }
  }

  async function signIn() {
    setBusy(true);
    setDialogError("");
    try {
      sessionStorage.setItem("hopalong:trip-draft", JSON.stringify({ direction, point, stops, date, time }));
      const { authClient } = await import("@/lib/auth-client");
      const response = await authClient.signIn.social({ provider: "google", callbackURL: "/", errorCallbackURL: "/?signin=failed" });
      if (response.error) setDialogError(response.error.message ?? "Could not start Google sign-in.");
    } catch { setDialogError("Could not start Google sign-in. Try again."); } finally { setBusy(false); }
  }

  async function signOut() {
    setBusy(true);
    try {
      const { authClient } = await import("@/lib/auth-client");
      const { error } = await authClient.signOut();
      if (error) { setDialogError("Could not sign out. Try again."); return; }
      open(null);
      setOnboarded(false);
      setPhone("");
      invalidate();
      router.refresh();
    } catch { setDialogError("Could not sign out. Try again."); } finally { setBusy(false); }
  }

  async function submitPhone(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setDialogError("");
    try {
      const response = await updatePhone(phone);
      if (!response.ok) { setDialogError(response.error); return; }
      setPhone(response.value);
      setOnboarded(true);
      open(null);
    } catch { setDialogError("Could not save your number. Try again."); } finally { setBusy(false); }
  }

  function renderMatches(draft: Draft, rides: MatchSummary[]) {
    return <div className="ride-list">
      {rides.map((ride) => <MatchRide
        key={`${draft.id}:${ride.id}`}
        draft={draft}
        match={ride}
        disabled={busy}
        onRequest={configured ? (stop) => { setPendingMatch({ match: ride, stop }); open("request"); } : undefined}
      />)}
    </div>;
  }

  const { suggested, alternatives } = rideSuggestions(result?.rides ?? []);
  const requestedDay = result && localTripTime(new Date(result.draft.leavesAt)).slice(0, 10);
  const sameDayAlternatives = alternatives.filter((ride) =>
    localTripTime(new Date(ride.leavesAt)).slice(0, 10) === requestedDay
  );
  function locationControl(side: Endpoint) {
    const label = side === "pickup" ? "Pickup" : "Drop-off";
    const value = side === outsideSide ? point?.label : CAMPUS.label;
    const open = editing === side;
    const trigger = side === "pickup" ? pickupTrigger : dropOffTrigger;
    return (
      <div className="location-row" data-place-editor onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        setEditing(null);
        trigger.current?.focus();
      }}>
        <button
          type="button"
          ref={trigger}
          className="location-trigger"
          aria-label={`${label}: ${value ?? "Choose a location"}`}
          aria-expanded={open}
          aria-controls={open ? `location-${side}` : undefined}
          onClick={() => { setEditing(open ? null : side); setPinSide(null); }}
        >
          <span className="field-label">{label}</span>
          <span className="location-value"><span className={value ? "" : "location-placeholder"}>{value ?? "Choose a location"}</span><ChevronDown size={15} /></span>
        </button>
        {open && <div className="inline-picker" id={`location-${side}`}>
          <PlaceSearch label={`Search ${side} places`} onSelect={(place) => {
            choosePoint(place, side);
            trigger.current?.focus();
          }}>
            <div className="inline-picker-actions">
              {side === outsideSide && <button type="button" onClick={() => selectCampus(side)}>Use BITS Hyderabad</button>}
              <button type="button" onClick={() => pickOnMap(side)}>Choose on map</button>
            </div>
          </PlaceSearch>
        </div>}
      </div>
    );
  }

  return (<>
    <header className="site-header">
      <div className="site-nav shell">
        <strong className="brand">RYDE</strong>
        <nav className="nav-actions" aria-label="Main navigation">
          <Link href="/about">About</Link>
          {admin && <Link prefetch={false} href="/admin" className="nav-admin">Admin</Link>}
          {user && onboarded && <a href="#my-trips">My rides</a>}
          {user && onboarded && <Link prefetch={false} href="/messages" className="nav-messages">Messages</Link>}
          <Button variant="outline" className="nav-account" onClick={() => open("account")}>{user ? "Account" : "Sign in"}</Button>
        </nav>
      </div>
    </header>
    <main className="shell main-content">
      <div className="trip-layout" id="plan">
        <form className="trip-form" onSubmit={submit}>
          <h1>Find a ride</h1>
          <div className="location-stack">
            {locationControl("pickup")}
            {locationControl("drop-off")}
            <Button variant="outline" size="icon" className="swap-button" type="button" aria-label="Swap pickup and drop-off" title="Swap pickup and drop-off" onClick={() => {
              setDirection(direction === "from-campus" ? "to-campus" : "from-campus");
              setStops((current) => [...current].reverse());
              setEditing(null);
              setPinSide(null);
              invalidate();
            }}><ArrowDownUp /></Button>
          </div>
          {point && manualPin && <label key={`${point.lat},${point.lng}`} className="pin-field">
            <span className="field-label">Location name</span>
            <Input defaultValue={point.label === "Pinned location" ? "" : point.label} maxLength={120} placeholder="e.g. Station entrance" onBlur={(event) => { if (event.target.value.trim()) choosePoint({ ...point, label: event.target.value.trim() }, outsideSide, true); }} />
          </label>}
          <div className="stop-editor" data-place-editor onKeyDown={(event) => {
            if (event.key === "Escape" && editing === "stop") {
              setEditing(null);
              stopTrigger.current?.focus();
            }
          }}>
            {stops.length > 0 && <ol className="planned-stops" aria-label="Stops in travel order">
              {stops.map((stop, index) => <li key={`${stop.lat},${stop.lng}`}>
                <span>{index + 1}. {stop.label}</span>
                <button type="button" aria-label={`Remove ${stop.label}`} onClick={() => {
                  setStops((current) => current.filter((_, item) => item !== index));
                  invalidate();
                }}>Remove</button>
              </li>)}
            </ol>}
            <button ref={stopTrigger} type="button" className="add-stop" disabled={stops.length >= MAX_STOPS} aria-expanded={editing === "stop"} onClick={() => {
              setEditing(editing === "stop" ? null : "stop");
              setPinSide(null);
              setError("");
            }}>Add stop</button>
            {editing === "stop" && <PlaceSearch label="Search for a stop" onSelect={(value) => {
              const issue = stopError(value, point, stops);
              if (issue) { setError(issue); return; }
              setStops((current) => [...current, value]);
              setEditing(null);
              invalidate();
              stopTrigger.current?.focus();
            }} />}
          </div>
          <div className="schedule-row">
            <label><span className="field-label">Date</span><Input required type="date" aria-label="Departure date" min={today} max={dateLimit} value={date} onChange={(event) => { setDate(event.target.value); invalidate(); }} /></label>
            <label><span className="field-label">Time (IST)</span><Input required type="time" aria-label="Departure time" value={time} onChange={(event) => { setTime(event.target.value); invalidate(); }} /></label>
          </div>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="trip-actions">
            <Button className="search-submit" size="lg" disabled={busy} type="submit">{busy ? "Searching…" : "Find rides"}</Button>
            <Button className="transit-trigger" size="icon" type="button" aria-label="Public transport" title="Public transport"
              aria-haspopup="dialog" aria-expanded={transitOpen} onClick={() => setTransitOpen(true)}>
              <BusFront aria-hidden="true" />
            </Button>
            {transitOpen && <RideDialog className="transit-dialog" title="Public transport"
              description="Scheduled buses and metro · IST" onClose={() => setTransitOpen(false)}>
              <TransitOptions point={point} direction={direction} date={date} time={time} />
            </RideDialog>}
          </div>
        </form>
        <div id="map-panel"><TripMap direction={direction} point={point} stops={stops} picking={pinSide !== null} onPick={(value) => { if (pinSide) choosePoint(value, pinSide, true); }} onToggle={() => { if (pinSide) setPinSide(null); else pickOnMap(outsideSide); }} /></div>
      </div>
      {result && <section className="results-section" ref={results} aria-label="Ride results">
        <div className="section-heading">
          <div>
            <h2>{configured ? "Suggested rides" : "Example matches"}</h2>
            <p>Same direction · within {MATCH_KM} km · within 2 hours</p>
          </div>
          {configured && !result.posted && <Button variant="outline" disabled={busy} onClick={() => { setSeatCount("1"); open("publish"); }}>Post a ride</Button>}
        </div>
        {notice && <p className="notice" role="status">{notice} <a href="#my-trips">My rides</a></p>}
        {suggested.length > 0
          ? renderMatches(result.draft, suggested)
          : <p className="empty-message" role="status">No rides found within 2 hours of {tripTime(result.draft.leavesAt)} on {tripDate(result.draft.leavesAt)}.
            {sameDayAlternatives.length === 0 && " There are no other matching departures that day."}</p>}
        {sameDayAlternatives.length > 0 && modal !== "no-match" && <section className="results-section" aria-labelledby="other-departures">
          <div className="section-heading"><div>
            <h2 id="other-departures">Other departures that day</h2>
            <p>Nearby rides at different times</p>
          </div></div>
          {renderMatches(result.draft, sameDayAlternatives)}
        </section>}
      </section>}
      {user && onboarded && <RideWorkspace key={user.id} refreshVersion={workspaceVersion} onUseTrip={useTrip} />}
    </main>
    {modal === "account" && <RideDialog
      title={user ? onboarded ? "Your account" : "Add your phone number" : "Sign in to RYDE"}
      description={user ? onboarded ? user.email : "Your number is shared only after you and another rider agree to connect." : "Use your Google account to post trips and connect with ride partners."}
      onClose={closeDialog}
    >
      {!user && <p id="signup-disclaimer" className="dialog-note">
        <strong>Disclaimer.</strong> RYDE is an independent service with no official affiliation with BITS Pilani.
        Riders are responsible for their own conduct. RYDE is not responsible for users’ actions or for incidents
        arising from rides arranged through the platform.
      </p>}
      {dialogError && <p className="inline-error" role="alert">{dialogError}</p>}
      {user ? <form className="account-form" onSubmit={submitPhone}>
        <label htmlFor="rider-phone" className="field-label">Phone number</label>
        <Input id="rider-phone" type="tel" autoComplete="tel" maxLength={32} placeholder="+91 98765 43210" value={phone} onChange={(event) => setPhone(event.target.value)} required />
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : onboarded ? "Save number" : "Save and continue"}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => void signOut()}>Sign out</Button>
      </form> : configured ? <Button type="button" disabled={busy} aria-describedby="signup-disclaimer" onClick={() => void signIn()}>Continue with Google</Button>
        : <p className="dialog-note">Google sign-in is unavailable in this demo.</p>}
    </RideDialog>}
    {(modal === "publish" || modal === "no-match") && <RideDialog
      title={modal === "no-match" ? "No rides near your time" : "Post a ride"}
      description={modal === "no-match" && result
        ? `Post your ride for ${tripDate(result.draft.leavesAt)} at ${tripTime(result.draft.leavesAt)} (IST) so others can join you.`
        : "Choose how many riders can join. You’ll review each request in My rides."}
      onClose={closeDialog}
      className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      footer={<>
        {modal === "no-match" && <Button type="button" variant="muted" disabled={busy} onClick={closeDialog}>Not now</Button>}
        <Button type="submit" form="publish-ride-form" disabled={busy}>{busy ? "Posting…" : "Post ride"}</Button>
      </>}
    >
      {modal === "no-match" && result && sameDayAlternatives.length > 0 && <section aria-labelledby="dialog-other-departures">
        <h3 id="dialog-other-departures" className="mb-2 text-sm font-medium">Other departures that day</h3>
        {renderMatches(result.draft, sameDayAlternatives)}
      </section>}
      <form id="publish-ride-form" className="account-form" onSubmit={publish}>
        {dialogError && <p className="inline-error" role="alert">{dialogError}</p>}
        <label htmlFor="ride-vacancies" className="field-label">Open seats</label>
        <Input id="ride-vacancies" type="number" min={1} max={MAX_VACANCIES} step={1} required
          value={seatCount} onChange={(event) => setSeatCount(event.target.value)} />
      </form>
    </RideDialog>}
    {modal === "request" && pendingMatch && <RideDialog
      title={`Join ${pendingMatch.match.name}’s ride`}
      description={`Request one seat for ${tripDate(pendingMatch.match.leavesAt)} at ${tripTime(pendingMatch.match.leavesAt)}. Your numbers are shared when the organizer approves.`}
      onClose={closeDialog}
      footer={<>
        <Button variant="outline" disabled={busy} onClick={closeDialog}>Go back</Button>
        <Button disabled={busy} onClick={() => void confirmRequest()}>{busy ? "Sending…" : "Send request"}</Button>
      </>}
    >
      {dialogError && <p className="inline-error" role="alert">{dialogError}</p>}
      <p className="request-stop">{result?.draft.direction === "to-campus" ? "Pickup" : "Drop-off"} · {pendingMatch.stop.label}</p>
    </RideDialog>}
  </>);
}
