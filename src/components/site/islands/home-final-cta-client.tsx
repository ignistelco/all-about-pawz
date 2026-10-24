"use client"

import { useState } from "react"
import Link from "next/link"
import { Send } from "lucide-react"

// ---------------------------------------------------------------------------
// NewCustomerSignup — the "10% off for new customers" email capture on the
// homepage's final offer banner. Reuses the newsletter endpoint: joining the
// list IS the 10%-off-for-new-customers mechanic.
//
// Honesty rules (the alerts-pattern fix): success renders ONLY on an ok
// response — this form previously declared "You're in" for ANY resolved
// fetch, including the 500s the subscribe route returned its whole
// life. And the success copy no longer promises a 10% code in the
// inbox: no welcome-code mechanic exists behind the banner yet, so the
// copy promises only what the confirmation email actually delivers.
// ---------------------------------------------------------------------------

export function NewCustomerSignup() {
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  return (
    <form
      className="mt-5 flex w-full max-w-[440px] flex-col gap-2.5 sm:flex-row"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        const email = (form.elements.namedItem("email") as HTMLInputElement).value
        if (!email || busy) return
        setBusy(true)
        setError("")
        try {
          const r = await fetch("/api/newsletter/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, source: "homepage-10pct" }),
          })
          const data = await r.json().catch(() => ({}))
          if (!r.ok) {
            setError(data?.error || "Could not subscribe right now. Please try again later.")
            return
          }
          setDone(true)
          form.reset()
        } catch {
          setError("Could not subscribe right now. Please try again later.")
        } finally {
          setBusy(false)
        }
      }}
    >
      {done ? (
        <div>
          <p className="flex items-center gap-2 text-[13px] font-semibold text-[#F05A24]">
            Almost there — check your inbox and confirm your subscription.
          </p>
          <p className="mt-2 text-[12px] text-white/80">
            Got a thought for us?{" "}
            <Link href="/feedback" className="font-semibold text-[#F05A24] underline underline-offset-2">
              Share feedback
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          <input
            name="email"
            type="email"
            required
            placeholder="Enter your email"
            aria-label="Email address for 10% off"
            className="min-h-[44px] w-full border border-white/25 bg-white px-4 py-2.5 text-[13px] text-ink placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-[#F05A24]"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 bg-[#F05A24] px-6 py-2.5 text-[12px] font-extrabold uppercase tracking-[0.12em] text-[#1a1a1a] transition-colors hover:bg-white disabled:opacity-60"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            {busy ? "Sending…" : "Get My 10% Off"}
          </button>
          {error && <p className="w-full text-[12px] font-medium text-red-200">{error}</p>}
        </>
      )}
    </form>
  )
}
