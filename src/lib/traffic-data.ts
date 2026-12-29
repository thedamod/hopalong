export type TrafficPeriod = 7 | 30;
export type TrafficCounts = { pageviews: number; visitors: number };
type Day = { day: string; pageviews: number };
type Page = TrafficCounts & { path: string };
export type TrafficReport = { totals: { pageviews: number; visitors: number | null }; days: Day[]; pages: Page[] };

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
  async function query(endpoint: "count" | "aggregate", by?: "day" | "requestPath" | "environment" | "day,requestPath") {
    const url = new URL(endpoint, BASE);
    url.searchParams.set("projectId", config.projectId);
    if (config.teamId) url.searchParams.set("teamId", config.teamId);
    url.searchParams.set("since", range.since);
    url.searchParams.set("until", range.until);
    // Both documented endpoints default to production; count is production-only.
    if (by) url.searchParams.set("by", by);
    if (by === "requestPath" || by === "day,requestPath") url.searchParams.set("limit", "5");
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
  // The page grouping includes "Others" when limited, so summing its pageviews
  // preserves the total. Never sum per-path or daily unique visitors.
  const pages = rows(pageResult).map((row) => {
    if (typeof row.requestPath !== "string") throw new Error("Invalid analytics path");
    return { path: row.requestPath, ...counts(row) };
  }).sort((a, b) => b.pageviews - a.pageviews);
  const sumViews = (items: { pageviews: number }[]) => items.reduce((sum, row) => sum + row.pageviews, 0);
  const pathViews = sumViews(pages);
  const maxPathVisitors = Math.max(0, ...pages.map(row => row.visitors));

  function daily(value: unknown): Day[] {
    const byDay = new Map<string, number>();
    for (const row of rows(value)) {
      if (typeof row.timestamp !== "string" || !Number.isFinite(Date.parse(row.timestamp))) throw new Error("Invalid analytics date");
      const day = new Date(row.timestamp).toISOString().slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + counts(row).pageviews);
    }
    return range.dates.map(day => ({ day, pageviews: byDay.get(day) ?? 0 }));
  }

  let days = daily(dailyResult);
  let total = counts(object(totalResult).data);
  // Some provider responses can disagree across aggregations. Query a single
  // production environment bucket as a second deduplicated visitor total.
  if (total.pageviews < Math.max(pathViews, sumViews(days)) || total.visitors < maxPathVisitors) {
    try {
      const production = rows(await query("aggregate", "environment"))
        .filter(row => typeof row.environment === "string" && row.environment.toLowerCase() === "production");
      if (production.length === 1) {
        const alternative = counts(production[0]);
        if (alternative.pageviews >= total.pageviews && alternative.visitors >= total.visitors) total = alternative;
      }
    } catch { /* Preserve the valid path grouping when the fallback is unavailable. */ }
  }
  if (sumViews(days) === 0 && Math.max(total.pageviews, pathViews) > 0) {
    try {
      const fallback = daily(await query("aggregate", "day,requestPath"));
      if (sumViews(fallback) > 0) days = fallback;
    } catch { /* Do not display an empty graph as zero traffic. */ }
    if (sumViews(days) === 0) days = [];
  }
  const pageviews = Math.max(total.pageviews, pathViews, sumViews(days));
  const visitors = total.visitors >= maxPathVisitors && total.visitors <= total.pageviews
    && (pageviews === 0 || total.pageviews > 0 && total.visitors > 0 && total.pageviews >= Math.max(pathViews, sumViews(days)))
    ? total.visitors : null;
  return { totals: { pageviews, visitors }, days, pages };
}
