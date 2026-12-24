import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "About HopAlong" };

export default function AboutPage() {
  return (
    <>
      <header className="site-nav shell">
        <Link href="/" className="brand">HopAlong</Link>
        <nav className="nav-actions" aria-label="Main navigation"><Link href="/">Find a ride</Link></nav>
      </header>
      <main className="shell main-content">
        <div className="about-content">
          <h1>About HopAlong</h1>
          <p>HopAlong helps BITS Hyderabad students find people to share rides to and from campus.</p>
          <section aria-labelledby="creators">
            <h2 id="creators">Creators</h2>
            <dl>
              <div><div className="about-portrait" aria-hidden="true"><span>AD</span></div><dt>Abhiram Damodara</dt><dd>First year · MSc Econ</dd></div>
              <div><div className="about-portrait" aria-hidden="true"><span>TR</span></div><dt>Tejash Reddy</dt><dd>Second year · MSc Semicon</dd></div>
            </dl>
          </section>
        </div>
      </main>
    </>
  );
}
