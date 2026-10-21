"use client"

// The About page newsletter band's form — wired to the real
// /api/cms/newsletter subscribe path, with an honest success state.

import { useState } from "react"

export function AboutNewsletter() {
  const [email, setEmail] = useState("")
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle")

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (state === "sending") return
    setState("sending")
    try {
      const res = await fetch("/api/cms/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      })
      setState(res.ok ? "done" : "error")
    } catch {
      setState("error")
    }
  }

  if (state === "done") {
    return <p className="news-done">✓ You&apos;re in — welcome to the pack.</p>
  }
  return (
    <form onSubmit={submit}>
      <input
        type="email"
        required
        aria-label="Email address"
        placeholder="Your email address"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <button type="submit" disabled={state === "sending"}>
        {state === "sending" ? "Joining…" : state === "error" ? "Try again ↗" : "Keep me in the loop ↗"}
      </button>
    </form>
  )
}
