"use client";

import {
  ArrowDownUp, ChevronDown,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { connectRide, findRides, postRide, updatePhone } from "@/app/ride-actions";
import { authClient } from "@/lib/auth-client";
import { CAMPUS, DAYS_AHEAD, LANDMARKS, MATCH_KM, MATCH_MINUTES, distanceKm, localTripTime, type Direction, type Draft, type Match, type Point, type Trip } from "@/lib/trips";
import { RideRow, RideWorkspace, SignOutButton } from "./ride-workspace";
import { TripMap } from "./trip-map";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";

type Modal = "account" | "location" | "request" | null;
type Props = {
  user: { id: string; name: string; email: string; phone: string | null } | null;
  configured: boolean;
  examples: Match[];
  suggestedDate: string;
  today: string;
  dateLimit: string;
  failedSignIn: boolean;
};

export function HopAlong({ user, configured, examples, suggestedDate, today, dateLimit, failedSignIn }: Props) {
  const router = useRouter();
  const [direction, setDirection] = useState<Direction>("from-campus");
  const [point, setPoint] = useState<Point | null>(null);
  const [date, setDate] = useState(suggestedDate.slice(0, 10));
  const [time, setTime] = useState(suggestedDate.slice(11, 16));
  const [modal, setModal] = useState<Modal>(user && !user.phone || failedSignIn ? "account" : null);
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [onboarded, setOnboarded] = useState(Boolean(user?.phone));
  const [picking, setPicking] = useState(false);
  const [placeSearch, setPlaceSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState(failedSignIn ? "Google sign-in didn’t finish. Try signing in again." : "");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<{ draft: Draft; rides: Match[]; posted: boolean } | null>(null);
  const [pendingMatch, setPendingMatch] = useState<Match | null>(null);
  const results = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!user) return;
    const frame = requestAnimationFrame(() => {
      const saved = sessionStorage.getItem("hopalong:trip-draft");
      if (!saved) return;
      sessionStorage.removeItem("hopalong:trip-draft");
      try {
        const draft = JSON.parse(saved) as { direction: Direction; point: Point | null; date: string; time: string };
        setDirection(draft.direction);
        setPoint(draft.point);
        setDate(draft.date);
        setTime(draft.time);
      } catch { /* An invalid stored draft can be discarded. */ }
    });
    return () => cancelAnimationFrame(frame);
  }, [user]);

  function open(next: Modal) {
    setDialogError("");
    setModal(next);
  }

  function invalidate() {
    setResult(null);
    setError("");
    setNotice("");
  }

  function choosePoint(value: Point) {
    setPoint(value);
    setPicking(false);
    invalidate();
    if (modal === "location") open(null);
  }

  function pickOnMap() {
    open(null);
    setPicking(true);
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
    return { id: crypto.randomUUID(), point: { ...point, label: point.label.trim() }, direction, leavesAt: value.toISOString() };
  }

  async function search(draft: Draft, posted = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (configured) {
        const response = await findRides(draft);
        if (!response.ok) { setError(response.error); return; }
        setResult({ draft, rides: response.value, posted });
      } else {
        const rides = examples.flatMap((example) => {
          const km = distanceKm(draft.point, example.point);
          const minutes = Math.abs(Date.parse(draft.leavesAt) - Date.parse(example.leavesAt)) / 60000;
          return draft.direction === example.direction && km <= MATCH_KM && minutes <= MATCH_MINUTES ? [{ ...example, km, minutes: Math.round(minutes) }] : [];
        });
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
    setDate(local.slice(0, 10));
    setTime(local.slice(11, 16));
    setPicking(false);
    document.getElementById("plan")?.scrollIntoView({ block: "start" });
    void search(trip, true);
  }

  async function publish() {
    if (!result || requireAccount()) return;
    setBusy(true);
    setError("");
    try {
      const response = await postRide(result.draft);
      if (!response.ok) { setError(response.error); return; }
      setResult({ ...result, posted: true });
      setNotice("Trip posted.");
    } catch { setError("Could not post your trip. Try again."); } finally { setBusy(false); }
  }

  async function confirmRequest() {
    if (!result || !pendingMatch) return;
    setDialogError("");
    setBusy(true);
    try {
      const response = await connectRide(result.draft, pendingMatch.id);
      if (!response.ok) { setDialogError(response.error); return; }
      setResult({ ...result, posted: true, rides: result.rides.filter((trip) => trip.id !== pendingMatch.id) });
      open(null);
      setNotice(`Request sent to ${pendingMatch.name}.`);
    } catch { setDialogError("Could not send the request. Try again."); } finally { setBusy(false); }
  }

  async function signIn() {
    setBusy(true);
    setDialogError("");
    try {
      sessionStorage.setItem("hopalong:trip-draft", JSON.stringify({ direction, point, date, time }));
      const response = await authClient.signIn.social({ provider: "google", callbackURL: "/", errorCallbackURL: "/?signin=failed" });
      if (response.error) setDialogError(response.error.message ?? "Could not start Google sign-in.");
    } catch { setDialogError("Could not start Google sign-in. Try again."); } finally { setBusy(false); }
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
      router.refresh();
    } catch { setDialogError("Could not save your number. Try again."); } finally { setBusy(false); }
  }

  const shown = result?.rides ?? [];
  const locations = LANDMARKS.filter((location) => `${location.label} ${location.detail}`.toLowerCase().includes(placeSearch.trim().toLowerCase()));
  const placeControl = <button type="button" className="location-value" aria-label={`${direction === "from-campus" ? "Drop-off" : "Pickup"}: ${point?.label ?? "Choose a location"}`} onClick={() => { setPlaceSearch(""); open("location"); }}>
    <span className={point ? "" : "location-placeholder"}>{point?.label ?? "Choose a location"}</span><ChevronDown size={15} />
  </button>;
  const campusControl = <span className="location-value">{CAMPUS.label}</span>;

  return (<>
    <header className="site-header">
      <div className="site-nav shell">
        <strong className="brand">HopAlong</strong>
        <Button variant="outline" className="nav-account" onClick={() => open("account")}>{user ? "Account" : "Sign in"}</Button>
      </div>
    </header>
    <main className="shell main-content">
      <div className="trip-layout" id="plan">
        <form className="trip-form" onSubmit={submit}>
          <h1>Find a ride</h1>
          <div className="location-stack">
            <div className="location-row"><span className="field-label">Pickup</span>{direction === "from-campus" ? campusControl : placeControl}</div>
            <div className="location-row"><span className="field-label">Drop-off</span>{direction === "from-campus" ? placeControl : campusControl}</div>
            <Button variant="outline" size="icon" className="swap-button" type="button" aria-label="Swap pickup and drop-off" title="Swap pickup and drop-off" onClick={() => {
              setDirection(direction === "from-campus" ? "to-campus" : "from-campus");
              invalidate();
            }}><ArrowDownUp /></Button>
          </div>
          {point && !LANDMARKS.some((place) => place.lat === point.lat && place.lng === point.lng) && <label key={`${point.lat},${point.lng}`} className="pin-field">
            <span className="field-label">Location name</span>
            <Input defaultValue={point.label === "Pinned location" ? "" : point.label} maxLength={120} placeholder="e.g. Station entrance" onBlur={(event) => { if (event.target.value.trim()) choosePoint({ ...point, label: event.target.value.trim() }); }} />
          </label>}
          <div className="schedule-row">
            <label><span className="field-label">Date</span><Input required type="date" aria-label="Departure date" min={today} max={dateLimit} value={date} onChange={(event) => { setDate(event.target.value); invalidate(); }} /></label>
            <label><span className="field-label">Time (IST)</span><Input required type="time" aria-label="Departure time" value={time} onChange={(event) => { setTime(event.target.value); invalidate(); }} /></label>
          </div>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <Button className="search-submit" size="lg" disabled={busy} type="submit">{busy ? "Searching…" : "Find rides"}</Button>
        </form>
        <div id="map-panel"><TripMap direction={direction} point={point} picking={picking} onPick={choosePoint} onToggle={() => setPicking(!picking)} /></div>
      </div>
      {result && <section className="results-section" ref={results} aria-label="Ride results">
        <div className="section-heading">
          <div>
            <h2>{configured ? "Matching rides" : "Example matches"}</h2>
            <p>±{MATCH_MINUTES} min · {MATCH_KM} km</p>
          </div>
          {configured && !result.posted && <Button variant="outline" disabled={busy} onClick={() => void publish()}>Post my trip</Button>}
        </div>
        {notice && <p className="notice" role="status">{notice} <a href="#my-trips">My trips</a></p>}
        {shown.length ? <div className="ride-list">
          {shown.map((trip) => <RideRow key={trip.id} trip={trip} person={trip.name}>
            {configured && <Button variant="outline" size="sm" onClick={() => { setPendingMatch(trip); open("request"); }}>Request contact</Button>}
          </RideRow>)}
        </div> : <p className="empty-message">No matching rides yet.</p>}
      </section>}
      {user && onboarded && <RideWorkspace key={user.id} userId={user.id} onUseTrip={useTrip} />}
    </main>
    <Dialog open={modal !== null} onOpenChange={(isOpen) => { if (!isOpen && !busy) open(null); }}>
      <DialogContent>
        {modal === "location" && <>
          <DialogHeader><DialogTitle>Choose a location</DialogTitle><DialogDescription>Select a landmark or place an exact pin on the map.</DialogDescription></DialogHeader>
          <Input type="search" aria-label="Filter suggested locations" placeholder="Search suggested places" value={placeSearch} onChange={(event) => setPlaceSearch(event.target.value)} />
          <div className="place-list">
            {locations.map((location) => <button key={location.label} type="button" onClick={() => choosePoint(location)}>
              {location.label}
            </button>)}
            {!locations.length && <p>No suggested places match your search.</p>}
          </div>
          <Button variant="outline" onClick={pickOnMap}>Choose on map</Button>
        </>}
        {modal === "account" && <>
          <DialogHeader>
            <DialogTitle>{user ? onboarded ? "Your account" : "Add your phone number" : "Sign in to HopAlong"}</DialogTitle>
            <DialogDescription>{user ? onboarded ? user.email : "Your number is shared only after you and another rider agree to connect." : "Use your Google account to post trips and connect with ride partners."}</DialogDescription>
          </DialogHeader>
          {dialogError && <p className="inline-error" role="alert">{dialogError}</p>}
          {user ? <form className="account-form" onSubmit={submitPhone}>
            <label htmlFor="rider-phone" className="field-label">Phone number</label>
            <Input id="rider-phone" type="tel" autoComplete="tel" maxLength={32} placeholder="+91 98765 43210" value={phone} onChange={(event) => setPhone(event.target.value)} required />
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : onboarded ? "Save number" : "Save and continue"}</Button>
            <SignOutButton onDone={() => { open(null); setOnboarded(false); setPhone(""); invalidate(); }} onError={() => setDialogError("Could not sign out. Try again.")} />
          </form> : configured ? <Button type="button" disabled={busy} onClick={() => void signIn()}>Continue with Google</Button>
            : <p className="dialog-note">Google sign-in is unavailable in this demo.</p>}
        </>}
        {modal === "request" && <>
          <DialogHeader><DialogTitle>Connect with {pendingMatch?.name}</DialogTitle>
            <DialogDescription>{result?.posted ? "We’ll send a connection request." : "We’ll post your trip and send a connection request."} Your numbers are shared when they accept.</DialogDescription></DialogHeader>
          {dialogError && <p className="inline-error" role="alert">{dialogError}</p>}
          <DialogFooter><Button variant="outline" disabled={busy} onClick={() => open(null)}>Go back</Button>
            <Button disabled={busy} onClick={() => void confirmRequest()}>{busy ? "Sending…" : "Send request"}</Button></DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
  </>);
}
