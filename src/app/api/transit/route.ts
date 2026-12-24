import { campusTransit } from "@/lib/transit/campus-service";
import { scheduledTransit } from "@/lib/transit/schedules";
import { draftSchema, endpoints } from "@/lib/trips";

const transitQuery = draftSchema.omit({ id: true });

export async function POST(request: Request) {
  const parsed = transitQuery.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid trip" }, { status: 400 });
  const { point, direction, leavesAt } = parsed.data;
  const [from, to] = endpoints(direction, point);
  try {
    const scheduled = scheduledTransit(from, to, leavesAt);
    return Response.json({ options: scheduled.length ? scheduled : campusTransit(point, direction, leavesAt) });
  } catch {
    return Response.json({ error: "Transit schedules are unavailable" }, { status: 503 });
  }
}
