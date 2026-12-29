import "server-only";
import { readTrafficReport, type TrafficPeriod, type TrafficReport } from "./traffic-data";

// Share a short-lived aggregate only within this deployment instance. Admin
// authorization still runs on every page request, before this function is called.
const reports = new Map<TrafficPeriod, { until: number; report: Promise<TrafficReport> }>();

type TrafficResult = { status: "ready"; report: TrafficReport } | { status: "unconfigured" | "unavailable" };

export async function getVercelTraffic(period: TrafficPeriod): Promise<TrafficResult> {
  const token = process.env.VERCEL_ANALYTICS_TOKEN;
  const projectId = process.env.VERCEL_ANALYTICS_PROJECT_ID;
  if (!token || !projectId) return { status: "unconfigured" };
  const now = Date.now();
  let cached = reports.get(period);
  if (!cached || cached.until <= now) {
    cached = {
      until: Math.min(now + 60_000, (Math.floor(now / 86_400_000) + 1) * 86_400_000),
      report: readTrafficReport({ token, projectId, teamId: process.env.VERCEL_ANALYTICS_TEAM_ID }, period, new Date(now)),
    };
    reports.set(period, cached);
  }
  try {
    return { status: "ready", report: await cached.report };
  } catch {
    if (reports.get(period) === cached) reports.delete(period);
    // Never return a provider error body or token to the browser.
    return { status: "unavailable" };
  }
}
