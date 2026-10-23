"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { CheckCircle2, FileCheck2, Upload } from "lucide-react"
import { WizardShell, type WizardStepDef } from "./groomer-wizard-shell"

// ============================================================================
// Grooming partner 10-step wizard (Crew D). Replaces the flat form on
// /partners/grooming per the 2026-10-14 program-wide standard: shared
// core packet (entity, tax ID, government ID, resale certificate) +
// groomer documents (certifications, insurance); franchise applicants
// add financials + territory documents at step 5.
//
// Server-side draft: every step saves to grooming_partner_applications
// via /api/partner-applications/grooming/draft*; the resume token lives
// in localStorage so an applicant can leave and return. Documents ride
// the partner document pipeline (partner_application_documents).
// ============================================================================

export const GROOMER_STEPS: WizardStepDef[] = [
  { n: 1, title: "Overview & partner type", blurb: "Leads only, or a full franchise" },
  { n: 2, title: "Business & entity details" },
  { n: 3, title: "Contact, location & service area", blurb: "Including the zip codes you serve" },
  { n: 4, title: "Identity & tax packet", blurb: "Tax ID, government ID, resale certificate" },
  { n: 5, title: "Certifications", blurb: "Franchise applicants add financials & territory" },
  { n: 6, title: "Insurance", blurb: "Liability insurance" },
  { n: 7, title: "Services & capacity" },
  { n: 8, title: "Bank & payout setup", blurb: "Last 4 digits only" },
  { n: 9, title: "Policy acceptance" },
  { n: 10, title: "Service states & submit", blurb: "Declare where you'll serve" },
]

type Data = Record<string, Record<string, string | boolean>>
interface Doc { id: string; docType: string; filename: string; step: number }

const LS_KEY = "aapawz-groomer-wizard-draft"
const inputCls =
  "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-green-700 focus:outline-none"

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-stone-800">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-stone-500">{hint}</span> : null}
    </label>
  )
}

