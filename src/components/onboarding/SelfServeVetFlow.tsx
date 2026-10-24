"use client"

// SelfServeVetFlow — the self-serve veterinarian door (owner rulings
// 2026-10-23; the seller door's shape): three steps, automated checks
// only, no approval queue, nobody blocked. Signing up is always
// completable: the practice + directory step alone puts the vet in
// the directory with their portal issued. The licenses step is where
// telemedicine turns on per state — a covered state activates it, any
// other state is referral-only with the telemedicine activities
// grayed — and the rates step captures the vet's own rates.

import { useCallback, useEffect, useState } from "react"

interface StateRow { state: string; licenseNumber: string; expiresAt: string }

interface FlowState {
  ok: boolean
  case: { id: string; type: string; email: string; name: string | null }
  completed: null | {
    fullName: string
    practiceName: string | null
    states: Array<{ state: string; licenseNumber: string | null; expiresAt: string | null }>
    rates: { videoConsultDollars?: number | null; followUpDollars?: number | null; inPersonExamDollars?: number | null }
    vcprAttested: boolean
    ticketRef: string | null
    paths: Array<{ state: string; path: "full" | "referral" }>
  }
}

const inputCls = "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
const labelCls = "mb-1 block text-sm font-medium text-stone-800"
const btnCls = "rounded-md bg-[#087b72] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#06665e] disabled:opacity-50"
const ghostCls = "rounded-md border border-stone-300 px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"

