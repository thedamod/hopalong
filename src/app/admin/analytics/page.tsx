import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminTabs } from "@/components/admin-tabs";
import { currentAdmin } from "@/lib/admin-auth";
import { getVercelTraffic } from "@/lib/vercel-traffic";
import type { TrafficPeriod } from "@/lib/traffic-data";

export const metadata = { title: "Analytics | RYDE", robots: { index: false, follow: false } };

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", timeZone: "UTC",
});
const dateLabel = (day: string) => dateFormatter.format(new Date(day + "T00:00:00Z"));
const formatCount = (value: number) => value.toLocaleString("en-IN");

export default async function AdminAnalyticsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const [admin, query] = await Promise.all([currentAdmin(), searchParams]);
  if (!admin) notFound();
  const period: TrafficPeriod = query.range === "30" ? 30 : 7;
  const result = await getVercelTraffic(period);
  const maximum = result.status === "ready" ? Math.max(1, ...result.report.days.map(row => row.pageviews)) : 1;

  return <>
    <header className="site-header"><div className="site-nav shell">
      <Link href="/" className="brand">RYDE</Link>
      <nav className="nav-actions" aria-label="Main navigation"><Link href="/">Find a ride</Link><Link prefetch={false} href="/admin" aria-current="page">Admin</Link></nav>
    </div></header>
    <main className="shell main-content admin-content">
      <div className="admin-heading"><h1>Analytics</h1><p>Vercel Web Analytics</p></div>
      <AdminTabs active="analytics" />
      <nav className="admin-filters" aria-label="Analytics period">
        {([7, 30] as const).map(days => <Link prefetch={false} key={days} href={`/admin/analytics?range=${days}`} aria-current={period === days ? "page" : undefined}>Last {days} days</Link>)}
      </nav>
      {result.status !== "ready" ? <p className="empty-message" role="status">{result.status === "unconfigured" ? "Analytics data isn’t connected yet." : "Analytics is currently unavailable."}</p> : <>
        <dl className="traffic-totals">
          <div><dt>Visitors</dt><dd>{result.report.totals.visitors === null ? "—" : formatCount(result.report.totals.visitors)}</dd></div>
          <div><dt>Page views</dt><dd>{formatCount(result.report.totals.pageviews)}</dd></div>
        </dl>
        {result.report.totals.visitors === null && <p className="empty-message">Unique visitor total is temporarily unavailable from Vercel.</p>}
        <section className="traffic-section" aria-labelledby="daily-traffic-title">
          <div className="section-heading"><div><h2 id="daily-traffic-title">Daily page views</h2><p>UTC</p></div></div>
          {result.report.totals.pageviews === 0 ? <p className="empty-message">No traffic recorded in this period.</p>
            : !result.report.days.length ? <p className="empty-message">Daily breakdown is temporarily unavailable from Vercel.</p> : <>
            <div className="traffic-chart" style={{ gridTemplateColumns: `repeat(${result.report.days.length}, minmax(0, 1fr))` }} role="img" aria-label="Daily page views">
              {result.report.days.map(day => {
                return <div className="traffic-column" key={day.day} title={`${dateLabel(day.day)}: ${formatCount(day.pageviews)} page views`}>
                  <span style={{ height: `${day.pageviews / maximum * 100}%`, minHeight: day.pageviews ? 2 : 0 }} />
                  <span className="sr-only">{dateLabel(day.day)}: {formatCount(day.pageviews)} page views</span>
                </div>;
              })}
            </div>
            <div className="traffic-axis"><span>{dateLabel(result.report.days[0].day)}</span><span>{dateLabel(result.report.days.at(-1)!.day)}</span></div>
          </>}
        </section>
        {result.report.pages.length > 0 && <section className="traffic-section" aria-labelledby="top-pages-title">
          <div className="section-heading"><h2 id="top-pages-title">Top pages</h2></div>
          <table className="traffic-pages">
            <thead><tr><th scope="col">Page</th><th scope="col">Views</th><th scope="col">Visitors</th></tr></thead>
            <tbody>{result.report.pages.map(page => <tr key={page.path}><td>{page.path === "Others" ? "Other pages" : page.path}</td><td>{formatCount(page.pageviews)}</td><td>{formatCount(page.visitors)}</td></tr>)}</tbody>
          </table>
        </section>}
      </>}
    </main>
  </>;
}
