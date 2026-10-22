'use client'

// SelfServeSellerFlow — the self-serve seller door (owner ruling
// 2026-10-22; TikTok's shape): three steps, automated checks only, no
// admin gate.
//   1. Identity + Tax ID (individual: government ID + last-4 SSN/ITIN;
//      business: EIN + representative ID/last-4 + every owner ≥25%).
//   2. Categories to sell + self-fulfillment (warehouse + return
//      address; the shipping-fee template, required before the first
//      listing — TikTok's one hard rule).
//   3. Done = in. Completion provisions the seller on the spot (store,
//      portal access, identity grant, Stripe payout account) and files
//      the desk ticket; bank details are then collected by Stripe's
//      hosted onboarding, never typed here.
// The tax FORM is not collected — it comes due at $2,000 in recorded
// earnings, and the portal prompts then.

import { useCallback, useEffect, useState } from "react"

const GOV_ID_TYPES = [
  "US driver's license",
  "State ID",
  "US passport",
  "US passport card",
  "Permanent resident card",
]

type Addr = { name: string; contact: string; phone: string; line1: string; line2: string; city: string; state: string; postalCode: string }
const emptyAddr: Addr = { name: "", contact: "", phone: "", line1: "", line2: "", city: "", state: "", postalCode: "" }

interface FlowState {
  ok: boolean
  case: { id: string; type: string; email: string; name: string | null }
  categories: Array<{ id: string; name: string; children: Array<{ id: string; name: string }> }>
  completed: null | { sellerId: string; slug: string; ticketRef: string | null; stripeAccountId: string | null; taxFormStatus: string }
  payout: null | { chargesEnabled: boolean; payoutsEnabled: boolean; onboardingComplete: boolean }
}

const inputCls = "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
const labelCls = "mb-1 block text-sm font-medium text-stone-800"
const btnCls = "rounded-md bg-[#087b72] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#06665e] disabled:opacity-50"

