"use client"

import { useState } from "react"
import type { OptOutField, OptOutFormConfig, OptOutReviewRow } from "@/lib/opt-out/config"

// The Opt-Out & Request Center form island — Jaizon's request-center
// form files (2026-10-21) rendered from the shared config in
// lib/opt-out/config.ts: his four-step single-page wizard (request
// type → details → context/evidence → review), wired to
// POST /api/opt-out, which files the request as a real Support Desk
// ticket. On a 201 the card swaps to the received panel carrying the
// desk's ticket reference; errors render inline from the API.

function initialValues(config: OptOutFormConfig): Record<string, string> {
  const v: Record<string, string> = {}
  for (const f of [...config.step2Fields, ...config.step3Fields]) {
    v[f.key] = f.kind === "select" && f.options?.length ? f.options[0] : ""
  }
  return v
}

function reviewValue(
  row: OptOutReviewRow,
  config: OptOutFormConfig,
  choice: string,
  values: Record<string, string>,
): string {
  if (row.choice) {
    return config.choices.find((c) => c.value === choice)?.title || row.fallback
  }
  if (row.field) {
    const raw = (values[row.field] || "").trim()
    if (!raw) return row.fallback
    if (row.format === "urlCount") {
      const n = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).length
      return `${n} listing URL${n === 1 ? "" : "s"} supplied`
    }
    if (row.whenSet) return row.whenSet
    return raw
  }
  return row.fallback
}

