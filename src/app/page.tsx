import "leaflet/dist/leaflet.css";
import "maplibre-gl/dist/maplibre-gl.css";
import { HopAlong } from "@/components/hopalong";
import { authConfigured, currentUser } from "@/lib/auth";
import { isAdmin } from "@/lib/admin-auth";
import { riderPhone } from "@/lib/db/rides";
import { DAYS_AHEAD, exampleTrips, localTripTime } from "@/lib/trips";

export default async function Page({ searchParams }: { searchParams: Promise<{ signin?: string }> }) {
  const [params, session] = await Promise.all([searchParams, currentUser()]);
  const user = session ? { id: session.id, email: session.email, phone: await riderPhone(session.id) } : null;
  const examples = authConfigured ? [] : exampleTrips();
  const now = new Date();
  return <HopAlong
    key={user?.id ?? "guest"}
    user={user}
    configured={authConfigured}
    admin={isAdmin(session)}
    examples={examples}
    suggestedDate={localTripTime(examples[0] ? new Date(examples[0].leavesAt) : new Date(Math.ceil(now.getTime() / 1800000) * 1800000 + 1800000))}
    today={localTripTime(now).slice(0, 10)}
    dateLimit={localTripTime(new Date(now.getTime() + DAYS_AHEAD * 86400000)).slice(0, 10)}
    failedSignIn={params.signin === "failed"}
  />;
}
