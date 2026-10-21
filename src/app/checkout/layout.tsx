import type { Metadata } from "next"
import Link from "next/link"
import type { CSSProperties, ReactNode } from "react"

// ---------------------------------------------------------------------------
// /checkout layout — the SLIM checkout shell (Jaizon 2026-10-21: the
// custom on-site checkout replaces the hosted Stripe page — wrong logo,
// not our site). No DesignChrome, no nav: the animal logo + "Secure
// checkout" up top, the page, and a minimal footer carrying the three
// support destinations.
// ---------------------------------------------------------------------------

export const metadata: Metadata = {
  title: "Secure Checkout — All About Pawz",
  description: "Review your order and pay securely on All About Pawz.",
  robots: { index: false, follow: true },
}

const wrap: CSSProperties = {
  maxWidth: 1200,
  margin: "0 auto",
  padding: "0 28px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 16,
}

export default function CheckoutLayout({ children }: { children: ReactNode }) {
  return (
    <div style={{ background: "#ffffff", minHeight: "100vh", color: "#111111" }}>
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 50,
          background: "rgba(255,255,255,.96)",
          backdropFilter: "blur(14px)",
          borderBottom: "1px solid #e1e5e2",
        }}
      >
        <div style={{ ...wrap, height: 76 }}>
          <Link href="/" aria-label="All About Pawz home" style={{ display: "flex", alignItems: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/AaPAWZFOOGTERLOGOTRANAPARENT.png" alt="All About Pawz" style={{ height: 48, width: "auto" }} />
          </Link>
          <span
            style={{
              font: "700 10px 'Courier New',monospace",
              letterSpacing: ".13em",
              textTransform: "uppercase",
              color: "#087f80",
            }}
          >
            🔒 Secure checkout
          </span>
        </div>
      </header>

      <main>{children}</main>

      <footer style={{ borderTop: "1px solid #e1e5e2", background: "#ffffff" }}>
        <div
          style={{
            ...wrap,
            padding: "26px 28px",
            color: "#68716d",
            font: "11px 'Courier New',monospace",
            flexWrap: "wrap",
          }}
        >
          <span>© 2026 All About Pawz</span>
          <span style={{ display: "flex", gap: 18, fontFamily: "Arial,Helvetica,sans-serif", fontSize: 12.5 }}>
            <Link href="/open-a-ticket" style={{ color: "#68716d" }}>
              Open a Ticket
            </Link>
            <Link href="/start-a-return" style={{ color: "#68716d" }}>
              Start a Return
            </Link>
            <Link href="/leave-feedback" style={{ color: "#68716d" }}>
              Leave Feedback
            </Link>
          </span>
        </div>
      </footer>
    </div>
  )
}
