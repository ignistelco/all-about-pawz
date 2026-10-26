"use client"

import { useState } from "react"
import { CheckCircle2 } from "lucide-react"

// The public feedback form — the feedback pattern's customer face
// (src/lib/feedback.ts). Submits to /api/feedback: the note lands in
// feedback_submissions AND files into the Support Desk under the
// 'feedback' category; the success state shows the desk reference the
// server hands back. Honest states only — success renders solely on
// an ok response carrying the reference.

const TOPICS: { value: string; label: string }[] = [
  { value: "general", label: "General feedback" },
  { value: "website", label: "The website" },
  { value: "booking", label: "Booking an appointment" },
  { value: "shop", label: "The shop" },
  { value: "grooming", label: "A grooming visit" },
  { value: "learning", label: "Learning Center" },
  { value: "suggestion", label: "A suggestion" },
  { value: "problem", label: "Something's wrong" },
]

const inputCls =
  "w-full rounded-md border border-ink/20 bg-white px-4 py-3 text-sm text-ink placeholder:text-ink-soft/60 focus:border-gold-deep focus:outline-none"
const labelCls = "text-xs font-bold uppercase tracking-[0.2em] text-gold-deep"

export function FeedbackForm({ source = "feedback-page" }: { source?: string }) {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [topic, setTopic] = useState("general")
  const [rating, setRating] = useState("")
  const [message, setMessage] = useState("")
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle")
  const [error, setError] = useState("")
  const [ticketRef, setTicketRef] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (state === "busy") return
    setState("busy")
    setError("")
    try {
      const r = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name || undefined,
          email,
          topic,
          rating: rating ? Number(rating) : undefined,
          message,
          source,
          pagePath: typeof window !== "undefined" ? window.location.pathname : undefined,
        }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        setError(data?.error || "Could not send your feedback right now. Please try again later.")
        setState("error")
        return
      }
      setTicketRef(data?.ticketRef || null)
      setState("done")
    } catch {
      setError("Could not send your feedback right now. Please try again later.")
      setState("error")
    }
  }

  if (state === "done") {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-2 py-6 text-center">
        <CheckCircle2 className="h-8 w-8 text-gold-deep" aria-hidden="true" />
        <p className="text-[15px] font-semibold text-ink">Thanks — your feedback is with our team.</p>
        <p className="text-[13px] leading-[1.7] text-ink-soft">
          A confirmation is headed to your inbox.
          {ticketRef && (
            <>
              {" "}Your reference is <span className="font-bold text-ink">{ticketRef}</span> — quote it if you
              write in about this.
            </>
          )}
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-xl space-y-5 text-left">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="fb-name" className={labelCls}>Your name</label>
          <input
            id="fb-name" value={name} onChange={(e) => setName(e.target.value)}
            placeholder="Optional" className={`mt-2 ${inputCls}`}
          />
        </div>
        <div>
          <label htmlFor="fb-email" className={labelCls}>Email</label>
          <input
            id="fb-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com" className={`mt-2 ${inputCls}`}
          />
        </div>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="fb-topic" className={labelCls}>What&apos;s it about?</label>
          <select id="fb-topic" value={topic} onChange={(e) => setTopic(e.target.value)} className={`mt-2 ${inputCls}`}>
            {TOPICS.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="fb-rating" className={labelCls}>How are we doing?</label>
          <select id="fb-rating" value={rating} onChange={(e) => setRating(e.target.value)} className={`mt-2 ${inputCls}`}>
            <option value="">No rating — just a note</option>
            <option value="5">5 — Love it</option>
            <option value="4">4 — Good</option>
            <option value="3">3 — Okay</option>
            <option value="2">2 — Needs work</option>
            <option value="1">1 — Not happy</option>
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="fb-message" className={labelCls}>Your feedback</label>
        <textarea
          id="fb-message" required rows={5} value={message} onChange={(e) => setMessage(e.target.value)}
          placeholder="Tell us what you loved, what fell short, or what you'd love to see next…"
          className={`mt-2 ${inputCls}`}
        />
      </div>
      {state === "error" && <p className="text-sm font-medium text-red-700">{error}</p>}
      <button
        type="submit" disabled={state === "busy"}
        className="rounded-md border border-border bg-white px-8 py-3 text-xs font-bold uppercase tracking-widest text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-60"
      >
        {state === "busy" ? "Sending…" : "Send feedback"}
      </button>
    </form>
  )
}
