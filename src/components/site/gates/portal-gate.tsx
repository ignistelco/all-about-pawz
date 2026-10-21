import Link from "next/link";

// Portal gate — the shared landing design of the bifurcated documentation
// portals (Step 15). Exact structure of the owner's skeletons
// (legal.html / how-to.html / Partner_u__formerly_seller-u.html): hero,
// "Find your next step" card grid, ink guide band, numbered library list,
// closing CTA. Styles: src/app/gates.css (.pawz-gate). The skeletons'
// own header/footer are not rendered — the repo chrome wraps the gate.

export interface GateCard {
  num: string;
  title: string;
  desc: string;
  href: string;
}

export interface GateRow {
  title: string;
  desc: string;
  href?: string; // no href = honest unpublished state, rendered static
}

export interface PortalGateProps {
  eyebrow: string;
  headline: React.ReactNode;
  copy: string;
  noteTitle: string;
  note: string;
  cardsHead?: string;
  cards: GateCard[];
  guide: { title: string; body: string; ctaLabel: string; ctaHref: string };
  libraryTitle: string;
  rows: GateRow[];
  closing: { title: string; body: string; ctaLabel: string; ctaHref: string };
  topNav?: { label: string; href: string; active?: boolean }[];
  /** The skeleton's own header links, riding as the on-page subnav under
   *  the site chrome (the owner's conversion pattern: global logo/footer
   *  win; the page's header drops to an on-page navigation). */
  subNav?: { label: string; href: string }[];
  subNavRight?: { label: string; href: string };
}

export function PortalGate(p: PortalGateProps) {
  return (
    <div className="pawz-gate">
      {p.subNav && (
        <div className="subnav">
          <div className="container subnav-in">
            <nav aria-label="On this page">
              {p.subNav.map((l) => (
                <Link key={l.label} href={l.href}>
                  {l.label}
                </Link>
              ))}
            </nav>
            {p.subNavRight && (
              <Link className="subnav-right" href={p.subNavRight.href}>
                {p.subNavRight.label}
              </Link>
            )}
          </div>
        </div>
      )}

      <section className="hero">
        <div className="container hero-grid">
          <div>
            <p className="eyebrow">{p.eyebrow}</p>
            <h1>{p.headline}</h1>
            <p className="hero-copy">{p.copy}</p>
          </div>
          <div className="hero-note">
            <strong>{p.noteTitle}</strong>
            {p.note}
          </div>
        </div>
      </section>

      {p.topNav && (
        <nav className="topnav" aria-label="Partner U portals">
          <div className="container">
            {p.topNav.map((n) => (
              <Link key={n.href} href={n.href} className={n.active ? "active" : undefined}>
                {n.label}
              </Link>
            ))}
          </div>
        </nav>
      )}

      <section className="section">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">Start here</p>
              <h2>
                Find your
                <br />
                next step.
              </h2>
            </div>
            <p>
              Clear documentation, organized around the platform instead of
              forcing everyone into the same audience bucket.
            </p>
          </div>
          <div className="grid">
            {p.cards.map((c) => (
              <Link key={c.num} className="card" href={c.href}>
                <span className="num">{c.num}</span>
                <div>
                  <h3>{c.title}</h3>
                  <p>{c.desc}</p>
                </div>
                <span className="card-link">Explore</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="feature">
        <div className="container feature-grid">
          <div>
            <p className="eyebrow">Platform guide</p>
            <h2>{p.guide.title}</h2>
          </div>
          <div>
            <p>{p.guide.body}</p>
            <Link className="btn primary" href={p.guide.ctaHref}>
              {p.guide.ctaLabel}
            </Link>
          </div>
        </div>
      </section>

      <section className="section" id="library">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">Documentation</p>
              <h2>{p.libraryTitle}</h2>
            </div>
          </div>
          <div className="list">
            {p.rows.map((r, i) => {
              const num = String(i + 1).padStart(2, "0");
              const inner = (
                <>
                  <span>{num}</span>
                  <div>
                    <h3>{r.title}</h3>
                    <p>{r.desc}</p>
                  </div>
                  <span className="arrow">{r.href ? "↗" : ""}</span>
                </>
              );
              return r.href ? (
                <Link key={r.title} className="row" href={r.href}>
                  {inner}
                </Link>
              ) : (
                <div key={r.title} className="row row-static">
                  {inner}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="cta">
        <div className="container">
          <p className="eyebrow">All About Pawz</p>
          <h2>{p.closing.title}</h2>
          <p>{p.closing.body}</p>
          <Link className="orange-btn" href={p.closing.ctaHref}>
            {p.closing.ctaLabel}
          </Link>
        </div>
      </section>
    </div>
  );
}
