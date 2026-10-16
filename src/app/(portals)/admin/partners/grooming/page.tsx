"use client"

import { useCallback, useEffect, useState } from "react"
import { Dog, FileText, Inbox } from "lucide-react"

// ============================================================================
// Admin · Grooming partner applications (Crew D). The review desk for the
// 10-step groomer wizard: queue on the left, the full application step by
// step with its documents on the right, and the activation actions.
// Activation provisions franchise partners exactly like franchise signup
// (child tenant + location + portal owner + module grants); lead-only
// partners are simply marked active. Data: /api/admin/partners/grooming.
// ============================================================================

type Any = Record<string, any>

const STEP_TITLES: Record<string, string> = {
  "1": "1 · Overview & partner type",
  "2": "2 · Business & entity details",
  "3": "3 · Contact, location & service area",
  "4": "4 · Identity & tax packet",
  "5": "5 · Certifications",
  "6": "6 · Insurance",
  "7": "7 · Services & capacity",
  "8": "8 · Bank & payout setup",
  "9": "9 · Policy acceptance",
  "10": "10 · Service states & submit",
}

function StepData({ payload }: { payload: Any }) {
  const entries = Object.entries(payload ?? {}).filter(([, v]) => v !== "" && v != null)
  if (!entries.length) return <p className="text-[13px] text-muted-foreground">No data recorded for this step.</p>
  return (
    <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
      {entries.map(([k, v]) => (
        <div key={k} className="flex gap-2 text-[13px]">
          <dt className="shrink-0 font-medium text-muted-foreground">{k}</dt>
          <dd className="font-medium">{typeof v === "boolean" ? (v ? "Yes" : "No") : String(v)}</dd>
        </div>
      ))}
    </dl>
  )
}

export default function AdminGroomingPartnersPage() {
  const [apps, setApps] = useState<Any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<Any | null>(null)
  const [acting, setActing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [reason, setReason] = useState("")

  const loadQueue = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/admin/partners/grooming")
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error || "Failed to load")
      setApps(body.applications ?? [])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/admin/partners/grooming/${id}`)
    const body = await res.json().catch(() => null)
    if (res.ok) setDetail(body)
  }, [])

  useEffect(() => { void loadQueue() }, [loadQueue])
  useEffect(() => { if (selectedId) void loadDetail(selectedId) }, [selectedId, loadDetail])

  async function act(action: string) {
    if (!selectedId) return
    setActing(true)
    setNotice(null)
    try {
      const res = await fetch(`/api/admin/partners/grooming/${selectedId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error || "Action failed")
      setNotice(
        action === "activate"
          ? body.mode === "franchise"
            ? `Activated — franchise tenant ${body.tenantId} provisioned (slug ${body.slug}).`
            : "Activated — partner marked active for lead routing."
          : `Done — application is now "${body.status}".`,
      )
      await loadQueue()
      await loadDetail(selectedId)
    } catch (e) {
      setNotice((e as Error).message)
    } finally {
      setActing(false)
    }
  }

  const app = detail?.application as Any | undefined
  const steps = (app?.wizard_steps ?? {}) as Any
  const documents = (detail?.documents ?? []) as Any[]

  return (
    <div className="mx-auto w-full max-w-[1200px] px-5 py-8">
      <h1 className="flex items-center gap-2 text-2xl font-bold">
        <Dog className="size-6" aria-hidden="true" /> Grooming partner applications
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Review each wizard application step by step, open its documents, then activate.
        Franchise activations provision the partner&apos;s tenant, location, portal owner and
        module grants; lead-only activations mark the partner active for lead routing.
      </p>

      {error ? <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
      {notice ? <p className="mt-4 rounded-lg border border-border bg-card px-4 py-3 text-sm font-medium">{notice}</p> : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[340px_1fr]">
        <section className="rounded-xl border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">
            Queue <span className="font-normal text-muted-foreground">({apps.length})</span>
          </h2>
          {loading ? (
            <p className="px-4 py-4 text-sm text-muted-foreground">Loading…</p>
          ) : apps.length === 0 ? (
            <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground">
              <Inbox className="size-4" aria-hidden="true" /> No grooming applications yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {apps.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(a.id)}
                    className={`w-full px-4 py-3 text-left ${selectedId === a.id ? "bg-muted" : ""}`}
                  >
                    <span className="block text-sm font-semibold">{a.business_name || "(unnamed draft)"}</span>
                    <span className="block text-xs text-muted-foreground">
                      {a.partner_type} · {a.status} · {a.contact_name} · {a.email}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-w-0 rounded-xl border border-border bg-card px-5 py-4">
          {!app ? (
            <p className="text-sm text-muted-foreground">Select an application to review it step by step.</p>
          ) : (
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold">{app.business_name}</h2>
                <p className="text-xs text-muted-foreground">
                  {app.partner_type} · status <strong>{app.status}</strong>
                  {app.submitted_at ? ` · submitted ${String(app.submitted_at).slice(0, 10)}` : ""}
                  {app.activated_tenant_id ? ` · tenant ${app.activated_tenant_id}` : ""}
                </p>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {app.contact_name} · {app.email}
                {app.phone ? ` · ${app.phone}` : ""}
                {app.service_states ? ` · serves ${app.service_states}` : ""}
                {app.tax_id_last4 ? ` · tax ID …${app.tax_id_last4}` : ""}
                {app.bank_account_last4 ? ` · payout account …${app.bank_account_last4} at ${app.bank_name ?? ""}` : ""}
                {app.policies_accepted_at ? ` · policies accepted ${String(app.policies_accepted_at).slice(0, 10)}` : ""}
              </p>

              <div className="mt-5 space-y-4">
                {Object.keys(STEP_TITLES).map((n) => (
                  <div key={n} className="rounded-lg border border-border px-4 py-3">
                    <h3 className="mb-2 text-[13px] font-semibold">{STEP_TITLES[n]}</h3>
                    <StepData payload={steps[n]} />
                  </div>
                ))}
              </div>

              <h3 className="mt-6 mb-2 flex items-center gap-1.5 text-sm font-semibold">
                <FileText className="size-4" aria-hidden="true" /> Documents ({documents.length})
              </h3>
              {documents.length === 0 ? (
                <p className="text-sm text-muted-foreground">No documents were uploaded with this application.</p>
              ) : (
                <ul className="space-y-1.5">
                  {documents.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium">step {d.step} · {d.docType}</span>
                      <span className="font-medium">{d.filename}</span>
                      {d.downloadUrl ? (
                        <a className="text-xs font-medium underline underline-offset-2" href={d.downloadUrl} target="_blank" rel="noreferrer">
                          Open (link expires in 15 min)
                        </a>
                      ) : (
                        <span className="text-xs text-muted-foreground">download unavailable</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {(app.status === "submitted" || app.status === "in_review") && (
                <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-border pt-4">
                  {app.status === "submitted" && (
                    <button type="button" disabled={acting} onClick={() => void act("begin_review")} className="rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50">
                      Begin review
                    </button>
                  )}
                  <button type="button" disabled={acting} onClick={() => void act("activate")} className="rounded-lg bg-green-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                    Activate partner
                  </button>
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Rejection reason"
                    className="min-w-[180px] flex-1 rounded-lg border border-border px-3 py-2 text-sm"
                  />
                  <button type="button" disabled={acting} onClick={() => void act("reject")} className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50">
                    Reject
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
