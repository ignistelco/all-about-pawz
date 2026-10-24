"use client"

// SelfServeGroomerFlows — the two self-serve grooming doors (owner
// rulings 2026-10-23: partners are lead purchasers or Leashed
// subscribers, never applicants under review; there is no
// franchise). Both flows share the packet (business, services +
// rates, service area, location) and the seller door's shape —
// three steps, automated checks only, DONE = IN:
//
//   SelfServeGroomerFlow  — the LEADS partner: completion issues
//     their partner access and they start receiving grooming
//     demand in the areas they serve.
//   SelfServeLeashedFlow  — the LEASHED software partner: a paying
//     subscriber. Completion provisions their workspace (tenant +
//     30-day free-trial subscription at $79/mo after the trial,
//     card on file with Stripe per the trial terms) — provisioned
//     by the subscription, never by an approval.

import { useCallback, useEffect, useState } from "react"

interface ServiceRow { name: string; priceDollars: string; durationMinutes: string }

interface CompletedState {
  businessName: string
  model: string
  ticketRef: string | null
  tenantSlug: string | null
  subscriptionStatus: string | null
}

interface FlowState {
  ok: boolean
  case: { id: string; type: string; email: string; name: string | null }
  completed: CompletedState | null
}

const inputCls = "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
const labelCls = "mb-1 block text-sm font-medium text-stone-800"
const btnCls = "rounded-md bg-[#087b72] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#06665e] disabled:opacity-50"
const ghostCls = "rounded-md border border-stone-300 px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"

