"use client"

import { useState } from "react"
import Link from "next/link"

// Footer / homepage newsletter capture → /api/newsletter/subscribe.
// The form reports the server's REAL outcome: success renders only on
// an ok response (the route's insert threw 42P10 for its whole life
// while this form silently reset — subscriptions "worked" here and
// landed nowhere). Success is the pattern's post-subscribe state: it
// confirms the receipt and offers the feedback door.
export function NewsletterForm() {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle")
  const [error, setError] = useState("")

  if (state === "done") {
    return (
      <div className="mt-5">
        <p className="text-[12.5px] font-semibold text-ink">
          You&apos;re on the list — check your inbox for the confirmation.
        </p>
        <p className="mt-2 text-[11.5px] leading-[1.6] text-ink-soft">
          Something we should do better?{" "}
          <Link href="/feedback" className="font-semibold text-gold-deep underline underline-offset-2">
            Tell us in feedback
          </Link>
          .
        </p>
      </div>
    )
  }

  return (
    <form
      className="mt-5"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        const email = (form.elements.namedItem("email") as HTMLInputElement).value
        if (!email || state === "busy") return
        setState("busy")
        setError("")
        try {
          const r = await fetch("/api/newsletter/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, source: "footer" }),
          })
          const data = await r.json().catch(() => ({}))
          if (!r.ok) {
            setError(data?.error || "Could not subscribe right now. Please try again later.")
            setState("error")
            return
          }
          setState("done")
          form.reset()
        } catch {
          setError("Could not subscribe right now. Please try again later.")
          setState("error")
        }
      }}
    >
      <div className="flex">
        <input
          name="email"
          type="email"
          required
          placeholder="Enter your email"
          aria-label="Email address"
          className="w-full border border-gold/40 bg-cream px-3 py-2.5 text-[11.5px] text-ink placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-gold-deep"
        />
        <button type="submit" disabled={state === "busy"} className="btn-gold px-5 py-2.5 disabled:opacity-60">
          {state === "busy" ? "JOINING…" : "SUBSCRIBE"}
        </button>
      </div>
      {state === "error" && <p className="mt-2 text-[11.5px] font-medium text-red-700">{error}</p>}
    </form>
  )
}
