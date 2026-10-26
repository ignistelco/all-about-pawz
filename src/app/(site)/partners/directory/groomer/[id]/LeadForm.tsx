"use client"

import { useState } from "react"

// The lead form on a grooming partner's directory profile — the
// lead-only contact path: the buyer sends this, the groomer is
// emailed the lead and replies directly. The partner's own email
// and phone are never printed on the page.
export default function LeadForm({
  profileId,
  businessName,
  services,
}: {
  profileId: string
  businessName: string
  services: string[]
}) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    petName: "",
    serviceName: services[0] || "",
    preferredDate: "",
    message: "",
  })
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await fetch("/api/directory/groomer-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId, ...form }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Your request didn't go through — please try again.")
      setDone(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Your request didn't go through — please try again.")
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="rounded-xl border bg-emerald-50 p-5 text-emerald-900">
        <p className="font-semibold">Request sent to {businessName}.</p>
        <p className="mt-1 text-sm">
          They reply by email — usually within one business day. Your contact details went only to this groomer.
        </p>
      </div>
    )
  }

  const inputCls = "w-full rounded-md border bg-background px-3 py-2 text-sm"
  return (
    <div className="space-y-3">
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <input className={inputCls} placeholder="Your name" value={form.name} onChange={set("name")} autoComplete="name" />
        <input className={inputCls} placeholder="Your email" type="email" value={form.email} onChange={set("email")} autoComplete="email" />
        <input className={inputCls} placeholder="Phone (optional)" value={form.phone} onChange={set("phone")} autoComplete="tel" />
        <input className={inputCls} placeholder="Pet's name (optional)" value={form.petName} onChange={set("petName")} />
      </div>
      {services.length > 0 && (
        <select className={inputCls} value={form.serviceName} onChange={set("serviceName")}>
          {services.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      )}
      <input className={inputCls} placeholder="Preferred timing (e.g. Saturday morning)" value={form.preferredDate} onChange={set("preferredDate")} />
      <textarea className={inputCls} rows={4} placeholder="Anything the groomer should know — breed, coat, temperament…" value={form.message} onChange={set("message")} />
      <button
        type="button"
        disabled={busy || !form.name.trim() || !form.email.trim()}
        onClick={() => void submit()}
        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-4 py-2 text-sm font-semibold disabled:opacity-50"
      >
        {busy ? "Sending…" : `Send request to ${businessName}`}
      </button>
      <p className="text-xs text-muted-foreground">
        Lead-only contact: your details go to this groomer as a lead, and they reply to you directly. No account needed.
      </p>
    </div>
  )
}
