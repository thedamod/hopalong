import Link from "next/link";

export function AdminTabs({ active }: { active: "rides" | "analytics" }) {
  return <nav className="admin-tabs" aria-label="Admin sections">
    <Link prefetch={false} href="/admin" aria-current={active === "rides" ? "page" : undefined}>Rides</Link>
    <Link prefetch={false} href="/admin/analytics" aria-current={active === "analytics" ? "page" : undefined}>Analytics</Link>
  </nav>;
}
