import assert from "node:assert/strict";
import test from "node:test";
import { formatRideNotification, verifiedCampusAddress, requestPath } from "../src/lib/ride-email.ts";
import { sanitizeAnalyticsEvent } from "../src/lib/analytics-privacy.ts";

const id = "fe3d9e1b-7df3-42b7-98fd-8fd11dce1635";
const payload = {
  id, hostEmail: "host@hyderabad.bits-pilani.ac.in", hostName: "Host <script>",
  requesterName: "Guest & friend", from: "BITS Hyderabad", to: "Airport <Terminal>",
  leavesAt: "2027-01-06T04:00:00Z",
};
const origin = "https://ryde-bphc.vercel.app";

test("buttons address the same ride and different decisions, with matching plain text links", () => {
  const message = formatRideNotification(payload, origin);
  for (const [decision, href] of [["approve", message.approve], ["decline", message.decline]]) {
    assert.equal(href, origin + requestPath(id, decision));
    assert.ok(message.html.includes(href));
    assert.ok(message.text.includes(href));
  }
  assert.match(message.html, /bgcolor="#ffffff".*color:#0b0b0b/s);
  assert.match(message.html, /bgcolor="#292929".*color:#ff6b6b/s);
  assert.match(message.html, /The RYDE team/);
  assert.match(message.text, /IST/);
});
test("escapes user-controlled text and excludes private contact information", () => {
  const { html } = formatRideNotification(payload, origin);
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("Host &lt;script&gt;"));
  assert.ok(html.includes("Guest &amp; friend"));
  assert.ok(html.includes("Airport &lt;Terminal&gt;"));
  assert.ok(!html.includes(payload.hostEmail));
});
test("only verified-campus-shaped addresses are eligible", () => {
  for (const email of ["host@gmail.com", "host@hyderabad.bits-pilani.ac.in.evil.test", "host@example.com,host@hyderabad.bits-pilani.ac.in", "host\n@hyderabad.bits-pilani.ac.in"]) assert.equal(verifiedCampusAddress(email), false);
  assert.equal(verifiedCampusAddress(payload.hostEmail), true);
});
test("invalid email link origin is rejected and private request routes are excluded from analytics", () => {
  assert.throws(() => formatRideNotification(payload, "javascript:alert(1)"));
  assert.equal(sanitizeAnalyticsEvent({ url: origin + requestPath(id, "approve") }), null);
});
