"use client"

import { useState } from "react"

// The off-platform vet's answer form: approve or deny, with an optional
// note that lands on the authorization chain the pharmacy reads.
export default function RespondForm({ token }: { token: string }) {
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState<"approved" | "denied" | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function respond(decision: "approved" | "denied") {
    setBusy(decision)
    setError(null)
    try {
      const res = await fetch(`/api/vet-authorize/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note: note.trim() || undefined }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || "Something went wrong.")
      setDone(decision)
    } catch (e: any) {
      setError(e?.message || "Something went wrong.")
    } finally {
      setBusy(null)
    }
  }

  if (done) {
    return (
      <p style={{ fontSize: 16, lineHeight: 1.6 }}>
        {done === "approved"
          ? "Thank you — your authorization is on record. The pharmacy partner can now fill this prescription, and your response is part of its authorization chain."
          : "Thank you — your denial is on record, and the prescription will not be filled."}
      </p>
    )
  }

  return (
    <div>
      <label style={{ display: "block", fontSize: 14, marginBottom: 6 }} htmlFor="vet-note">
        Note for the record (optional)
      </label>
      <textarea
        id="vet-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        style={{
          width: "100%",
          border: "1px solid #d4d4d4",
          borderRadius: 12,
          padding: "10px 12px",
          fontSize: 15,
          marginBottom: 16,
          boxSizing: "border-box",
        }}
      />
      {error ? <p style={{ color: "#b91c1c", fontSize: 14 }}>{error}</p> : null}
      <div style={{ display: "flex", gap: 12 }}>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => respond("approved")}
          style={{
            background: "#171717",
            color: "#fff",
            border: 0,
            borderRadius: 999,
            padding: "12px 22px",
            fontSize: 15,
            cursor: "pointer",
          }}
        >
          {busy === "approved" ? "Sending…" : "Approve — I authorize this prescription"}
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => respond("denied")}
          style={{
            background: "#fff",
            color: "#171717",
            border: "1px solid #171717",
            borderRadius: 999,
            padding: "12px 22px",
            fontSize: 15,
            cursor: "pointer",
          }}
        >
          {busy === "denied" ? "Sending…" : "Deny"}
        </button>
      </div>
    </div>
  )
}