export default function SelfServeSellerFlow({ caseId }: { caseId: string }) {
  const [state, setState] = useState<FlowState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [step, setStep] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [linking, setLinking] = useState(false)

  const [legalName, setLegalName] = useState("")
  const [displayName, setDisplayName] = useState("")
  const [phone, setPhone] = useState("")
  const [govIdType, setGovIdType] = useState(GOV_ID_TYPES[0])
  const [govIdLast4, setGovIdLast4] = useState("")
  const [taxIdType, setTaxIdType] = useState("ssn")
  const [taxIdLast4, setTaxIdLast4] = useState("")
  const [owners, setOwners] = useState<Array<{ name: string; ownershipPct: string; taxIdLast4: string }>>([{ name: "", ownershipPct: "", taxIdLast4: "" }])
  const [picked, setPicked] = useState<Array<{ id: string; name: string }>>([])
  const [warehouse, setWarehouse] = useState<Addr>(emptyAddr)
  const [returnSame, setReturnSame] = useState(true)
  const [returnAddr, setReturnAddr] = useState<Addr>(emptyAddr)
  const [flatFee, setFlatFee] = useState("")
  const [freeOver, setFreeOver] = useState("")
  const [handlingDays, setHandlingDays] = useState("1")

  const isBusiness = state?.case.type === "business_seller"

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/onboarding/self-serve/seller?caseId=${encodeURIComponent(caseId)}`)
      const d = await r.json()
      if (!r.ok || d.error) throw new Error(d.error || "Could not load your application")
      setState(d)
      if (d.case?.name && !legalName) setLegalName(d.case.name)
      if (d.case?.type === "business_seller") setTaxIdType("ein")
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Could not load your application")
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId])

  useEffect(() => { load() }, [load])

  const toggleCategory = (id: string, name: string) => {
    setPicked((p) => (p.some((c) => c.id === id) ? p.filter((c) => c.id !== id) : [...p, { id, name }]))
  }

  const startPayout = async () => {
    setLinking(true)
    try {
      const r = await fetch("/api/onboarding/self-serve/seller", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "payout_link", caseId }),
      })
      const d = await r.json()
      if (d.url) { window.location.href = d.url; return }
      setError(d.error || "Could not open payout setup")
    } finally {
      setLinking(false)
    }
  }

  const complete = async () => {
    setSubmitting(true)
    setError(null)
    try {
      const r = await fetch("/api/onboarding/self-serve/seller", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseId,
          legalName,
          displayName: displayName || undefined,
          phone: phone || undefined,
          govIdType,
          govIdLast4,
          taxIdType,
          taxIdLast4,
          owners: owners.map((o) => ({ name: o.name, ownershipPct: Number(o.ownershipPct) || 0, taxIdLast4: o.taxIdLast4 || undefined })),
          categories: picked,
          warehouse,
          returnSameAsWarehouse: returnSame,
          returnAddress: returnAddr,
          shippingTemplate: {
            flatFeeDollars: Number(flatFee),
            freeOverDollars: freeOver === "" ? undefined : Number(freeOver),
            handlingDays: Number(handlingDays),
          },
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
    const payoutDone = state.payout?.onboardingComplete
    return (
      <div className="mx-auto w-full max-w-[760px] px-5 py-14">
        <h1 className="text-2xl font-bold text-stone-950">You&apos;re in.</h1>
        <p className="mt-2 text-sm leading-relaxed text-stone-700">
          Your seller account is live — no approval wait. Your store is <strong>{c.slug}</strong> and your
          seller portal access was issued with this signup.
          {c.ticketRef ? <> Our team has the record of your signup (ticket {c.ticketRef}).</> : null}
        </p>
        <div className="mt-6 rounded-xl border border-stone-200 p-5">
          <h2 className="font-semibold text-stone-950">Payouts</h2>
          {payoutDone ? (
            <p className="mt-1 text-sm text-stone-700">Your Stripe payout setup is complete.</p>
          ) : (
            <>
              <p className="mt-1 text-sm text-stone-700">
                One step left before you can be paid: finish your payout setup with Stripe. Bank details are
                collected by Stripe — never typed into this site.
              </p>
              <button onClick={startPayout} disabled={linking} className={`${btnCls} mt-3`}>
                {linking ? "Opening Stripe…" : "Set up payouts with Stripe"}
              </button>
            </>
          )}
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <a href="/seller/dashboard" className={btnCls}>Open your seller portal</a>
          <p className="text-xs text-stone-500">
            If the portal doesn&apos;t show your store yet, sign out and back in — your seller access was
            added when you completed setup.
          </p>
        </div>
        {error && <p className="mt-4 rounded-md bg-[#fdf3ef] px-4 py-2 text-sm text-stone-800">{error}</p>}
      </div>
    )
  }

  const addrFields = (
    addr: Addr,
    set: (a: Addr) => void,
    prefix: string,
  ) => (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block sm:col-span-2"><span className={labelCls}>Location name</span>
        <input className={inputCls} value={addr.name} onChange={(e) => set({ ...addr, name: e.target.value })} placeholder="e.g. Main warehouse" /></label>
      <label className="block"><span className={labelCls}>Contact name</span>
        <input className={inputCls} value={addr.contact} onChange={(e) => set({ ...addr, contact: e.target.value })} /></label>
      <label className="block"><span className={labelCls}>Phone</span>
        <input className={inputCls} value={addr.phone} onChange={(e) => set({ ...addr, phone: e.target.value })} /></label>
      <label className="block sm:col-span-2"><span className={labelCls}>Street address</span>
        <input className={inputCls} value={addr.line1} onChange={(e) => set({ ...addr, line1: e.target.value })} autoComplete={`${prefix} address-line1`} /></label>
      <label className="block sm:col-span-2"><span className={labelCls}>Apartment, suite, etc. (optional)</span>
        <input className={inputCls} value={addr.line2} onChange={(e) => set({ ...addr, line2: e.target.value })} /></label>
      <label className="block"><span className={labelCls}>City</span>
        <input className={inputCls} value={addr.city} onChange={(e) => set({ ...addr, city: e.target.value })} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className={labelCls}>State</span>
          <input className={inputCls} value={addr.state} onChange={(e) => set({ ...addr, state: e.target.value })} /></label>
        <label className="block"><span className={labelCls}>ZIP</span>
          <input className={inputCls} value={addr.postalCode} onChange={(e) => set({ ...addr, postalCode: e.target.value })} /></label>
      </div>
    </div>
  )

  return (
    <div className="mx-auto w-full max-w-[760px] px-5 py-14">
      <h1 className="text-2xl font-bold text-stone-950">{isBusiness ? "Business seller setup" : "Seller setup"}</h1>
      <p className="mt-2 text-sm text-stone-600">
        Three steps and you&apos;re in — no approval queue. Signing in as {state.case.email}.
      </p>
      <ol className="mt-6 flex gap-2 text-xs font-semibold">
        {["Identity + Tax ID", "Categories + fulfillment", "Done"].map((label, i) => (
          <li key={label} className={`rounded-full px-3 py-1.5 ${step === i + 1 ? "bg-[#087b72] text-white" : "bg-stone-100 text-stone-600"}`}>
            {i + 1}. {label}
          </li>
        ))}
      </ol>

      {error && <p className="mt-5 rounded-md bg-[#fdf3ef] px-4 py-2 text-sm text-stone-800">{error}</p>}

      {step === 1 && (
        <div className="mt-8 space-y-5">
          <label className="block"><span className={labelCls}>{isBusiness ? "Legal business name" : "Legal name"}</span>
            <input className={inputCls} value={legalName} onChange={(e) => setLegalName(e.target.value)} />
            <span className="mt-1 block text-xs text-stone-500">Exactly as it appears on your ID and bank account — names must match across all three, or payouts are held.</span></label>
          <label className="block"><span className={labelCls}>Store display name</span>
            <input className={inputCls} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={legalName || "How your store is named to buyers"} /></label>
          <label className="block"><span className={labelCls}>Phone</span>
            <input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className={labelCls}>{isBusiness ? "Representative's government ID" : "Government ID"}</span>
              <select className={inputCls} value={govIdType} onChange={(e) => setGovIdType(e.target.value)}>
                {GOV_ID_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select></label>
            <label className="block"><span className={labelCls}>ID last 4 digits</span>
              <input className={inputCls} value={govIdLast4} onChange={(e) => setGovIdLast4(e.target.value)} maxLength={8} inputMode="numeric" /></label>
          </div>
          {isBusiness ? (
            <label className="block"><span className={labelCls}>Business EIN — last 4 digits</span>
              <input className={inputCls} value={taxIdLast4} onChange={(e) => { setTaxIdType("ein"); setTaxIdLast4(e.target.value) }} maxLength={8} inputMode="numeric" />
              <span className="mt-1 block text-xs text-stone-500">The tax form itself comes later — it isn&apos;t collected at signup.</span></label>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className={labelCls}>Tax ID type</span>
                <select className={inputCls} value={taxIdType} onChange={(e) => setTaxIdType(e.target.value)}>
                  <option value="ssn">SSN</option>
                  <option value="itin">ITIN</option>
                </select></label>
              <label className="block"><span className={labelCls}>Tax ID last 4 digits</span>
                <input className={inputCls} value={taxIdLast4} onChange={(e) => setTaxIdLast4(e.target.value)} maxLength={8} inputMode="numeric" /></label>
            </div>
          )}
          {isBusiness && (
            <fieldset className="rounded-xl border border-stone-200 p-4">
              <legend className="px-1 text-sm font-semibold text-stone-900">Owners of 25% or more</legend>
              <p className="text-xs text-stone-500">Every person who owns 25% or more of the business must be listed.</p>
              <div className="mt-3 space-y-3">
                {owners.map((o, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-[1fr_110px_110px_auto]">
                    <input className={inputCls} placeholder="Full legal name" value={o.name}
                      onChange={(e) => setOwners(owners.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                    <input className={inputCls} placeholder="% owned" inputMode="numeric" value={o.ownershipPct}
                      onChange={(e) => setOwners(owners.map((x, j) => j === i ? { ...x, ownershipPct: e.target.value } : x))} />
                    <input className={inputCls} placeholder="SSN last 4" maxLength={8} value={o.taxIdLast4}
                      onChange={(e) => setOwners(owners.map((x, j) => j === i ? { ...x, taxIdLast4: e.target.value } : x))} />
                    <button type="button" className="text-sm text-stone-500 underline" onClick={() => setOwners(owners.filter((_, j) => j !== i))}>Remove</button>
                  </div>
                ))}
              </div>
              <button type="button" className="mt-3 text-sm font-medium text-[#087b72] underline" onClick={() => setOwners([...owners, { name: "", ownershipPct: "", taxIdLast4: "" }])}>Add an owner</button>
            </fieldset>
          )}
          <div className="pt-2">
            <button className={btnCls} onClick={() => { setError(null); setStep(2) }}>Continue</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="mt-8 space-y-8">
          <fieldset>
            <legend className="text-sm font-semibold text-stone-900">Categories you&apos;ll sell in</legend>
            <div className="mt-3 space-y-4">
              {state.categories.map((root) => (
                <div key={root.id}>
                  <label className="flex items-center gap-2 text-sm font-medium text-stone-800">
                    <input type="checkbox" checked={picked.some((c) => c.id === root.id)} onChange={() => toggleCategory(root.id, root.name)} />
                    {root.name} (all)
                  </label>
                  <div className="ml-6 mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
                    {root.children.map((ch) => (
                      <label key={ch.id} className="flex items-center gap-1.5 text-sm text-stone-700">
                        <input type="checkbox" checked={picked.some((c) => c.id === ch.id)} onChange={() => toggleCategory(ch.id, ch.name)} />
                        {ch.name}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-semibold text-stone-900">Pickup / warehouse address</legend>
            <p className="mb-3 text-xs text-stone-500">Where your orders ship from. You fulfill your own orders — self-fulfillment is the seller shipping path here.</p>
            {addrFields(warehouse, setWarehouse, "shipping")}
          </fieldset>

          <fieldset>
            <legend className="text-sm font-semibold text-stone-900">Return address</legend>
            <label className="mt-2 flex items-center gap-2 text-sm text-stone-700">
              <input type="checkbox" checked={returnSame} onChange={(e) => setReturnSame(e.target.checked)} />
              Same as the warehouse address
            </label>
            {!returnSame && <div className="mt-3">{addrFields(returnAddr, setReturnAddr, "return")}</div>}
          </fieldset>

          <fieldset className="rounded-xl border border-stone-200 p-4">
            <legend className="px-1 text-sm font-semibold text-stone-900">Shipping-fee template</legend>
            <p className="text-xs text-stone-500">Required before your first listing — set it now.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="block"><span className={labelCls}>Flat shipping fee ($)</span>
                <input className={inputCls} inputMode="decimal" value={flatFee} onChange={(e) => setFlatFee(e.target.value)} placeholder="0.00" /></label>
              <label className="block"><span className={labelCls}>Free shipping over ($) — optional</span>
                <input className={inputCls} inputMode="decimal" value={freeOver} onChange={(e) => setFreeOver(e.target.value)} placeholder="e.g. 75" /></label>
              <label className="block"><span className={labelCls}>Handling time (days)</span>
                <input className={inputCls} inputMode="numeric" value={handlingDays} onChange={(e) => setHandlingDays(e.target.value)} /></label>
            </div>
          </fieldset>

          <div className="flex gap-3 pt-2">
            <button className="rounded-md border border-stone-300 px-5 py-2.5 text-sm font-medium text-stone-700" onClick={() => setStep(1)}>Back</button>
            <button className={btnCls} disabled={submitting} onClick={complete}>
              {submitting ? "Setting up…" : "Complete setup — open my store"}
            </button>
          </div>
          <p className="text-xs text-stone-500">
            Completing setup opens your store and seller portal right away. Your tax form isn&apos;t collected
            now — it comes due at $2,000 in recorded earnings, and your portal will prompt for it then.
          </p>
        </div>
      )}
    </div>
  )
}