function GroomerFlow({ caseId, mode }: { caseId: string; mode: "leads" | "leashed" }) {
  const apiBase = mode === "leads" ? "/api/onboarding/self-serve/groomer" : "/api/onboarding/self-serve/leashed"
  const [state, setState] = useState<FlowState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [step, setStep] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [businessName, setBusinessName] = useState("")
  const [ownerName, setOwnerName] = useState("")
  const [phone, setPhone] = useState("")
  const [website, setWebsite] = useState("")
  const [mobile, setMobile] = useState(false)
  const [services, setServices] = useState<ServiceRow[]>([{ name: "", priceDollars: "", durationMinutes: "" }])
  const [cities, setCities] = useState("")
  const [zips, setZips] = useState("")
  const [radius, setRadius] = useState("")
  const [line1, setLine1] = useState("")
  const [city, setCity] = useState("")
  const [addrState, setAddrState] = useState("")
  const [postalCode, setPostalCode] = useState("")

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${apiBase}?caseId=${encodeURIComponent(caseId)}`)
      const d = await r.json()
      if (!r.ok || d.error) throw new Error(d.error || "We couldn't load your application")
      setState(d as FlowState)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "We couldn't load your application")
    }
  }, [apiBase, caseId])

  useEffect(() => { void load() }, [load])

  const complete = async () => {
    setSubmitting(true)
    setError(null)
    try {
      const r = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseId,
          businessName,
          ownerName: ownerName || undefined,
          phone: phone || undefined,
          website: website || undefined,
          mobile,
          services: services
            .filter((s) => s.name.trim())
            .map((s) => ({
              name: s.name,
              priceDollars: s.priceDollars === "" ? undefined : Number(s.priceDollars),
              durationMinutes: s.durationMinutes === "" ? undefined : Number(s.durationMinutes),
            })),
          serviceArea: {
            cities: cities.split(",").map((c) => c.trim()).filter(Boolean),
            zips: zips.split(/[\s,]+/).map((z) => z.trim()).filter(Boolean),
            radiusMiles: radius === "" ? undefined : Number(radius),
          },
          location: { line1, city, state: addrState, postalCode },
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
        {mode === "leads" ? (
          <p className="mt-2 text-sm leading-relaxed text-stone-700">
            <strong>{c.businessName}</strong> is live as a grooming partner — no approval wait. Your partner access
            was issued with this signup, and you&apos;ll receive grooming demand in the areas you serve.
            {c.ticketRef ? <> Our team has the record of your signup (ticket {c.ticketRef}).</> : null}
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm leading-relaxed text-stone-700">
              <strong>{c.businessName}</strong> is live on Leashed — no approval wait. Your workspace is
              provisioned and your subscription has started{c.subscriptionStatus === "trialing" ? " with its 30-day free trial" : ""}.
              {c.ticketRef ? <> Our team has the record of your signup (ticket {c.ticketRef}).</> : null}
            </p>
            <div className="mt-6 rounded-xl border border-stone-200 p-5">
              <h2 className="font-semibold text-stone-950">Your trial, plainly</h2>
              <p className="mt-1 text-sm leading-relaxed text-stone-700">
                30 days free, then $79/month. Keep a card on file in your workspace billing — with no card on
                file, the subscription cancels when the trial ends instead of renewing. Bank and card details
                are handled by Stripe, never typed into this site.
              </p>
              {c.tenantSlug && (
                <a href={`https://${c.tenantSlug}.aapawz.com`} className={`${btnCls} mt-3 inline-block`}>
                  Open your workspace — {c.tenantSlug}.aapawz.com
                </a>
              )}
            </div>
          </>
        )}
        {error && <p className="mt-4 rounded-md bg-[#fdf3ef] px-4 py-2 text-sm text-stone-800">{error}</p>}
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[760px] px-5 py-14">
      <h1 className="text-2xl font-bold text-stone-950">{mode === "leads" ? "Grooming partner setup" : "Leashed setup"}</h1>
      <p className="mt-2 text-sm text-stone-600">
        Three steps and you&apos;re in — no approval queue. Signing in as {state.case.email}.
        {mode === "leashed" && " Leashed is $79/month after a 30-day free trial."}
      </p>
      <ol className="mt-6 flex flex-wrap gap-2 text-xs font-semibold">
        {(mode === "leads" ? ["Your business", "Services + service area", "Finish"] : ["Your business", "Services + location", "Finish"]).map((label, i) => (
          <li key={label} className={`rounded-full px-3 py-1.5 ${step === i + 1 ? "bg-[#087b72] text-white" : "bg-stone-100 text-stone-600"}`}>
            {i + 1}. {label}
          </li>
        ))}
      </ol>
      {error && <p className="mt-4 rounded-md bg-[#fdf3ef] px-4 py-2 text-sm text-stone-800">{error}</p>}

      {step === 1 && (
        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2"><span className={labelCls}>Business name</span>
            <input className={inputCls} value={businessName} onChange={(e) => setBusinessName(e.target.value)} /></label>
          <label className="block"><span className={labelCls}>Owner / your name</span>
            <input className={inputCls} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} /></label>
          <label className="block"><span className={labelCls}>Phone</span>
            <input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          <label className="block sm:col-span-2"><span className={labelCls}>Website</span>
            <input className={inputCls} value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" /></label>
          <label className="flex items-center gap-2 text-sm text-stone-800 sm:col-span-2">
            <input type="checkbox" checked={mobile} onChange={(e) => setMobile(e.target.checked)} />
            We run a mobile grooming unit
          </label>
          <div className="sm:col-span-2">
            <button className={btnCls} disabled={!businessName.trim()} onClick={() => setStep(2)}>Continue</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="mt-8">
          <p className="text-sm font-medium text-stone-800">Your services and rates</p>
          <p className="mt-1 text-xs text-stone-500">What you offer, at your rates. They ride on your partner profile{mode === "leashed" ? " and seed your workspace catalog" : ""}.</p>
          <div className="mt-3 space-y-3">
            {services.map((s, i) => (
              <div key={i} className="grid gap-3 sm:grid-cols-[1fr_120px_130px_auto]">
                <label className="block"><span className={labelCls}>Service</span>
                  <input className={inputCls} value={s.name} placeholder="e.g. Full groom — large dog"
                    onChange={(e) => setServices(services.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></label>
                <label className="block"><span className={labelCls}>Rate ($)</span>
                  <input type="number" min="0" className={inputCls} value={s.priceDollars}
                    onChange={(e) => setServices(services.map((x, j) => (j === i ? { ...x, priceDollars: e.target.value } : x)))} /></label>
                <label className="block"><span className={labelCls}>Minutes</span>
                  <input type="number" min="0" className={inputCls} value={s.durationMinutes}
                    onChange={(e) => setServices(services.map((x, j) => (j === i ? { ...x, durationMinutes: e.target.value } : x)))} /></label>
                <div className="flex items-end">
                  <button className={ghostCls} disabled={services.length === 1} onClick={() => setServices(services.filter((_, j) => j !== i))}>Remove</button>
                </div>
              </div>
            ))}
          </div>
          <button className={`${ghostCls} mt-3`} onClick={() => setServices([...services, { name: "", priceDollars: "", durationMinutes: "" }])}>
            Add another service
          </button>

          {mode === "leads" && (
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <label className="block sm:col-span-1"><span className={labelCls}>Cities you serve</span>
                <input className={inputCls} value={cities} onChange={(e) => setCities(e.target.value)} placeholder="Memphis, Germantown" /></label>
              <label className="block"><span className={labelCls}>ZIP codes</span>
                <input className={inputCls} value={zips} onChange={(e) => setZips(e.target.value)} placeholder="38104 38117" /></label>
              <label className="block"><span className={labelCls}>Service radius (miles)</span>
                <input type="number" min="0" className={inputCls} value={radius} onChange={(e) => setRadius(e.target.value)} /></label>
            </div>
          )}

          {mode === "leashed" && (
            <div className="mt-6">
              <p className="text-sm font-medium text-stone-800">Shop location</p>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2"><span className={labelCls}>Street address</span>
                  <input className={inputCls} value={line1} onChange={(e) => setLine1(e.target.value)} /></label>
                <label className="block"><span className={labelCls}>City</span>
                  <input className={inputCls} value={city} onChange={(e) => setCity(e.target.value)} /></label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block"><span className={labelCls}>State</span>
                    <input className={inputCls} value={addrState} onChange={(e) => setAddrState(e.target.value)} /></label>
                  <label className="block"><span className={labelCls}>ZIP</span>
                    <input className={inputCls} value={postalCode} onChange={(e) => setPostalCode(e.target.value)} /></label>
                </div>
              </div>
            </div>
          )}

          <div className="mt-6 flex gap-3">
            <button className={ghostCls} onClick={() => setStep(1)}>Back</button>
            <button className={btnCls} onClick={() => setStep(3)}>Continue</button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="mt-8">
          <div className="rounded-xl border border-stone-200 p-5 text-sm leading-relaxed text-stone-700">
            <p><strong className="text-stone-950">{businessName || "—"}</strong></p>
            <p className="mt-1">
              {services.filter((s) => s.name.trim()).map((s) => `${s.name}${s.priceDollars ? ` — $${s.priceDollars}` : ""}`).join("; ") || "—"}
            </p>
            {mode === "leads" ? (
              <p className="mt-3">Finishing issues your partner access immediately — no review, no wait — and you start receiving grooming demand in the areas you listed.</p>
            ) : (
              <p className="mt-3">Finishing provisions your Leashed workspace and starts your 30-day free trial ($79/month after; card on file with Stripe per the trial terms) — no review, no wait.</p>
            )}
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

export function SelfServeGroomerFlow({ caseId }: { caseId: string }) {
  return <GroomerFlow caseId={caseId} mode="leads" />
}

export function SelfServeLeashedFlow({ caseId }: { caseId: string }) {
  return <GroomerFlow caseId={caseId} mode="leashed" />
}
