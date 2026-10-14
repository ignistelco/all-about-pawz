"use client"

import { useState, type FormEvent } from "react"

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
}: Props) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<"idle" | "sending" | "ok" | "error">("idle")
  const [error, setError] = useState("")
  // A server-supplied result notice (e.g. the VCPR sign-up gate's
  // conversion message) replaces the static success copy when the
  // endpoint returns one; otherwise the props render exactly as before.
  const [serverNotice, setServerNotice] = useState<{ title: string; body: string } | null>(null)

  const set = (name: string, v: string) => setValues((p) => ({ ...p, [name]: v }))

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setStatus("sending")
    setError("")
    setServerNotice(null)
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...values, ...hidden }),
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
      {status === "error" && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={status === "sending"}
        className="inline-flex min-h-11 items-center justify-center rounded-full bg-orange-600 px-7 text-sm font-bold text-white transition-colors hover:bg-orange-700 disabled:opacity-60"
      >
        {status === "sending" ? "Submitting…" : submitLabel}
      </button>
    </form>
  )
}
