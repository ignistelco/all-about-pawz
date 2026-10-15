"use client"

// Appeals — reads the seller's real seller_appeals rows and FILES new
// ones. Filing inserts into seller_appeals with status 'pending', which
// is the row the admin Trust & Safety appeals queue works; the team's
// decision is stamped back onto the same row and shows up here
// (data-graph F2). Nothing is kept in local state and discarded.

import { useState } from "react"
import { CheckCircle2, Info, Scale } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  fmtDate,
  field,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"
import { SELLER_APPEAL_TYPES, APPEAL_TYPE_LABELS } from "@/lib/trust-safety"

interface GovernanceData {
  violations: Record<string, unknown>[]
  appeals: Record<string, unknown>[]
}

export default function AppealsPage() {
  const { data, loading, error, reload } = useSellerApi<GovernanceData>("/api/seller/governance")
  const [violationId, setViolationId] = useState("")
  const [appealType, setAppealType] = useState("")
  const [reason, setReason] = useState("")
  const [evidence, setEvidence] = useState("")
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setNotice(null)
    setSubmitting(true)
    try {
      await sellerPost("/api/seller/governance/appeals", {
        violation_id: violationId,
        appeal_type: appealType,
        appeal_text: reason,
        evidence_urls: evidence
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      })
      setNotice({
        kind: "ok",
        text: "Appeal filed. It is now in the Trust & Safety queue — the decision will appear on this page.",
      })
      setReason("")
      setEvidence("")
      setViolationId("")
      setAppealType("")
      reload()
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to file appeal",
      })
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) return <SellerLoading label="Loading your appeals…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const appealedIds = new Set(
    data.appeals
      .filter((a) => ["pending", "under_review"].includes(String(a.status)))
      .map((a) => String(a.violation_id)),
  )
  const appealable = data.violations.filter((v) => !appealedIds.has(String(v.id)))
  const violationLabel = (id: unknown) => {
    const v = data.violations.find((x) => String(x.id) === String(id))
    return v ? String(v.violation_type || "Violation").replace(/_/g, " ") : "Violation"
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Appeals"
        description="Contest a violation decision. Appeals are reviewed by the Trust & Safety team."
      />

      <SellerTable
        rows={data.appeals}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={Scale}
              title="No appeals filed"
              description="You haven't appealed any violations. Appeals you file — and the team's decision on each — will appear here."
            />
          </div>
        }
        columns={[
          { header: "Violation", cell: (a) => <span className="font-medium capitalize">{violationLabel(a.violation_id)}</span> },
          {
            header: "Type",
            cell: (a) => {
              const t = String(a.appeal_type || "")
              const label = (APPEAL_TYPE_LABELS as Record<string, string>)[t]
              return <span className="text-muted-foreground">{label || (t ? t.replace(/_/g, " ") : "—")}</span>
            },
          },
          { header: "Status", cell: (a) => <StatusPill value={a.status} /> },
          { header: "Your appeal", cell: (a) => <span className="text-muted-foreground">{field(a, "appeal_text")}</span> },
          { header: "Decision", cell: (a) => <span className="text-muted-foreground">{field(a, "decision")}</span> },
          { header: "Filed", cell: (a) => fmtDate(a.created_at) },
          { header: "Decided", cell: (a) => fmtDate(a.decided_at) },
        ]}
      />

      <div className="mx-auto max-w-2xl">
        <h2 className="mb-4 text-lg font-semibold">File a new appeal</h2>
        {notice && (
          <div
            className={`mb-4 flex items-start gap-2 rounded-md border p-3 text-sm ${
              notice.kind === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
            }`}
          >
            {notice.kind === "ok" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}
        {appealable.length === 0 ? (
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={Scale}
              title="Nothing to appeal right now"
              description={
                data.violations.length === 0
                  ? "You have no violations on record, so there is nothing to appeal. If a violation is issued, you'll be able to contest it here."
                  : "Every violation on your record already has an appeal on file. Decisions appear in the table above."
              }
            />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border bg-card p-6">
            <div>
              <label htmlFor="appeal-violation" className="mb-1 block text-sm font-medium">
                Violation being appealed
              </label>
              <select
                id="appeal-violation"
                value={violationId}
                onChange={(e) => setViolationId(e.target.value)}
                required
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              >
                <option value="" disabled>
                  Choose a violation…
                </option>
                {appealable.map((v) => (
                  <option key={String(v.id)} value={String(v.id)}>
                    {String(v.violation_type || "Violation").replace(/_/g, " ")} — {fmtDate(v.created_at)} (
                    {String(v.status || "")})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="appeal-type" className="mb-1 block text-sm font-medium">
                Appeal type
              </label>
              <select
                id="appeal-type"
                value={appealType}
                onChange={(e) => setAppealType(e.target.value)}
                required
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              >
                <option value="" disabled>
                  Choose an appeal type…
                </option>
                {SELLER_APPEAL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {APPEAL_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                Your appeal joins the matching Trust &amp; Safety queue for its type.
              </p>
            </div>
            <div>
              <label htmlFor="appeal-reason" className="mb-1 block text-sm font-medium">
                Reason for appeal
              </label>
              <textarea
                id="appeal-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                rows={5}
                placeholder="Explain why you believe the decision should be reconsidered…"
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
              />
            </div>
            <div>
              <label htmlFor="appeal-evidence" className="mb-1 block text-sm font-medium">
                Evidence links <span className="text-muted-foreground">(optional, one per line)</span>
              </label>
              <textarea
                id="appeal-evidence"
                value={evidence}
                onChange={(e) => setEvidence(e.target.value)}
                rows={2}
                placeholder="https://…"
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {submitting ? "Filing…" : "Submit appeal"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
