"use client"

import { useState } from "react"

/**
 * Leave Feedback form island — Jaizon's leave-feedback.html form wired
 * to the existing POST /api/feedback. Topic labels map onto the API's
 * topic vocabulary; email is optional (omitted from the body when
 * blank); rating 1–5 is required. On 201 the template's thank-you
 * state shows, with the Support Desk ticket reference when one is
 * issued. API errors render inline.
 */
const TOPICS: { label: string; value: string }[] = [
  { label: "Website experience", value: "website" },
  { label: "Orders & delivery", value: "shop" },
  { label: "Returns & refunds", value: "shop" },
  { label: "Account & payments", value: "general" },
  { label: "Veterinary & grooming services", value: "grooming" },
  { label: "Partner experience", value: "general" },
  { label: "Something else", value: "general" },
]

const RATING_TITLES = ["Very poor", "Poor", "Okay", "Good", "Excellent"]

export function LeaveFeedbackForm() {
  const [rating, setRating] = useState<number | null>(null)
  const [topic, setTopic] = useState("")
  const [message, setMessage] = useState("")
  const [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [ticketRef, setTicketRef] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (sent || sending) return
    if (rating == null) {
      setError("Please choose a rating for your experience.")
      return
    }
    if (!message.trim()) {
      setError("Tell us what's on your mind first.")
      return
    }
    setError(null)
    setSending(true)
    try {
      const body: Record<string, unknown> = {
        topic: topic || "general",
        rating,
        message: message.trim(),
        source: "leave-feedback-page",
      }
      const trimmedEmail = email.trim()
      if (trimmedEmail) body.email = trimmedEmail
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; ticketRef?: string | null; error?: string }
        | null
      if (!res.ok || !data?.ok) {
        setError(data?.error || "Could not send your feedback right now. Please try again later.")
        return
      }
      setTicketRef(data.ticketRef ?? null)
      setSent(true)
    } catch {
      setError("Could not send your feedback right now. Please try again later.")
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="feedback-form">
      <div className="feedback-intro">
        <strong>Leave feedback</strong>
        <p>Your comments help our teams understand where the experience can get better.</p>
      </div>

      <form onSubmit={onSubmit} noValidate>
        <div className="feedback-field">
          <div className="rating-label">How was your experience?</div>
          <div className="rating" role="radiogroup" aria-label="Experience rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <span key={n} style={{ display: "contents" }}>
                <input
                  id={`rate${n}`}
                  name="rating"
                  type="radio"
                  value={n}
                  checked={rating === n}
                  onChange={() => setRating(n)}
                />
                <label htmlFor={`rate${n}`} title={RATING_TITLES[n - 1]}>
                  {n}
                </label>
              </span>
            ))}
          </div>
        </div>

        <div className="feedback-field">
          <label htmlFor="feedback-topic">What is your feedback about?</label>
          <select
            id="feedback-topic"
            name="topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          >
            <option value="">Select a topic</option>
            {TOPICS.map((t) => (
              <option key={t.label} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className="feedback-field">
          <label htmlFor="feedback-message">Tell us more</label>
          <textarea
            id="feedback-message"
            name="message"
            placeholder="What happened? What worked well? What could we do better?"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </div>

        <div className="feedback-field">
          <label htmlFor="feedback-email">
            Email{" "}
            <span style={{ color: "var(--muted)", fontWeight: 400 }}>(optional)</span>
          </label>
          <input
            id="feedback-email"
            name="email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div className="feedback-actions">
          <button className="feedback-submit" type="submit" disabled={sending || sent}>
            {sent ? "Feedback Sent" : sending ? "Sending…" : "Send Feedback"}
          </button>
        </div>

        {error ? (
          <div className="feedback-error" role="alert">
            {error}
          </div>
        ) : null}

        {sent ? (
          <div className="feedback-thanks" role="status">
            Thanks for taking the time to share your feedback.
            {ticketRef ? <span className="ticket-ref">Your reference: {ticketRef}</span> : null}
          </div>
        ) : null}
      </form>
    </div>
  )
}
