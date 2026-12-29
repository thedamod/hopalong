import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { currentUser, authConfigured } from "@/lib/auth";
import { incomingRideRequest } from "@/lib/db/rides";
import { tripDate, tripTime } from "@/lib/trips";
import { requestPath } from "@/lib/ride-email";
import { RequestSignIn, ConfirmRequest } from "@/components/request-decision";

export const metadata = { title: "Ride request | RYDE", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function RequestPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ decision?: string; signin?: string }>;
}) {
  const [{ id }, query, user] = await Promise.all([params, searchParams, currentUser()]);
  if (!z.uuid().safeParse(id).success || (query.decision !== "approve" && query.decision !== "decline")) notFound();
  const decision = query.decision;
  const request = user ? await incomingRideRequest(user.id, id) : null;
  if (user && !request) notFound();
  const verb = decision === "approve" ? "Approve" : "Decline";

  return <div className="shell">
    <header className="site-nav"><Link href="/" className="brand">RYDE</Link><nav className="nav-actions"><Link href="/#my-trips">My rides</Link></nav></header>
    <main className="mx-auto max-w-[480px] py-12">
      <h1 className="text-[32px] font-semibold tracking-tight">{request ? "Ride request" : "Sign in to RYDE"}</h1>
      {!request ? <div className="mt-5 space-y-4">
        <p className="text-sm text-[var(--muted-foreground)]">Use your BITS Hyderabad account to review this request.</p>
        {authConfigured ? <RequestSignIn callbackPath={requestPath(id, decision)} failed={query.signin === "failed"} /> : <p>Google sign-in is unavailable.</p>}
      </div> : <>
        <div className="my-6 space-y-2 border-y border-border py-5">
          <p className="font-medium">{request.name}</p>
          <p className="text-sm">{request.from} → {request.to}</p>
          <p className="text-sm text-[var(--muted-foreground)]">{tripDate(request.leavesAt)} · {tripTime(request.leavesAt)} IST</p>
        </div>
        {request.status !== "pending" ? <p role="status">Request already {request.status === "accepted" ? "approved" : "declined"}.</p>
          : !request.active ? <p role="status">This request is no longer available.</p>
          : decision === "approve" && !request.availableSeats ? <p role="status">This ride has no open seats.</p>
          : <ConfirmRequest id={id} decision={decision} label={verb} />}
        <Link className="mt-6 block text-sm text-[var(--muted-foreground)] hover:text-foreground" href="/#my-trips">Back to my rides</Link>
      </>}
    </main>
  </div>;
}
