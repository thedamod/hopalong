import assert from "node:assert/strict";
import test from "node:test";
import { readTrafficReport, trafficRange } from "../src/lib/traffic-data.ts";
import { sanitizeAnalyticsEvent } from "../src/lib/analytics-privacy.ts";

const now = new Date("2026-12-29T17:00:00Z");
const config = { projectId: "prj_fixture", teamId: "team_fixture", token: "fixture-only" };
test("uses exact UTC days for the selected period", () => {
  assert.deepEqual(trafficRange(7, now).dates, ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29"]);
  assert.equal(trafficRange(30, now).dates.length, 30);
});

test("requests only the configured project and production scope, preserves unique visitor total", async () => {
  const requests = [];
  const report = await readTrafficReport(config, 7, now, async (url, options) => {
    requests.push({ url, options });
    if (url.pathname.endsWith("/count")) return Response.json({ data: { pageviews: 5, visitors: 2 } });
    if (url.searchParams.get("by") === "day") return Response.json({ data: [
      { timestamp: "2026-12-28T00:00:00Z", pageviews: 2, visitors: 2 },
      { timestamp: "2026-12-29T00:00:00Z", pageviews: 3, visitors: 2 },
    ] });
    return Response.json({ data: [{ requestPath: "/", pageviews: 5, visitors: 2 }] });
  });
  assert.equal(requests.length, 3);
  for (const {url, options} of requests) {
    assert.equal(url.origin, "https://api.vercel.com");
    assert.equal(url.searchParams.get("projectId"), "prj_fixture");
    assert.equal(url.searchParams.get("filter"), "environment eq 'production'");
    assert.equal(options.headers.Authorization, "Bearer fixture-only");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.ok(!url.href.includes("fixture-only"));
  }
  assert.deepEqual(report.totals, { pageviews: 5, visitors: 2 });
  assert.equal(report.days.length, 7);
  assert.equal(report.days[0].pageviews, 0);
  assert.equal(report.days.at(-1).pageviews, 3);
  assert.equal(report.pages[0].path, "/");
});

test("provider and malformed response errors are not turned into fake zero counts", async () => {
  await assert.rejects(readTrafficReport(config, 7, now, async () => new Response("", { status: 403 })));
  await assert.rejects(readTrafficReport(config, 7, now, async () => Response.json({ data: {} })));
});

test("redacts queries and private admin visits", () => {
  assert.deepEqual(sanitizeAnalyticsEvent({type: "pageview", url: "https://ryde.example/messages?chat=private#fragment"}), {type:"pageview", url:"https://ryde.example/messages"});
  assert.equal(sanitizeAnalyticsEvent({type:"pageview",url:"https://ryde.example/admin/analytics?range=7"}), null);
  assert.equal(sanitizeAnalyticsEvent({type:"pageview",url:"bogus"}), null);
});
