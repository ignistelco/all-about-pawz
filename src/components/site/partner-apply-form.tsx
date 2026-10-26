"use client"

import { useState, type FormEvent } from "react"
import {
  VCPR_ATTESTATION_TEXT,
  VCPR_ATTESTATION_VERSION,
  type VcprAttestation,
} from "@/lib/telemed/shared"

export type PartnerApplyField = {
  name: string
  label: string
  type?: "text" | "email" | "tel"
  multiline?: boolean
  required?: boolean
  placeholder?: string
}

type Props = {
  id?: string
  endpoint: string
  fields: PartnerApplyField[]
  /** Extra key/value pairs merged into the POST body (e.g. partner_type). */
  hidden?: Record<string, string>
  submitLabel?: string
  successTitle: string
  successBody: string
  /**
   * VCPR attestation (Sunny's ruling, 2026-10-16): when true, the form
   * collects the vet's own attestation — per recorded state (license
   * state, plus the practice state when different) whether that state
   * permits a VCPR to be established through virtual care — and posts
   * it as `vcprAttestations`. The API requires it for telemedicine
   * applications; there is no default answer.
   */
  vcprAttestation?: boolean
}

/**
 * Generic partner-application form. Posts JSON to the given endpoint,
 * validates required fields with the browser, and shows an honest
 * success/error state — never a mocked confirmation.
 */
export function PartnerApplyForm({
  id,
  endpoint,
  fields,
  hidden = {},
  submitLabel = "Submit application",
  successTitle,
  successBody,
  vcprAttestation = false,
}: Props) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<"idle" | "sending" | "ok" | "error">("idle")
  const [error, setError] = useState("")
  // A server-supplied result notice (e.g. the VCPR sign-up gate's
  // conversion message) replaces the static success copy when the
  // endpoint returns one; otherwise the props render exactly as before.
  const [serverNotice, setServerNotice] = useState<{ title: string; body: string } | null>(null)
  // VCPR attestation state: per-state choice (true = the state permits
  // virtual-care VCPR, false = it does not) + the agreement checkbox.
  const [attestChoices, setAttestChoices] = useState<Record<string, boolean>>({})
  const [attestAgreed, setAttestAgreed] = useState(false)

  const set = (name: string, v: string) => setValues((p) => ({ ...p, [name]: v }))

  // The states the attestation covers: the license state first, then
  // the practice state when it differs. Only clean 2-letter codes.
  const attestStates: string[] = []
  for (const raw of [values.licenseState, values.state]) {
    const code = (raw ?? "").trim().toUpperCase()
    if (/^[A-Z]{2}$/.test(code) && !attestStates.includes(code)) attestStates.push(code)
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError("")
    setServerNotice(null)

    let vcprAttestations: VcprAttestation[] | undefined
    if (vcprAttestation) {
      if (!attestStates.length) {
        setError("Enter your license state (2-letter code) so the virtual-care attestation can name it.")
        setStatus("error")
        return
      }
      if (attestStates.some((s) => typeof attestChoices[s] !== "boolean")) {
        setError("Please answer the virtual-care attestation for each state listed.")
        setStatus("error")
        return
      }
      if (!attestAgreed) {
        setError("Please check the attestation box to submit your telemedicine application.")
        setStatus("error")
        return
      }
      vcprAttestations = attestStates.map((s) => ({
        state: s,
        virtual_care_permitted: attestChoices[s],
      }))
    }

    setStatus("sending")
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...values,
          ...hidden,
          ...(vcprAttestations
            ? {
                vcprAttestations,
                vcprAttestedByName: values.contactName ?? "",
                vcprAttestationVersion: VCPR_ATTESTATION_VERSION,
              }
            : {}),
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || "Submission failed. Please try again.")
      if (typeof data?.resultTitle === "string" && typeof data?.resultBody === "string") {
        setServerNotice({ title: data.resultTitle, body: data.resultBody })
      }
      setStatus("ok")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed. Please try again.")
      setStatus("error")
    }
  }

  if (status === "ok") {
    return (
      <div id={id} className="rounded-lg border border-green-700/30 bg-green-50 p-5" role="status">
        <p className="text-sm font-extrabold text-stone-950">{serverNotice?.title ?? successTitle}</p>
        <p className="mt-1 text-sm text-stone-700">{serverNotice?.body ?? successBody}</p>
      </div>
    )
  }

  const inputClass =
    "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-orange-600 focus:outline-none"

  return (
    <form id={id} onSubmit={onSubmit} className="space-y-3">
      {fields.map((f) => (
        <label key={f.name} className="block">
          <span className="mb-1 block text-xs font-bold text-stone-800">
            {f.label}
            {f.required ? " *" : ""}
          </span>
          {f.multiline ? (
            <textarea
              name={f.name}
              rows={2}
              required={f.required}
              placeholder={f.placeholder}
              value={values[f.name] ?? ""}
              onChange={(e) => set(f.name, e.target.value)}
              className={inputClass}
            />
          ) : (
            <input
              type={f.type ?? "text"}
              name={f.name}
              required={f.required}
              placeholder={f.placeholder}
              value={values[f.name] ?? ""}
              onChange={(e) => set(f.name, e.target.value)}
              className={inputClass}
            />
          )}
        </label>
      ))}
      {vcprAttestation && (
        <fieldset className="space-y-3 rounded-md border border-stone-300 bg-stone-50 p-4">
          <legend className="px-1 text-xs font-bold text-stone-800">
            Virtual-care attestation *
          </legend>
          <p className="text-sm leading-relaxed text-stone-700">{VCPR_ATTESTATION_TEXT}</p>
          {attestStates.length === 0 && (
            <p className="text-sm text-stone-600">
              Enter your license state above and this section will ask about it by name.
            </p>
          )}
          {attestStates.map((s) => (
            <div key={s} className="space-y-1.5">
              <p className="text-sm font-bold text-stone-900">
                In {s}, may a VCPR be established through virtual care?
              </p>
              <label className="flex items-start gap-2 text-sm text-stone-800">
                <input
                  type="radio"
                  name={`vcpr-${id ?? "form"}-${s}`}
                  checked={attestChoices[s] === true}
                  onChange={() => setAttestChoices((p) => ({ ...p, [s]: true }))}
                  className="mt-0.5"
                />
                <span>
                  <strong>Yes</strong> — {s} permits a VCPR to be established through
                  virtual care.
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-stone-800">
                <input
                  type="radio"
                  name={`vcpr-${id ?? "form"}-${s}`}
                  checked={attestChoices[s] === false}
                  onChange={() => setAttestChoices((p) => ({ ...p, [s]: false }))}
                  className="mt-0.5"
                />
                <span>
                  <strong>No</strong> — {s} requires an in-person examination first. (You
                  can still join as a referral partner and join the telemedicine
                  waitlist.)
                </span>
              </label>
            </div>
          ))}
          <label className="flex items-start gap-2 text-sm text-stone-800">
            <input
              type="checkbox"
              checked={attestAgreed}
              onChange={(e) => setAttestAgreed(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I attest to the answers above, given as the veterinarian named on this
              application.
            </span>
          </label>
        </fieldset>
      )}
      {status === "error" && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={status === "sending"}
        className="inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-7 text-sm font-bold transition-colors disabled:opacity-60"
      >
        {status === "sending" ? "Submitting…" : submitLabel}
      </button>
    </form>
  )
}
