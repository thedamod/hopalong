import assert from "node:assert/strict";
import test from "node:test";
import { lookupCache } from "../src/lib/lookup-cache.ts";
import { mergeMessages, messageWindow, missingMessages, RECENT_MESSAGES, updateThread } from "../src/lib/messages.ts";
import { feedReader, pollVisible } from "../src/lib/polling.ts";
import { decodePolyline6 } from "../src/lib/polyline.ts";
import { feedTag, privateTag, unchanged } from "../src/lib/private-response.ts";
import { matchSummary } from "../src/lib/trips.ts";

test("lookup caches are bounded, expire and retain successful empty searches", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const cache = lookupCache(2, 100);
  cache.set("a", []);
  cache.set("b", [1]);
  assert.deepEqual(cache.get("a"), []);
  cache.set("c", [2]);
  assert.equal(cache.get("a"), undefined);
  assert.deepEqual(cache.get("b"), [1]);
  t.mock.timers.tick(100);
  assert.equal(cache.get("c"), undefined);
});

test("polyline6 keeps negative deltas, repeated points and six-place precision", () => {
  assert.deepEqual(decodePolyline6("AC@B??"), [[0.000002, 0.000001], [0, 0], [0, 0]]);
  assert.deepEqual(decodePolyline6("_p~iF~ps|U_ulLnnqC_mqNvxq`@"), [[-12.02, 3.85], [-12.095, 4.07], [-12.6453, 4.3252]]);
  for (const invalid of ["", "??", "???", "???_", "!!!!", "~~~~~~??"]) {
    assert.throws(() => decodePolyline6(invalid));
  }
});

test("match summaries preserve stop selection and display values without coordinates", () => {
  const point = { label: "Station", lat: 17, lng: 78 };
  const stop = { label: "Bus terminal", lat: 17.1, lng: 78.1 };
  const match = matchSummary({
    id: "ride", name: "Host", point, stops: [stop], nearby: [{ index: 1, point: stop, km: 0.01 }],
    minutes: 121, direction: "from-campus", leavesAt: "2026-12-30T02:30:00Z", upcoming: true, availableSeats: 3,
  });
  assert.equal(match.stops[match.nearby[0].index - 1].label, stop.label);
  assert.equal(match.availableSeats, 3);
  assert.equal(match.minutes, 121);
  assert.doesNotMatch(JSON.stringify(match), /"lat"|"lng"/);
});

test("chat updates include late commits and fall back to history after a gap", () => {
  const window = [11, 9, 8, 3];
  assert.deepEqual(missingMessages(window, "3,9"), [11, 8]);
  assert.deepEqual(missingMessages(window, "3,8,9,11"), []);
  assert.equal(missingMessages(window, "1,2"), null);
  assert.equal(missingMessages(window, null), null);
  const page = Array.from({ length: RECENT_MESSAGES + 1 }, (_, i) => 100 - i);
  assert.deepEqual(missingMessages(page, page.slice(1).join(",")), [100]);
});

test("a short message window excludes paginated history but retains late inserts", () => {
  const messages = [20, 24, 25].map((sequence) => ({ sequence }));
  const page = [26, 25, 24, 21, 20, 19, 10];
  const bounded = messageWindow({ messages, hasOlder: true });
  assert.equal(bounded, "+20,24,25");
  assert.deepEqual(missingMessages(page, bounded), [26, 21]);
  assert.deepEqual(missingMessages(page, messageWindow({ messages, hasOlder: false })), [26, 21, 19, 10]);
  assert.deepEqual(missingMessages([25, 24, 20, 19], bounded), []);
  assert.equal(missingMessages(page, "24,x"), null);
  assert.equal(missingMessages(page, ""), null);
});

test("chat bursts leave a usable history cursor and preserve concurrent sends", () => {
  const burst = Array.from({ length: RECENT_MESSAGES + 1 }, (_, index) => 70 - index);
  assert.equal(missingMessages(burst, "+3,4,70"), null);
  const message = (sequence) => ({ sequence, body: "🚕 హైదరాబాదు " + sequence, own: true, createdAt: sequence * 1000 });
  const previous = { messages: [3, 4, 70, 71].map(message), hasOlder: false };
  const latest = { messages: [69, 70].map(message), hasOlder: true };
  const replaced = updateThread(previous, latest);
  assert.deepEqual(replaced, { messages: [69, 70, 71].map(message), hasOlder: true });
  const update = { messages: [71, 72].map(message), hasOlder: false };
  assert.deepEqual(updateThread(replaced, update), { messages: [69, 70, 71, 72].map(message), hasOlder: true });
  assert.deepEqual(mergeMessages([4, 2].map(message), [1, 3, 4].map(message)), [1, 2, 3, 4].map(message));
});

test("inbox patches require the same user, open chat and unchanged other conversations", () => {
  const chats = [{ id: "a" }, { id: "b" }];
  const first = feedTag("u", "b", chats, 1, [5]);
  const next = feedTag("u", "b", [{ id: "b", lastMessage: "Hi" }, chats[0]], 0, [6, 5]);
  assert.notEqual(first.tag, next.tag);
  assert.ok(first.tag.startsWith(next.inboxPrefix));
  for (const different of [
    feedTag("v", "b", chats, 1, [5]),
    feedTag("u", "a", chats, 0, [5]),
    feedTag("u", "b", [{ id: "a", active: false }, chats[1]], 1, [5]),
    feedTag("u", "b", [chats[1]], 0, [5]),
  ]) assert.ok(!different.tag.startsWith(first.inboxPrefix));
});

test("an unchanged private feed skips its body, never another user's or a changed version", async (t) => {
  const url = "https://example.test/api/workspace";
  const tag = privateTag("rider", "one");
  const req = new Request(url, { headers: { "If-None-Match": tag } });
  assert.equal(unchanged(req, privateTag("rider", "two")), undefined);
  assert.equal(unchanged(req, privateTag("other", "one")), undefined);
  const hit = unchanged(req, tag);
  assert.equal(hit.status, 304);
  assert.equal(hit.body, null);
  assert.equal(hit.headers.get("Cache-Control"), "private, no-store");

  const read = feedReader(url);
  let count = 0;
  t.mock.method(globalThis, "fetch", async (path, options) => {
    assert.equal(options.cache, "no-store");
    count++;
    if (count === 1) return Response.json({ trips: [] }, { headers: { ETag: tag } });
    assert.equal(options.headers["If-None-Match"], tag);
    if (count === 3) return new Response(null, { status: 401 });
    return unchanged(new Request(path, options), tag);
  });
  assert.deepEqual(await read(), { trips: [] });
  assert.equal(await read(), null);
  await assert.rejects(read());
});

test("visible polling backs off on idle, wakes on input, and stops when hidden or disposed", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const win = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const doc = Object.assign(new EventTarget(), { hidden: false });
  for (const [key, value] of Object.entries({ window: win, document: doc, navigator: { onLine: true } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  let count = 0;
  const dispose = pollVisible(async () => { count++; }, 15_000, 60_000);
  for (let i = 0; i < 5; i++) {
    t.mock.timers.tick(15_000);
    await Promise.resolve();
  }
  assert.equal(count, 4);
  win.dispatchEvent(new Event("keydown"));
  t.mock.timers.tick(0);
  await Promise.resolve();
  assert.equal(count, 5);
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(120_000);
  assert.equal(count, 5);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(0);
  assert.equal(count, 6);
  dispose();
  await Promise.resolve();
  t.mock.timers.tick(120_000);
  assert.equal(count, 6);
});