export function GroomerWizard() {
  const [draftId, setDraftId] = useState<string | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [current, setCurrent] = useState(1)
  const [data, setData] = useState<Data>({})
  const [docs, setDocs] = useState<Doc[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [booted, setBooted] = useState(false)
  const partnerType = (data["1"]?.partnerType as string) || "lead_only"
  const bootRef = useRef(false)

  const persist = useCallback((id: string, tok: string) => {
    try { localStorage.setItem(LS_KEY, JSON.stringify({ id, token: tok })) } catch {}
  }, [])

  useEffect(() => {
    if (bootRef.current) return
    bootRef.current = true
    ;(async () => {
      let saved: { id: string; token: string } | null = null
      try {
        const raw = localStorage.getItem(LS_KEY)
        if (raw) saved = JSON.parse(raw)
      } catch {}
      if (saved) {
        const res = await fetch(
          `/api/partner-applications/grooming/draft?id=${encodeURIComponent(saved.id)}&token=${encodeURIComponent(saved.token)}`,
        ).catch(() => {
          setError('Could not restore your saved application. Please check your connection and reload.');
          return null;
        })
        if (res?.ok) {
          const body = await res.json()
          if (body.status === "draft") {
            setDraftId(body.id)
            setToken(saved.token)
            setCurrent(Math.min(Math.max(body.currentStep ?? 1, 1), 10))
            setData(body.steps ?? {})
            setDocs(body.documents ?? [])
          } else {
            setSubmitted(true)
            try { localStorage.removeItem(LS_KEY) } catch {}
          }
        }
      }
      setBooted(true)
    })()
  }, [])

  const ensureDraft = useCallback(async (): Promise<{ id: string; token: string } | null> => {
    if (draftId && token) return { id: draftId, token }
    const res = await fetch("/api/partner-applications/grooming/draft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partnerType }),
    }).catch(() => null)
    if (!res?.ok) {
      const body = await res?.json().catch(() => null)
      setError(body?.error || "Could not start your application. Please try again.")
      return null
    }
    const body = await res.json()
    setDraftId(body.id)
    setToken(body.resumeToken)
    persist(body.id, body.resumeToken)
    return { id: body.id, token: body.resumeToken }
  }, [draftId, token, partnerType, persist])

  const set = (step: number, name: string, value: string | boolean) =>
    setData((d) => ({ ...d, [String(step)]: { ...(d[String(step)] ?? {}), [name]: value } }))
  const get = (step: number, name: string) => (data[String(step)]?.[name] as string) ?? ""

  async function saveAndGo(step: number, next: number) {
    setError(null)
    setSaving(true)
    try {
      const d = await ensureDraft()
      if (!d) return
      const res = await fetch("/api/partner-applications/grooming/draft/step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: d.id, token: d.token, step, payload: data[String(step)] ?? {} }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        setError(body?.error || "Could not save this step. Please try again.")
        return
      }
      setCurrent(next)
    } finally {
      setSaving(false)
    }
  }

  async function submit() {
    setError(null)
    setSaving(true)
    try {
      const d = await ensureDraft()
      if (!d) return
      const res = await fetch("/api/partner-applications/grooming/draft/finalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: d.id, token: d.token, payload: data["10"] ?? {} }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        setError(body?.error || "Could not submit right now. Please try again.")
        return
      }
      setSubmitted(true)
      try { localStorage.removeItem(LS_KEY) } catch {}
    } finally {
      setSaving(false)
    }
  }

  async function upload(step: number, docType: string, file: File) {
    setError(null)
    const d = await ensureDraft()
    if (!d) return
    const form = new FormData()
    form.set("id", d.id)
    form.set("token", d.token)
    form.set("step", String(step))
    form.set("docType", docType)
    form.set("file", file)
    setSaving(true)
    try {
      const res = await fetch("/api/partner-applications/grooming/draft/document", { method: "POST", body: form })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        setError(body?.error || "Upload failed. Please try again.")
        return
      }
      setDocs((prev) => [...prev, body.document])
    } finally {
      setSaving(false)
    }
  }

  if (!booted) return <p className="text-sm text-stone-500">Loading your application…</p>

  if (submitted) {
    return (
      <div className="rounded-xl border border-green-200 bg-green-50 p-8 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-green-700" aria-hidden="true" />
        <h3 className="mt-3 text-xl font-extrabold text-stone-950">Application submitted</h3>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-stone-700">
          Thanks — your application is with our partnerships team for review. We&apos;ll reach
          out by email within 2–3 business days.
        </p>
      </div>
    )
  }

  const docsFor = (docType: string) => docs.filter((d) => d.docType === docType)

  const UploadBox = ({ step, docType, label, required }: { step: number; docType: string; label: string; required?: boolean }) => (
    <div className="rounded-lg border border-dashed border-stone-300 bg-stone-50 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold text-stone-800">
          {label} {required ? <span className="text-red-700">*</span> : <span className="font-normal text-stone-500">(optional)</span>}
        </p>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-stone-700">
          <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Upload
          <input
            type="file"
            className="sr-only"
            accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void upload(step, docType, f)
              e.target.value = ""
            }}
          />
        </label>
      </div>
      {docsFor(docType).map((d) => (
        <p key={d.id} className="mt-2 flex items-center gap-1.5 text-xs font-medium text-green-800">
          <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" /> {d.filename}
        </p>
      ))}
    </div>
  )

  const Nav = ({ step, nextLabel = "Save & continue", onNext }: { step: number; nextLabel?: string; onNext?: () => void }) => (
    <div className="mt-6 flex items-center justify-between gap-3">
      <button
        type="button"
        disabled={step === 1 || saving}
        onClick={() => setCurrent(Math.max(1, step - 1))}
        className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-bold text-stone-700 disabled:opacity-40"
      >
        Back
      </button>
      <button
        type="button"
        disabled={saving}
        onClick={() => (onNext ? onNext() : void saveAndGo(step, Math.min(10, step + 1)))}
        className="rounded-lg bg-green-800 px-5 py-2 text-sm font-bold text-white hover:bg-green-900 disabled:opacity-50"
      >
        {nextLabel}
      </button>
    </div>
  )

  return (
    <WizardShell steps={GROOMER_STEPS} current={current} onStep={setCurrent} saving={saving} error={error}>
      {current === 1 && (
        <div>
          <h3 className="text-lg font-extrabold text-stone-950">How would you like to partner?</h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {(
              [
                { v: "lead_only", t: "Lead-only partner", b: "Get grooming leads for the zip codes you serve. Stay fully independent — no franchise commitment." },
                { v: "franchise", t: "Franchise partner", b: "Own a full All About Pawz franchise — your own admin portal, CRM, booking and accounting, with the brand behind you." },
              ] as const
            ).map((o) => (
              <button
                key={o.v}
                type="button"
                onClick={() => set(1, "partnerType", o.v)}
                className={`rounded-xl border p-4 text-left ${partnerType === o.v ? "border-green-800 bg-green-50" : "border-stone-200 bg-white"}`}
                aria-pressed={partnerType === o.v}
              >
                <span className="block font-bold text-stone-950">{o.t}</span>
                <span className="mt-1 block text-sm leading-relaxed text-stone-600">{o.b}</span>
              </button>
            ))}
          </div>
          <p className="mt-4 text-sm leading-relaxed text-stone-600">
            The application takes about ten minutes across ten short steps. Your progress is
            saved on this device as you go, and you can leave and come back.
          </p>
          <Nav step={1} nextLabel="Start application" />
        </div>
      )}

      {current === 2 && (
        <div className="space-y-4">
          <h3 className="text-lg font-extrabold text-stone-950">Business &amp; entity details</h3>
          <Field label="Business name *">
            <input className={inputCls} value={get(2, "businessName")} onChange={(e) => set(2, "businessName", e.target.value)} placeholder="Pawfect Cuts Salon" />
          </Field>
          <Field label="Entity type *">
            <select className={inputCls} value={get(2, "entityType")} onChange={(e) => set(2, "entityType", e.target.value)}>
              <option value="">Select…</option>
              <option value="sole_proprietor">Sole proprietor</option>
              <option value="llc">LLC</option>
              <option value="s_corp">S corporation</option>
              <option value="c_corp">C corporation</option>
              <option value="partnership">Partnership</option>
            </select>
          </Field>
          <Field label="Doing business as (if different)">
            <input className={inputCls} value={get(2, "dba")} onChange={(e) => set(2, "dba", e.target.value)} />
          </Field>
          <Field label="Business website">
            <input className={inputCls} value={get(2, "website")} onChange={(e) => set(2, "website", e.target.value)} placeholder="https://" />
          </Field>
          <Field label="Year established">
            <input className={inputCls} value={get(2, "yearEstablished")} onChange={(e) => set(2, "yearEstablished", e.target.value)} placeholder="2019" />
          </Field>
          <Nav step={2} />
        </div>
      )}

      {current === 3 && (
        <div className="space-y-4">
          <h3 className="text-lg font-extrabold text-stone-950">Contact, location &amp; service area</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Contact name *"><input className={inputCls} value={get(3, "contactName")} onChange={(e) => set(3, "contactName", e.target.value)} placeholder="Jordan Smith" /></Field>
            <Field label="Email *"><input type="email" className={inputCls} value={get(3, "email")} onChange={(e) => set(3, "email", e.target.value)} placeholder="you@salon.com" /></Field>
            <Field label="Phone"><input type="tel" className={inputCls} value={get(3, "phone")} onChange={(e) => set(3, "phone", e.target.value)} placeholder="(901) 555-0123" /></Field>
            <Field label="Address"><input className={inputCls} value={get(3, "address")} onChange={(e) => set(3, "address", e.target.value)} placeholder="123 Main St" /></Field>
            <Field label="City"><input className={inputCls} value={get(3, "city")} onChange={(e) => set(3, "city", e.target.value)} placeholder="Memphis" /></Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="State"><input className={inputCls} value={get(3, "state")} onChange={(e) => set(3, "state", e.target.value)} placeholder="TN" /></Field>
              <Field label="ZIP"><input className={inputCls} value={get(3, "zip")} onChange={(e) => set(3, "zip", e.target.value)} placeholder="38103" /></Field>
            </div>
          </div>
          <Field label="Zip codes served *" hint="Comma-separated — leads are routed to you by these zip codes.">
            <input className={inputCls} value={get(3, "zipCodesServed")} onChange={(e) => set(3, "zipCodesServed", e.target.value)} placeholder="38103, 38104, 38111" />
          </Field>
          <Nav step={3} />
        </div>
      )}

      {current === 4 && (
        <div className="space-y-4">
          <h3 className="text-lg font-extrabold text-stone-950">Identity &amp; tax packet</h3>
          <p className="text-sm leading-relaxed text-stone-600">
            The standard verification packet every partner completes. We record only the last 4
            digits of your tax ID here — the documents themselves are stored securely with your
            application.
          </p>
          <Field label="Tax ID (EIN or SSN) — last 4 digits *">
            <input className={inputCls} maxLength={4} inputMode="numeric" value={get(4, "taxIdLast4")} onChange={(e) => set(4, "taxIdLast4", e.target.value.replace(/\D/g, ""))} placeholder="1234" />
          </Field>
          <UploadBox step={4} docType="tax_id" label="Tax ID document (e.g. EIN letter or W-9)" required />
          <UploadBox step={4} docType="government_id" label="Government-issued photo ID" required />
          <UploadBox step={4} docType="resale_certificate" label="Resale / sales-tax certificate" />
          <Nav step={4} />
        </div>
      )}

      {current === 5 && (
        <div className="space-y-4">
          <h3 className="text-lg font-extrabold text-stone-950">Certifications</h3>
          <Field label="Certifications held" hint="e.g. certified professional groomer, pet first aid — list what you hold, then upload the documents below.">
            <textarea className={inputCls} rows={3} value={get(5, "certificationsSummary")} onChange={(e) => set(5, "certificationsSummary", e.target.value)} />
          </Field>
          <UploadBox step={5} docType="groomer_certification" label="Groomer certification document" />
          {partnerType === "franchise" && (
            <>
              <p className="pt-2 text-sm font-semibold text-stone-800">Franchise applicants also provide:</p>
              <UploadBox step={5} docType="financials" label="Financial statements / proof of funds" required />
              <UploadBox step={5} docType="territory" label="Territory documents (proposed territory, existing locations)" required />
            </>
          )}
          <Nav step={5} />
        </div>
      )}

      {current === 6 && (
        <div className="space-y-4">
          <h3 className="text-lg font-extrabold text-stone-950">Insurance</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Liability insurance provider"><input className={inputCls} value={get(6, "insuranceProvider")} onChange={(e) => set(6, "insuranceProvider", e.target.value)} /></Field>
            <Field label="Policy number"><input className={inputCls} value={get(6, "insurancePolicyNumber")} onChange={(e) => set(6, "insurancePolicyNumber", e.target.value)} /></Field>
            <Field label="Policy expires"><input type="date" className={inputCls} value={get(6, "insuranceExpires")} onChange={(e) => set(6, "insuranceExpires", e.target.value)} /></Field>
          </div>
          <UploadBox step={6} docType="insurance_certificate" label="Certificate of liability insurance" required />
          <Nav step={6} />
        </div>
      )}

      {current === 7 && (
        <div className="space-y-4">
          <h3 className="text-lg font-extrabold text-stone-950">Services &amp; capacity</h3>
          <Field label="Services offered *" hint="Baths, full grooms, de-shedding, nail trims, specialty cuts…">
            <textarea className={inputCls} rows={4} value={get(7, "servicesOffered")} onChange={(e) => set(7, "servicesOffered", e.target.value)} />
          </Field>
          <Field label="Capacity & availability" hint="Dogs per day, days open, mobile or salon-based — anything that helps us route the right leads.">
            <textarea className={inputCls} rows={3} value={get(7, "capacityNotes")} onChange={(e) => set(7, "capacityNotes", e.target.value)} />
          </Field>
          <Nav step={7} />
        </div>
      )}

      {current === 8 && (
        <div className="space-y-4">
          <h3 className="text-lg font-extrabold text-stone-950">Bank &amp; payout setup</h3>
          <p className="text-sm leading-relaxed text-stone-600">
            Partner payouts are issued through our secure payments partner. We record only the
            last 4 digits here — you&apos;ll complete the full, secure payout verification after
            your application is approved. Never enter a full account number on this page.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bank name *"><input className={inputCls} value={get(8, "bankName")} onChange={(e) => set(8, "bankName", e.target.value)} /></Field>
            <Field label="Account — last 4 digits *"><input className={inputCls} maxLength={4} inputMode="numeric" value={get(8, "bankAccountLast4")} onChange={(e) => set(8, "bankAccountLast4", e.target.value.replace(/\D/g, ""))} placeholder="6789" /></Field>
            <Field label="Routing — last 4 digits"><input className={inputCls} maxLength={4} inputMode="numeric" value={get(8, "bankRoutingLast4")} onChange={(e) => set(8, "bankRoutingLast4", e.target.value.replace(/\D/g, ""))} /></Field>
          </div>
          <Nav step={8} />
        </div>
      )}

      {current === 9 && (
        <div className="space-y-4">
          <h3 className="text-lg font-extrabold text-stone-950">Policy acceptance</h3>
          <p className="text-sm leading-relaxed text-stone-600">
            Partners agree to the platform&apos;s partner policies: service quality and safety
            standards, honest scheduling and pricing, animal welfare requirements, and the
            lead/franchise terms for your partner type. The full policy texts are provided with
            your review outcome and again in your partner portal.
          </p>
          <label className="flex items-start gap-3 rounded-lg border border-stone-200 bg-stone-50 px-4 py-3">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4"
              checked={data["9"]?.acceptPolicies === true}
              onChange={(e) => set(9, "acceptPolicies", e.target.checked)}
            />
            <span className="text-sm leading-relaxed text-stone-800">
              I accept the All About Pawz partner policies on behalf of my business. *
            </span>
          </label>
          <Nav step={9} />
        </div>
      )}

      {current === 10 && (
        <div className="space-y-4">
          <h3 className="text-lg font-extrabold text-stone-950">Service states &amp; submit</h3>
          <p className="text-sm leading-relaxed text-stone-600">
            Declare the state(s) where you will provide services. Your placement is recorded
            with your application — grooming services are not gated by state, and declaring a
            state never blocks your application.
          </p>
          <Field label="Service state(s) *" hint="Comma-separated state codes, e.g. TN, MS, AR.">
            <input className={inputCls} value={get(10, "serviceStates")} onChange={(e) => set(10, "serviceStates", e.target.value.toUpperCase())} placeholder="TN" />
          </Field>
          <Field label="Anything else we should know?">
            <textarea className={inputCls} rows={3} value={get(10, "notes")} onChange={(e) => set(10, "notes", e.target.value)} />
          </Field>
          <Nav step={10} nextLabel="Submit application" onNext={() => void submit()} />
        </div>
      )}
    </WizardShell>
  )
}