export default function SelfServeVetFlow({ caseId }: { caseId: string }) {
  const [state, setState] = useState<FlowState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [step, setStep] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [fullName, setFullName] = useState("")
  const [practiceName, setPracticeName] = useState("")
  const [specialty, setSpecialty] = useState("")
  const [website, setWebsite] = useState("")
  const [phone, setPhone] = useState("")
  const [states, setStates] = useState<StateRow[]>([{ state: "", licenseNumber: "", expiresAt: "" }])
  const [attested, setAttested] = useState(false)
  const [videoRate, setVideoRate] = useState("")
  const [followRate, setFollowRate] = useState("")
  const [examRate, setExamRate] = useState("")

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/onboarding/self-serve/vet?caseId=${encodeURIComponent(caseId)}`)
      const d = await r.json()
      if (!r.ok || d.error) throw new Error(d.error || "We couldn't load your application")
      setState(d as FlowState)
      if (d.case?.name && !fullName) setFullName(d.case.name)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "We couldn't load your application")
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId])

  useEffect(() => { void load() }, [load])

  const complete = async () => {
    setSubmitting(true)
    setError(null)
    try {
      const cleanStates = states
        .map((s) => ({ state: s.state.trim().toUpperCase(), licenseNumber: s.licenseNumber || undefined, expiresAt: s.expiresAt || undefined }))
        .filter((s) => /^[A-Z]{2}$/.test(s.state))
      const r = await fetch("/api/onboarding/self-serve/vet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseId,
          fullName,
          practiceName: practiceName || undefined,
          specialty: specialty || undefined,
          website: website || undefined,
          phone: phone || undefined,
          states: cleanStates,
          vcprAttested: attested,
          rates: {
            videoConsultDollars: videoRate === "" ? undefined : Number(videoRate),
            followUpDollars: followRate === "" ? undefined : Number(followRate),
            inPersonExamDollars: examRate === "" ? undefined : Number(examRate),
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
    return (
      <div className="mx-auto w-full max-w-[760px] px-5 py-14">
        <h1 className="text-2xl font-bold text-stone-950">You&apos;re in.</h1>
        <p className="mt-2 text-sm leading-relaxed text-stone-700">
          Your veterinarian account is live — no approval wait, and your portal access was issued with this
          signup. You&apos;re in the directory and set to receive referrals and leads.
          {c.ticketRef ? <> Our team has the record of your signup and the records you submitted (ticket {c.ticketRef}).</> : null}
        </p>
        {c.paths.length > 0 && (
          <div className="mt-6 rounded-xl border border-stone-200 p-5">
            <h2 className="font-semibold text-stone-950">Telemedicine, by state</h2>
            <ul className="mt-2 space-y-1.5 text-sm text-stone-700">
              {c.paths.map((p) => (
                <li key={p.state}>
                  <strong>{p.state}</strong> — {p.path === "full"
                    ? "telemedicine active: your consult activities are on."
                    : "referral only: telemedicine activities show grayed until your state's rules allow virtual care. Your referrals and leads are unaffected."}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <a href="/vet/dashboard" className={btnCls}>Open your vet portal</a>
          <p className="text-xs text-stone-500">
            If the portal doesn&apos;t show your practice yet, sign out and back in — your vet access was
            added when you completed setup.
          </p>
        </div>
        {error && <p className="mt-4 rounded-md bg-[#fdf3ef] px-4 py-2 text-sm text-stone-800">{error}</p>}
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[760px] px-5 py-14">
      <h1 className="text-2xl font-bold text-stone-950">Veterinarian setup</h1>
      <p className="mt-2 text-sm text-stone-600">
        Three steps and you&apos;re in — no approval queue, and nothing here can block your signup.
        Signing in as {state.case.email}.
      </p>
      <ol className="mt-6 flex flex-wrap gap-2 text-xs font-semibold">
        {["Practice + directory", "Licenses + telemedicine", "Your rates"].map((label, i) => (
          <li key={label} className={`rounded-full px-3 py-1.5 ${step === i + 1 ? "bg-[#087b72] text-white" : "bg-stone-100 text-stone-600"}`}>
            {i + 1}. {label}
          </li>
        ))}
      </ol>
      {error && <p className="mt-4 rounded-md bg-[#fdf3ef] px-4 py-2 text-sm text-stone-800">{error}</p>}

      {step === 1 && (
        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2"><span className={labelCls}>Your name (as licensed)</span>
            <input className={inputCls} value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Dr. Jane Smith, DVM" /></label>
          <label className="block"><span className={labelCls}>Practice / clinic name</span>
            <input className={inputCls} value={practiceName} onChange={(e) => setPracticeName(e.target.value)} /></label>
          <label className="block"><span className={labelCls}>Specialty</span>
            <input className={inputCls} value={specialty} onChange={(e) => setSpecialty(e.target.value)} placeholder="e.g. Small animal, Dermatology" /></label>
          <label className="block"><span className={labelCls}>Website</span>
            <input className={inputCls} value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" /></label>
          <label className="block"><span className={labelCls}>Phone</span>
            <input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          <p className="text-xs leading-relaxed text-stone-500 sm:col-span-2">
            Your directory listing shows once your name, website, email, and phone are all on file — that&apos;s
            the whole listing rule.
          </p>
          <div className="sm:col-span-2">
            <button className={btnCls} disabled={!fullName.trim()} onClick={() => setStep(2)}>Continue</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="mt-8">
          <p className="text-sm leading-relaxed text-stone-700">
            Add each state you&apos;re licensed in, with the license record for your file. Where a state&apos;s
            rules allow virtual care, your telemedicine activities turn on for that state. Everywhere else
            you&apos;re referral-only — present, listed, receiving leads — with the telemedicine activities
            grayed. Skipping this step entirely is fine too: you&apos;ll be directory- and referral-only until
            you add a state from your portal.
          </p>
          <div className="mt-4 space-y-3">
            {states.map((s, i) => (
              <div key={i} className="grid gap-3 sm:grid-cols-[90px_1fr_170px_auto]">
                <label className="block"><span className={labelCls}>State</span>
                  <input className={inputCls} value={s.state} maxLength={2} placeholder="TN"
                    onChange={(e) => setStates(states.map((x, j) => (j === i ? { ...x, state: e.target.value.toUpperCase() } : x)))} /></label>
                <label className="block"><span className={labelCls}>License number</span>
                  <input className={inputCls} value={s.licenseNumber}
                    onChange={(e) => setStates(states.map((x, j) => (j === i ? { ...x, licenseNumber: e.target.value } : x)))} /></label>
                <label className="block"><span className={labelCls}>License expires</span>
                  <input type="date" className={inputCls} value={s.expiresAt}
                    onChange={(e) => setStates(states.map((x, j) => (j === i ? { ...x, expiresAt: e.target.value } : x)))} /></label>
                <div className="flex items-end">
                  <button className={ghostCls} onClick={() => setStates(states.filter((_, j) => j !== i))} disabled={states.length === 1}>Remove</button>
                </div>
              </div>
            ))}
          </div>
          <button className={`${ghostCls} mt-3`} onClick={() => setStates([...states, { state: "", licenseNumber: "", expiresAt: "" }])}>
            Add another state
          </button>
          <label className="mt-5 flex items-start gap-2 text-sm text-stone-800">
            <input type="checkbox" className="mt-0.5" checked={attested} onChange={(e) => setAttested(e.target.checked)} />
            <span>I attest that I&apos;m licensed in the states listed and that my answers about practicing
              virtual care in each state are true.</span>
          </label>
          <div className="mt-6 flex gap-3">
            <button className={ghostCls} onClick={() => setStep(1)}>Back</button>
            <button className={btnCls} onClick={() => setStep(3)}>Continue</button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="mt-8">
          <p className="text-sm leading-relaxed text-stone-700">
            Your rates, as you charge them. They&apos;re stored on your practice profile and shown where your
            services are presented. Leave any of them blank if you don&apos;t offer that service.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="block"><span className={labelCls}>Video consult ($)</span>
              <input type="number" min="0" className={inputCls} value={videoRate} onChange={(e) => setVideoRate(e.target.value)} /></label>
            <label className="block"><span className={labelCls}>Follow-up ($)</span>
              <input type="number" min="0" className={inputCls} value={followRate} onChange={(e) => setFollowRate(e.target.value)} /></label>
            <label className="block"><span className={labelCls}>In-person exam ($)</span>
              <input type="number" min="0" className={inputCls} value={examRate} onChange={(e) => setExamRate(e.target.value)} /></label>
          </div>
          <div className="mt-6 flex gap-3">
            <button className={ghostCls} onClick={() => setStep(2)}>Back</button>
            <button className={btnCls} disabled={submitting} onClick={() => void complete()}>
              {submitting ? "Finishing…" : "Finish — I'm in"}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
