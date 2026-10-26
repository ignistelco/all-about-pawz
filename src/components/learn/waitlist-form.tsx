"use client"

import { useState } from "react"
import { CheckCircle2 } from "lucide-react"

// Waitlist email capture for the Enrolling Soon surface. Submits to
// /api/learn/waitlist, which writes a CRM lead (crm_leads). The success
// state replaces the form — no dead-end, no fake confirmation.
export function WaitlistForm() {
  const [email, setEmail] = useState("")
  const [state, setState] = useState<"idle" | "submitting" | "done" | "error">("idle")
  const [error, setError] = useState("")

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (state === "submitting") return
    setState("submitting")
    setError("")
    try {
      const r = await fetch("/api/learn/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        setError(data?.error || "Something went wrong — please try again.")
        setState("error")
        return
      }
      setState("done")
    } catch {
      setError("Something went wrong — please try again.")
      setState("error")
    }
  }

  if (state === "done") {
    return (
      <div className="mx-auto mt-7 flex max-w-md items-center justify-center gap-2 text-sm font-medium text-ink">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-gold-deep" aria-hidden="true" />
        You&rsquo;re on the waitlist — we&rsquo;ll let you know when enrollment opens.
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="mx-auto mt-7 max-w-md">
      <label htmlFor="waitlist-email" className="text-xs font-bold uppercase tracking-[0.25em] text-gold-deep">
        Join the waitlist
      </label>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row">
        <input
          id="waitlist-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="w-full flex-1 rounded-md border border-ink/20 bg-white px-4 py-3 text-sm text-ink placeholder:text-ink-soft/60 focus:border-gold-deep focus:outline-none"
        />
        <button
          type="submit"
          disabled={state === "submitting"}
          className="rounded-md border border-border bg-white px-6 py-3 text-xs font-bold uppercase tracking-widest text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-60"
        >
          {state === "submitting" ? "Joining…" : "Join"}
        </button>
      </div>
      {state === "error" && <p className="mt-3 text-sm text-red-700">{error}</p>}
    </form>
  )
}
