export type TrafficPeriod = 7 | 30;
export type TrafficCounts = { pageviews: number; visitors: number };
type Day = TrafficCounts & { day: string };
type Page = TrafficCounts & { path: string };
export type TrafficReport = { totals: TrafficCounts; days: Day[]; pages: Page[] };

const DAY_MS = 86_400_000;
const BASE = "https://api.vercel.com/v1/query/web-analytics/visits/";

export function trafficRange(period: TrafficPeriod, now: Date) {
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const start = today.getTime() - (period - 1) * DAY_MS;
  const dates = Array.from({ length: period }, (_, i) => new Date(start + i * DAY_MS).toISOString().slice(0, 10));
  return { since: new Date(start).toISOString(), until: now.toISOString(), dates };
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Invalid analytics response");
  return value as Record<string, unknown>;
}

function counts(value: unknown): TrafficCounts {
  const row = object(value);
  const { pageviews, visitors } = row;
  if (typeof pageviews !== "number" || !Number.isSafeInteger(pageviews) || pageviews < 0 ||
      typeof visitors !== "number" || !Number.isSafeInteger(visitors) || visitors < 0) {
    throw new Error("Invalid analytics counts");
  }
  return { pageviews, visitors };
}

function rows(value: unknown) {
  const data = object(value).data;
  if (!Array.isArray(data)) throw new Error("Invalid analytics rows");
  return data.map(object);
}

type AnalyticsConfig = { projectId: string; teamId?: string; token: string };

// The URL and grouping fields are fixed; no user-controlled API destinations or filters.
export async function readTrafficReport(config: AnalyticsConfig, period: TrafficPeriod, now: Date, request = fetch): Promise<TrafficReport> {
  const range = trafficRange(period, now);
  async function query(endpoint: "count" | "aggregate", by?: "day" | "requestPath") {
    const url = new URL(endpoint, BASE);
    url.searchParams.set("projectId", config.projectId);
    if (config.teamId) url.searchParams.set("teamId", config.teamId);
    url.searchParams.set("since", range.since);
    url.searchParams.set("until", range.until);
    url.searchParams.set("filter", "environment eq 'production'");
    if (by) url.searchParams.set("by", by);
    if (by === "requestPath") url.searchParams.set("limit", "5");
    const response = await request(url, {
      headers: { Authorization: `Bearer ${config.token}`, Accept: "application/json" },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Analytics request failed (${response.status})`);
    return response.json() as Promise<unknown>;
  }
  const [totalResult, dailyResult, pageResult] = await Promise.all([
    query("count"), query("aggregate", "day"), query("aggregate", "requestPath"),
  ]);
  // Use the count endpoint for unique visitors across the range; daily unique counts
  // cannot be added without counting repeat visitors more than once.
  const totals = counts(object(totalResult).data);
  const byDay = new Map(rows(dailyResult).map((row) => {
    if (typeof row.timestamp !== "string" || !Number.isFinite(Date.parse(row.timestamp))) throw new Error("Invalid analytics date");
    return [new Date(row.timestamp).toISOString().slice(0, 10), counts(row)] as const;
  }));
  const days = range.dates.map((day) => ({ day, ...(byDay.get(day) ?? { pageviews: 0, visitors: 0 }) }));
  const pages = rows(pageResult).map((row) => {
    if (typeof row.requestPath !== "string") throw new Error("Invalid analytics path");
    return { path: row.requestPath, ...counts(row) };
  }).sort((a, b) => b.pageviews - a.pageviews);
  return { totals, days, pages };
}
