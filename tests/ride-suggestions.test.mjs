import assert from "node:assert/strict";
import test from "node:test";
import { departureMinutesApart, rideSuggestions, shouldPromptToPost } from "../src/lib/ride-suggestions.ts";

const departure = Date.parse("2027-01-06T00:30:00+05:30");
const ride = (id, time) => ({
  id,
  leavesAt: new Date(time).toISOString(),
  minutes: departureMinutesApart(time, departure),
});

test("suggests exact and earlier/later rides within the inclusive two-hour window", () => {
  const exact = ride("exact", departure);
  const later = ride("later", departure + 60 * 60_000);
  const earlier = ride("earlier", departure - 120 * 60_000);
  const boundary = ride("boundary", departure + 120 * 60_000);
  const outside = ride("outside", departure + 120 * 60_000 + 1);
  const farEarlier = ride("far-earlier", departure - 121 * 60_000);
  assert.deepEqual(rideSuggestions([exact, later, earlier, boundary, outside, farEarlier]), {
    suggested: [exact, later, earlier, boundary],
    alternatives: [],
  });
});

test("falls back to upcoming route matches in their original proximity order", () => {
  const next = ride("next", departure + 121 * 60_000);
  const later = ride("later", departure + 24 * 60 * 60_000);
  assert.deepEqual(rideSuggestions([next, later]), { suggested: [], alternatives: [next, later] });
});

test("returns neither section if there are no eligible rides", () => {
  assert.deepEqual(rideSuggestions([]), { suggested: [], alternatives: [] });
});

test("counts time across midnight and rejects either side beyond 120 minutes", () => {
  assert.equal(departureMinutesApart(Date.parse("2027-01-05T22:30:00+05:30"), departure), 120);
  assert.equal(departureMinutesApart(departure - 120 * 60_000 - 1, departure), 121);
  assert.equal(departureMinutesApart(departure + 120 * 60_000 + 1, departure), 121);
});

test("prompts to post if no rides are within two hours, including no alternatives", () => {
  assert.equal(shouldPromptToPost([{ minutes: 121 }], true, false), true);
  assert.equal(shouldPromptToPost([], true, false), true);
  assert.equal(shouldPromptToPost([{ minutes: 120 }], true, false), false);
  assert.equal(shouldPromptToPost([{ minutes: 121 }, { minutes: 30 }], true, false), false);
  assert.equal(shouldPromptToPost([], true, true), false);
  assert.equal(shouldPromptToPost([], false, false), false);
});
