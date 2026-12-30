import Link from "next/link";
import { notFound } from "next/navigation";
import { BlockedAccountAction } from "@/components/blocked-account-action";
import { blockedEmails, isBlockedEmail } from "@/lib/blocked-access";
import { PendingNotificationAction } from "@/components/pending-notification-action";
import { AdminRideAction } from "@/components/admin-ride-action";
import { AdminTabs } from "@/components/admin-tabs";
import { Button } from "@/components/ui/button";
import { currentAdmin } from "@/lib/admin-auth";
import { listAdminRides, type AdminRideFilter } from "@/lib/db/admin-rides";
import { CAMPUS, CAMPUS_TIME_ZONE } from "@/lib/trips";

export const metadata = { title: "Admin | RYDE", robots: { index: false, follow: false } };

const filters: Array<{ value: AdminRideFilter; label: string }> = [
  { value: "all", label: "All rides" }, { value: "upcoming", label: "Upcoming" },
  { value: "past", label: "Past" }, { value: "cancelled", label: "Cancelled" },
];
const dateTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: CAMPUS_TIME_ZONE, dateStyle: "medium", timeStyle: "short",
});

function pageURL(filter: AdminRideFilter, page = 1) {
  return `/admin?filter=${filter}&page=${page}`;
}

export default async function AdminPage({ searchParams }: {
  searchParams: Promise<{ filter?: string; page?: string }>;
}) {
  const [admin, query] = await Promise.all([currentAdmin(), searchParams]);
  if (!admin) notFound();
  const filter = filters.find((entry) => entry.value === query.filter)?.value ?? "all";
  const requestedPage = Number(query.page);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100000 ? requestedPage : 1;
  const { rides, hasMore } = await listAdminRides(page, filter);

  return <>
    <header className="site-header">
      <div className="site-nav shell">
        <Link href="/" className="brand">RYDE</Link>
        <nav className="nav-actions" aria-label="Main navigation"><Link href="/">Find a ride</Link><Link prefetch={false} href="/admin" aria-current="page">Admin</Link></nav>
      </div>
    </header>
    <main className="shell main-content admin-content">
      <div className="admin-heading"><h1>Ride admin</h1><p>Departures in IST</p></div>
      <AdminTabs active="rides" />
      <PendingNotificationAction />
      {blockedEmails(process.env.RYDE_BLOCKED_EMAILS).length > 0 && <details className="admin-members my-4">
        <summary>Blocked accounts</summary>
        <ul>{blockedEmails(process.env.RYDE_BLOCKED_EMAILS).map(email => <li key={email}>
          <span>{email}</span><BlockedAccountAction email={email} />
        </li>)}</ul>
      </details>}
      <nav className="admin-filters" aria-label="Filter rides">
        {filters.map((entry) => <Link prefetch={false} key={entry.value} href={pageURL(entry.value)}
          aria-current={filter === entry.value ? "page" : undefined}>{entry.label}</Link>)}
      </nav>
      {!rides.length && <p className="empty-message">No rides to show.</p>}
      <div className="admin-rides">
        {rides.map((ride) => {
          const active = ride.active;
          const approved = ride.members.filter((member) => member.status === "accepted").length;
          const route = ride.direction === "from-campus"
            ? [CAMPUS.label, ...ride.stops.map((stop) => stop.label), ride.label]
            : [ride.label, ...ride.stops.map((stop) => stop.label), CAMPUS.label];
          return <article className="admin-ride" key={ride.id}>
            <div className="admin-ride-main">
              <div>
                <h2>{route.join(" → ")}</h2>
                <p>{ride.organizerName} · <span>{ride.organizerEmail}</span>{isBlockedEmail(ride.organizerEmail, process.env.RYDE_BLOCKED_EMAILS) && <span className="text-destructive"> · Blocked</span>}</p>
              </div>
              <div>
                <time dateTime={ride.leavesAt.toISOString()}>{dateTime.format(ride.leavesAt)}</time>
                <p>{ride.cancelledAt ? "Cancelled" : active ? "Upcoming" : "Departed"} · {approved}/{ride.seatCapacity} seats reserved</p>
              </div>
              {active && <AdminRideAction kind="cancel" rideId={ride.id} label={ride.organizerName} />}
            </div>
            {ride.members.length > 0 ? <details className="admin-members">
              <summary>{approved} confirmed · {ride.members.length - approved} pending</summary>
              <ul>
                {ride.members.map((member) => <li key={member.id}>
                  <div><strong>{member.name}</strong><p>{member.email}</p></div>
                  <span>{member.status === "accepted" ? "Confirmed" : "Pending"}</span>
                  {active && <AdminRideAction kind="remove" rideId={ride.id} connectionId={member.id} label={member.name} />}
                </li>)}
              </ul>
            </details> : <p className="admin-no-members">No riders yet</p>}
          </article>;
        })}
      </div>
      {(page > 1 || hasMore) && <nav className="admin-pagination" aria-label="Ride pages">
        <span>Page {page}</span>
        {page > 1 && <Button asChild size="sm" variant="outline"><Link prefetch={false} href={pageURL(filter, page - 1)}>Previous</Link></Button>}
        {hasMore && <Button asChild size="sm" variant="outline"><Link prefetch={false} href={pageURL(filter, page + 1)}>Next</Link></Button>}
      </nav>}
    </main>
  </>;
}