export function OptOutForm({ config }: { config: OptOutFormConfig }) {
  const [choice, setChoice] = useState(config.choices[0]?.value ?? "")
  const [values, setValues] = useState<Record<string, string>>(() => initialValues(config))
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle")
  const [error, setError] = useState("")
  const [ticketRef, setTicketRef] = useState<string | null>(null)
  const [confirmationSent, setConfirmationSent] = useState(false)

  const email = (values[config.emailKey] || "").trim()

  function setField(key: string, value: string) {
    setValues((v) => ({ ...v, [key]: value }))
  }

  function renderField(f: OptOutField) {
    const id = `${config.type}-${f.key}`
    // The marketing Preference scope select mirrors the step-01 radio
    // choice — same three options in his design, one state.
    const mirrored = f.mirrorChoice
      ? config.choices.find((c) => c.value === choice)?.title || ""
      : null
    const value = mirrored ?? values[f.key] ?? ""
    const onChange = (next: string) => {
      if (f.mirrorChoice) {
        const match = config.choices.find((c) => c.title === next)
        if (match) setChoice(match.value)
      } else {
        setField(f.key, next)
      }
    }
    return (
      <div key={f.key} className={f.full ? "field full" : "field"}>
        <label className="field-label" htmlFor={id}>
          {f.label}
        </label>
        {f.kind === "select" ? (
          <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
            {(f.options || []).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        ) : f.kind === "textarea" ? (
          <textarea
            id={id}
            required={!f.optional}
            placeholder={f.placeholder}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        ) : (
          <input
            id={id}
            type={f.kind}
            required={!f.optional}
            placeholder={f.placeholder}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
        {f.help && <div className="help">{f.help}</div>}
      </div>
    )
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (state === "busy") return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Please enter a valid email address.")
      setState("error")
      return
    }
    setState("busy")
    setError("")
    const fields: Record<string, string> = {}
    for (const f of [...config.step2Fields, ...config.step3Fields]) {
      if (f.mirrorChoice) continue
      fields[f.key] = (values[f.key] || "").trim()
    }
    try {
      const r = await fetch("/api/opt-out", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: config.type, choice, fields }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok || !data?.ok) {
        setError(data?.error || "Could not file your request right now. Please try again.")
        setState("error")
        return
      }
      setTicketRef(data?.ticketRef || null)
      setConfirmationSent(data?.confirmation === "sent")
      setState("done")
    } catch {
      setError("Could not file your request right now. Please try again.")
      setState("error")
    }
  }

  const steps = ["Request type", "Details", config.step3Label, "Review"]

  return (
    <section className="wizard-shell" id="wizard">
      <div className="wizard">
        <div className="progress">
          {steps.map((label, i) => (
            <div key={label} className={i === 0 ? "progress-step active" : "progress-step"}>
              <span className="num">{String(i + 1).padStart(2, "0")}</span>
              <strong>{label}</strong>
            </div>
          ))}
        </div>
        <div className="form-card">
          {state === "done" ? (
            <>
              <div className="form-head">
                <div>
                  <div className="eyebrow">Request filed</div>
                  <h2>Request received.</h2>
                  <p>
                    Your {config.label.toLowerCase()} request is with the All About Pawz team for
                    review.
                  </p>
                </div>
                <div className="required">Filed</div>
              </div>
              <div className="review">
                <div className="review-row">
                  <strong>Request</strong>
                  <span>{config.label}</span>
                </div>
                {ticketRef && (
                  <div className="review-row">
                    <strong>Reference</strong>
                    <span className="ticket-ref">{ticketRef}</span>
                  </div>
                )}
                <div className="review-row">
                  <strong>Contact</strong>
                  <span>{email}</span>
                </div>
              </div>
              <div className="note">
                {confirmationSent
                  ? `A confirmation email is on its way to ${email}. Quote your reference if you write in about this request.`
                  : "We'll reply by email. Quote your reference if you write in about this request."}
              </div>
              <div className="actions">
                <a className="btn btn-secondary" href="/opt-out">
                  ← Back to request types
                </a>
              </div>
            </>
          ) : (
            <form onSubmit={submit} noValidate={false}>
              <div className="form-head">
                <div>
                  <div className="eyebrow">Step 01</div>
                  <h2>{config.step1Heading}</h2>
                  <p>{config.step1Blurb}</p>
                </div>
                <div className="required">Step 1 of 4</div>
              </div>
              <div className="choice-grid">
                {config.choices.map((c) => {
                  const id = `${config.type}-choice-${c.value}`
                  return (
                    <div key={c.value} className="choice">
                      <input
                        type="radio"
                        id={id}
                        name={`${config.type}-request-type`}
                        checked={choice === c.value}
                        onChange={() => setChoice(c.value)}
                      />
                      <label htmlFor={id}>
                        <div className="choice-kicker">{c.kicker}</div>
                        <h3>{c.title}</h3>
                        <p>{c.blurb}</p>
                      </label>
                    </div>
                  )
                })}
              </div>
              <hr className="section-rule" />
              <div className="form-head">
                <div>
                  <div className="eyebrow">Step 02</div>
                  <h2>{config.step2Heading}</h2>
                  <p>{config.step2Blurb}</p>
                </div>
                <div className="required">Step 2 of 4</div>
              </div>
              <div className="field-grid">{config.step2Fields.map(renderField)}</div>
              <hr className="section-rule" />
              <div className="form-head">
                <div>
                  <div className="eyebrow">Step 03</div>
                  <h2>{config.step3Heading}</h2>
                  <p>{config.step3Blurb}</p>
                </div>
                <div className="required">Step 3 of 4</div>
              </div>
              <div className="note">{config.step3Note}</div>
              <div className="field-grid">{config.step3Fields.map(renderField)}</div>
              <hr className="section-rule" />
              <div className="form-head">
                <div>
                  <div className="eyebrow">Step 04</div>
                  <h2>Review</h2>
                  <p>Check the request details before sending it to the appropriate All About Pawz team.</p>
                </div>
                <div className="required">Step 4 of 4</div>
              </div>
              <div className="review">
                {config.reviewRows.map((row) => (
                  <div key={row.label} className="review-row">
                    <strong>{row.label}</strong>
                    <span>{reviewValue(row, config, choice, values)}</span>
                  </div>
                ))}
              </div>
              {config.step4Note && <div className="note">{config.step4Note}</div>}
              {state === "error" && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <div className="actions">
                <a className="btn btn-secondary" href="/opt-out">
                  ← Back to request types
                </a>
                <button className="btn btn-primary" type="submit" disabled={state === "busy"}>
                  {state === "busy" ? "Submitting…" : "Submit request ↗"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  )
}
