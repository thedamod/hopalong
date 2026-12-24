import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "About RYDE" };

export default function AboutPage() {
  return (
    <>
      <header className="site-nav shell">
        <Link href="/" className="brand">RYDE</Link>
        <nav className="nav-actions" aria-label="Main navigation"><Link href="/">Find a ride</Link></nav>
      </header>
      <main className="shell main-content">
        <div className="about-content">
          <h1>About RYDE</h1>
          <p>Campus rides, together. RYDE helps BITS Hyderabad students find people to share rides to and from campus.</p>
          <section aria-labelledby="creators">
            <h2 id="creators">Creators</h2>
            <dl>
              <div><div className="about-portrait" aria-hidden="true"><span>TR</span></div><dt>Tejash Reddy</dt><dd>Second year · MSc Semicon</dd></div>
              <div><div className="about-portrait" aria-hidden="true"><span>AD</span></div><dt>Abhiram Damodara</dt><dd>First year · MSc Econ</dd></div>
            </dl>
          </section>
        </div>
      </main>
    </>
  );
}
