"use client"

import { useState } from "react"

const field = "mt-1 w-full rounded-lg border border-gold/30 bg-white px-3 py-2.5 text-sm text-ink focus:border-gold-deep focus:outline-none"

export function VetConsultForm() {
  const [f, setF] = useState({
    ownerName: "", ownerEmail: "", ownerPhone: "", ownerZip: "",
    petName: "", petSpecies: "Dog", petBreed: "", urgency: "ROUTINE", symptoms: "",
  })
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState("")
  const [done, setDone] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((p) => ({ ...p, [k]: e.target.value }))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr("")
    try {
      const res = await fetch("/api/vet-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, consent }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || "Could not submit")
      setDone(true)
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not submit")
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="border border-gold/30 bg-white p-8 text-center">
        <h2 className="font-display text-[26px] text-ink">Request received</h2>
        <p className="mt-3 text-[13px] leading-[1.8] text-ink-soft">
          A partner veterinarian will reach out using the contact details you gave. If your pet is in distress right now,
          go to the nearest emergency clinic.
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-4 border border-gold/30 bg-cream p-6 lg:p-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-[11px] font-bold tracking-[0.12em]">YOUR NAME
          <input className={field} required value={f.ownerName} onChange={set("ownerName")} autoComplete="name" />
        </label>
        <label className="text-[11px] font-bold tracking-[0.12em]">ZIP CODE
          <input className={field} value={f.ownerZip} onChange={set("ownerZip")} inputMode="numeric" maxLength={10} autoComplete="postal-code" />
        </label>
        <label className="text-[11px] font-bold tracking-[0.12em]">EMAIL
          <input className={field} type="email" value={f.ownerEmail} onChange={set("ownerEmail")} autoComplete="email" />
        </label>
        <label className="text-[11px] font-bold tracking-[0.12em]">PHONE
          <input className={field} type="tel" value={f.ownerPhone} onChange={set("ownerPhone")} autoComplete="tel" />
        </label>
        <label className="text-[11px] font-bold tracking-[0.12em]">PET NAME
          <input className={field} value={f.petName} onChange={set("petName")} />
        </label>
        <label className="text-[11px] font-bold tracking-[0.12em]">SPECIES
          <select className={field} value={f.petSpecies} onChange={set("petSpecies")}>
            {["Dog", "Cat", "Bird", "Small animal", "Reptile", "Other"].map((o) => <option key={o}>{o}</option>)}
          </select>
        </label>
        <label className="text-[11px] font-bold tracking-[0.12em]">BREED
          <input className={field} value={f.petBreed} onChange={set("petBreed")} />
        </label>
        <label className="text-[11px] font-bold tracking-[0.12em]">HOW URGENT?
          <select className={field} value={f.urgency} onChange={set("urgency")}>
            <option value="INFO">Just a question</option>
            <option value="ROUTINE">Routine, can wait a few days</option>
            <option value="URGENT">Urgent, within 24 hours</option>
          </select>
        </label>
      </div>
      <label className="block text-[11px] font-bold tracking-[0.12em]">WHAT&apos;S GOING ON?
        <textarea className={field} required rows={5} maxLength={2000} value={f.symptoms} onChange={set("symptoms")} />
      </label>
      <label className="flex items-start gap-2 text-[12px] leading-[1.6] text-ink-soft">
        <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        I agree to be contacted by a licensed partner veterinarian about this request. This is not for emergencies.
      </label>
      {err && <p className="text-sm text-red-700" role="alert">{err}</p>}
      <button type="submit" disabled={busy || !consent} className="btn-gold disabled:opacity-50">
        {busy ? "SENDING…" : "REQUEST A VET CONSULT"}
      </button>
    </form>
  )
}
