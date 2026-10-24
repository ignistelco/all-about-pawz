"use client"

// SelfServePharmacyFlow — the self-serve pharmacy door (owner ruling
// 2026-10-23: one engine, four doors, DONE = IN). The seller door's
// shape: three steps, automated checks only, no approval queue. The
// pharmacy partner is a lead purchaser: completion issues its portal
// access, and the §1.7 packet (DEA / Vet-VIPPS / insurance / W-9) is
// administered on its profile in the portal from there — it is not a
// gate at this door.

import { useCallback, useEffect, useState } from "react"

interface FlowState {
  ok: boolean
  case: { id: string; type: string; email: string; name: string | null }
  completed: null | {
    pharmacyName: string
    licenseState: string | null
    shipToStates: string[]
    ticketRef: string | null
  }
}

const inputCls = "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
const labelCls = "mb-1 block text-sm font-medium text-stone-800"
const btnCls = "rounded-md bg-[#087b72] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#06665e] disabled:opacity-50"
const ghostCls = "rounded-md border border-stone-300 px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"

const US_STATES = ["AL","AK","AZ","AR","CA","CO","CT","DC","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY"]

export default function SelfServePharmacyFlow({ caseId }: { caseId: string }) {
  const [state, setState] = useState<FlowState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [step, setStep] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [pharmacyName, setPharmacyName] = useState("")
  const [contactName, setContactName] = useState("")
  const [website, setWebsite] = useState("")
  const [phone, setPhone] = useState("")
  const [licenseState, setLicenseState] = useState("")
  const [licenseNumber, setLicenseNumber] = useState("")
  const [licenseExpiresAt, setLicenseExpiresAt] = useState("")
  const [shipTo, setShipTo] = useState<string[]>([])

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/onboarding/self-serve/pharmacy?caseId=${encodeURIComponent(caseId)}`)
      const d = await r.json()
      if (!r.ok || d.error) throw new Error(d.error || "We couldn't load your application")
      setState(d as FlowState)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "We couldn't load your application")
    }
  }, [caseId])

  useEffect(() => { void load() }, [load])

  const complete = async () => {
    setSubmitting(true)
    setError(null)
    try {
      const r = await fetch("/api/onboarding/self-serve/pharmacy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseId,
          pharmacyName,
          contactName: contactName || undefined,
          website: website || undefined,
          phone: phone || undefined,
          licenseState,
          licenseNumber,
          licenseExpiresAt,
          shipToStates: shipTo,
        }),
      })
      const d = await r.json()
      if (!r.ok || d.error) throw new Error(d.error || "We couldn't finish your setup")
      await load()
      setStep(3)
    } catch (e) {
      setError(e instanceof Error ? e.message : "We couldn't finish your setup")
    } finally {
      setSubmitting(false)
    }
  }

  if (loadError) {
    return <div className="mx-auto w-full max-w-[760px] px-5 py-14"><p className="rounded-md bg-[#fdf3ef] px-4 py-3 text-sm text-stone-800">{loadError}</p></div>
  }
  if (!state) {
    return <div className="mx-auto w-full max-w-[760px] px-5 py-14"><p className="text-sm text-stone-600">Loading…</p></div>
  }

  // ---- Done = in ------------------------------------------------------
  if (state.completed) {
    const c = state.completed
    return (
      <div className="mx-auto w-full max-w-[760px] px-5 py-14">
        <h1 className="text-2xl font-bold text-stone-950">You&apos;re in.</h1>
        <p className="mt-2 text-sm leading-relaxed text-stone-700">
          <strong>{c.pharmacyName}</strong> is live — no approval wait, and the pharmacy&apos;s portal access was
          issued with this signup.
          {c.ticketRef ? <> Our team has the record of your signup (ticket {c.ticketRef}).</> : null}
        </p>
        <div className="mt-6 rounded-xl border border-stone-200 p-5">
          <h2 className="font-semibold text-stone-950">Next, in your portal</h2>
          <p className="mt-1 text-sm leading-relaxed text-stone-700">
            The remaining partner packet (DEA registration where applicable, Vet-VIPPS, insurance, W-9) is managed
            on your pharmacy profile in the portal. It continues there — it was never a gate on this signup.
          </p>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <a href="/vet/dashboard" className={btnCls}>Open your pharmacy portal</a>
          <p className="text-xs text-stone-500">
            If the portal doesn&apos;t show your pharmacy yet, sign out and back in — your access was added when
            you completed setup.
          </p>
        </div>
        {error && <p className="mt-4 rounded-md bg-[#fdf3ef] px-4 py-2 text-sm text-stone-800">{error}</p>}
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[760px] px-5 py-14">
      <h1 className="text-2xl font-bold text-stone-950">Pharmacy partner setup</h1>
      <p className="mt-2 text-sm text-stone-600">
        Three steps and you&apos;re in — no approval queue. Signing in as {state.case.email}.
      </p>
      <ol className="mt-6 flex flex-wrap gap-2 text-xs font-semibold">
        {["Your pharmacy", "License + coverage", "Review"].map((label, i) => (
          <li key={label} className={`rounded-full px-3 py-1.5 ${step === i + 1 ? "bg-[#087b72] text-white" : "bg-stone-100 text-stone-600"}`}>
            {i + 1}. {label}
          </li>
        ))}
      </ol>
      {error && <p className="mt-4 rounded-md bg-[#fdf3ef] px-4 py-2 text-sm text-stone-800">{error}</p>}

      {step === 1 && (
        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2"><span className={labelCls}>Pharmacy name</span>
            <input className={inputCls} value={pharmacyName} onChange={(e) => setPharmacyName(e.target.value)} /></label>
          <label className="block"><span className={labelCls}>Authorized contact</span>
            <input className={inputCls} value={contactName} onChange={(e) => setContactName(e.target.value)} /></label>
          <label className="block"><span className={labelCls}>Phone</span>
            <input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          <label className="block sm:col-span-2"><span className={labelCls}>Website</span>
            <input className={inputCls} value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" /></label>
          <div className="sm:col-span-2">
            <button className={btnCls} disabled={!pharmacyName.trim()} onClick={() => setStep(2)}>Continue</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="mt-8">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className={labelCls}>License state</span>
              <input className={inputCls} value={licenseState} maxLength={2} placeholder="TN"
                onChange={(e) => setLicenseState(e.target.value.toUpperCase())} /></label>
            <label className="block"><span className={labelCls}>License number</span>
              <input className={inputCls} value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} /></label>
            <label className="block"><span className={labelCls}>License expires</span>
              <input type="date" className={inputCls} value={licenseExpiresAt} onChange={(e) => setLicenseExpiresAt(e.target.value)} /></label>
          </div>
          <p className="mt-5 text-sm font-medium text-stone-800">States you ship to</p>
          <p className="mt-1 text-xs text-stone-500">Tap the states your pharmacy ships into. Non-resident licenses for each stay on your profile.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {US_STATES.map((s) => {
              const on = shipTo.includes(s)
              return (
                <button key={s} type="button" onClick={() => setShipTo(on ? shipTo.filter((x) => x !== s) : [...shipTo, s])}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${on ? "bg-[#087b72] text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"}`}>
                  {s}
                </button>
              )
            })}
          </div>
          <div className="mt-6 flex gap-3">
            <button className={ghostCls} onClick={() => setStep(1)}>Back</button>
            <button className={btnCls} onClick={() => setStep(3)}>Continue</button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="mt-8">
          <div className="rounded-xl border border-stone-200 p-5 text-sm leading-relaxed text-stone-700">
            <p><strong className="text-stone-950">{pharmacyName || "—"}</strong></p>
            <p className="mt-1">Licensed in {licenseState || "—"} (license {licenseNumber || "—"}, expires {licenseExpiresAt || "—"})</p>
            <p className="mt-1">Ships to: {shipTo.length ? shipTo.join(", ") : "—"}</p>
            <p className="mt-3">Finishing issues your pharmacy portal access immediately — no review, no wait. The rest of the partner packet is managed on your profile in the portal.</p>
          </div>
          <div className="mt-6 flex gap-3">
            <button className={ghostCls} onClick={() => setStep(2)}>Back</button>
            <button className={btnCls} disabled={submitting} onClick={() => void complete()}>
              {submitting ? "Finishing…" : "Finish — we're in"}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
