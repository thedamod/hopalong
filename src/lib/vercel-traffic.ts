import "server-only";
import { readTrafficReport, type TrafficPeriod, type TrafficReport } from "./traffic-data";

type TrafficResult = { status: "ready"; report: TrafficReport } | { status: "unconfigured" | "unavailable" };

export async function getVercelTraffic(period: TrafficPeriod): Promise<TrafficResult> {
  const token = process.env.VERCEL_ANALYTICS_TOKEN;
  const projectId = process.env.VERCEL_ANALYTICS_PROJECT_ID;
  if (!token || !projectId) return { status: "unconfigured" };
  try {
    return { status: "ready", report: await readTrafficReport({
      token, projectId, teamId: process.env.VERCEL_ANALYTICS_TEAM_ID,
    }, period, new Date()) };
  } catch {
    // Never return a provider error body or token to the browser.
    return { status: "unavailable" };
  }
}
