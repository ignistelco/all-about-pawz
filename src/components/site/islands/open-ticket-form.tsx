"use client"

import { useState } from "react"

// The Open a Ticket form island — Jaizon's open-a-ticket.html form,
// wired to POST /api/support/tickets. On a 201 the template's
// "Ticket ready" panel shows with the server's ticket reference;
// a confirmation line appears only when the API reports the
// confirmation email was sent. Errors render inline from the API.

const TOPICS: { value: string; label: string }[] = [
  { value: "orders", label: "Orders & delivery" },
  { value: "returns", label: "Returns & refunds" },
  { value: "account", label: "Account & payments" },
  { value: "services", label: "Veterinary & grooming services" },
  { value: "partners", label: "Partners & sellers" },
  { value: "privacy", label: "Privacy, legal & accessibility" },
  { value: "other", label: "Something else" },
]

export function OpenTicketForm() {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [topic, setTopic] = useState("")
  const [orderNumber, setOrderNumber] = useState("")
  const [subject, setSubject] = useState("")
  const [message, setMessage] = useState("")
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle")
  const [error, setError] = useState("")
  const [ticketRef, setTicketRef] = useState<string | null>(null)
  const [confirmationSent, setConfirmationSent] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (state === "busy") return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Please enter a valid email address.")
      setState("error")
      return
    }
    setState("busy")
    setError("")
    try {
      const r = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          topic,
          orderNumber: orderNumber.trim() || undefined,
          subject: subject.trim(),
          message: message.trim(),
        }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok || !data?.ok) {
        setError(data?.error || "Could not open your ticket right now. Please try again.")
        setState("error")
        return
      }
      setTicketRef(data?.ticketRef || null)
      setConfirmationSent(data?.confirmation === "sent")
      setState("done")
    } catch {
      setError("Could not open your ticket right now. Please try again.")
      setState("error")
    }
  }

  if (state === "done") {
    return (
      <div className="form-card">
        <div className="form-note">
          <strong>Open a support ticket</strong>
          <p>We&apos;ll use the information below to understand your request and connect you with the appropriate team.</p>
        </div>
        <div className="return-result show" role="status">
          <strong>Ticket ready</strong>
          <p>
            Your ticket is open with our support team.
            {ticketRef && (
              <>
                {" "}Your reference is <span className="ticket-ref">{ticketRef}</span> — quote it if you
                write in about this.
              </>
            )}
            {confirmationSent
              ? " A confirmation email is on its way to your inbox."
              : " We'll reply by email."}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="form-card">
      <div className="form-note">
        <strong>Open a support ticket</strong>
        <p>We&apos;ll use the information below to understand your request and connect you with the appropriate team.</p>
      </div>
      <form onSubmit={submit} noValidate={false}>
        <div className="form-fields">
          <div className="field">
            <label htmlFor="t-name">Name</label>
            <input id="t-name" required placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="t-email">Email</label>
            <input id="t-email" type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="t-topic">What can we help with?</label>
            <select id="t-topic" required value={topic} onChange={(e) => setTopic(e.target.value)}>
              <option value="">Select a topic</option>
              {TOPICS.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="t-order">Order number</label>
            <input id="t-order" placeholder="Optional" value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} />
          </div>
          <div className="field full">
            <label htmlFor="t-subject">Subject</label>
            <input id="t-subject" required placeholder="Briefly describe what you need help with" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div className="field full">
            <label htmlFor="t-message">Tell us more</label>
            <textarea id="t-message" required placeholder="What happened, what you've tried, and anything else we should know…" value={message} onChange={(e) => setMessage(e.target.value)} />
          </div>
        </div>
        {state === "error" && (
          <p className="form-error" role="alert">{error}</p>
        )}
        <button className="submit-btn" type="submit" disabled={state === "busy"}>
          {state === "busy" ? "Submitting…" : "Submit Ticket"}
        </button>
      </form>
    </div>
  )
}
