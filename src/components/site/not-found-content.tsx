import Link from "next/link"
import "./not-found.css"

// ---------------------------------------------------------------------------
// NotFoundContent — the 404 page, converted from the owner's uploaded
// 404.html (white canvas, ink/teal/orange, Georgia serif headline).
// Replaces the old cream/marble/gold theme (bg-cream, btn-gold)
// outright. Shared by the root not-found (unmatched URLs) and the
// (site) not-found (notFound() inside the public site), always inside
// the global site chrome.
//
// The reference's support links point at its planned /support pages;
// until those routes exist they route to the Help Center, where
// support lives today — the returns link goes to the real returns
// policy in the Help Center legal library.
// ---------------------------------------------------------------------------

export function NotFoundContent() {
  return (
    <main className="pawz-404">
      <section className="error-wrap" aria-labelledby="error-title">
        <p className="eyebrow">All About Pawz / 404</p>

        <h1 id="error-title">
          Oops — wrong <em>page.</em>
        </h1>

        <p className="intro">
          That page has moved, doesn&apos;t exist, or the link you followed is no longer
          available. Try one of these instead.
        </p>

        <nav className="actions" aria-label="404 navigation">
          <Link className="button primary" href="/">
            Home
          </Link>
          <Link className="button teal" href="/pawzsly-u">
            Pawzly U
          </Link>
          <Link className="button" href="/shop">
            Shop
          </Link>
          <Link className="button" href="/book/appointment">
            Book an Appointment
          </Link>
        </nav>

        <div className="quick-help">
          <strong>Looking for support?</strong>
          <div className="quick-links">
            <Link href="/docs">Find Help</Link>
            <Link href="/docs">Open a Ticket</Link>
            <Link href="/docs/legal/everyone/returns-and-refunds-policy">Start a Return</Link>
            <Link href="/docs">Leave Feedback</Link>
          </div>
        </div>
      </section>
    </main>
  )
}
