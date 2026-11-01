"use client"

import Link from "next/link"

// ---------------------------------------------------------------------------
// Seller segment error boundary. Until now the seller tree had NO
// boundary of its own: a thrown read (or a failed chunk) fell through
// to src/app/global-error.tsx, which renders Next's bare default error
// page — the red, truncated full-screen error the owner photographed,
// shell and navigation gone. This boundary catches inside the seller
// layout instead: the sidebar, header, and section nav stay on screen,
// the content area shows one clean card in the portal's own tokens,
// and Try again re-runs the read (reset). Real errors are logged to
// the console for diagnosis; the card itself carries no raw error text.
// ---------------------------------------------------------------------------

export default function SellerError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  if (typeof console !== "undefined") {
    console.error("[seller] page failed to load:", error)
  }
  return (
    <div className="mx-auto max-w-7xl px-6 py-6 lg:px-8">
      <div className="rounded-xl border bg-card p-8 text-center">
        <h1 className="text-lg font-semibold text-foreground">
          This page couldn&apos;t load
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
          Something went wrong reading this page&apos;s data. Your store
          and your work are unchanged — try the read again.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Try again
          </button>
          <Link
            href="/seller/dashboard"
            className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            Go to Dashboard
          </Link>
        </div>
      </div>
    </div>
  )
}
