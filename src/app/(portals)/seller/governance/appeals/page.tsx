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
  const [uploads, setUploads] = useState<{ path: string; fileName: string }[]>([])
  const [uploading, setUploading] = useState(false)
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // M.5 — upload an evidence file (e.g. the invoice behind a dispute
  // or a fee appeal). The file lands in private storage via the
  // evidence route; its storage path joins evidence_urls on the
  // appeal row, exactly like a pasted link.
  async function uploadEvidence(file: File) {
    setUploading(true)
    setNotice(null)
    try {
      const form = new FormData()
      form.set("file", file)
      const res = await fetch("/api/seller/governance/appeals/evidence", { method: "POST", body: form })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || `Upload failed (${res.status})`)
      setUploads((prev) => [...prev, { path: String(json.path), fileName: String(json.fileName || file.name) }])
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Evidence upload failed" })
    } finally {
      setUploading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setNotice(null)
    setSubmitting(true)
    try {
      await sellerPost("/api/seller/governance/appeals", {
        ...(violationId ? { violation_id: violationId } : {}),
        appeal_type: appealType,
        appeal_text: reason,
        evidence_urls: [
          ...evidence
            .split(/[\s,]+/)
            .map((s) => s.trim())
            .filter(Boolean),
          ...uploads.map((u) => u.path),
        ],
      })
      setNotice({
        kind: "ok",
        text: "Appeal filed. It is now in the Trust & Safety queue — the decision will appear on this page.",
      })
      setReason("")
      setEvidence("")
      setUploads([])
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
      .filter((a) => ["pending", "under_review"].includes(String(a.status)) && a.violation_id)
      .map((a) => String(a.violation_id)),
  )
  const appealable = data.violations.filter((v) => !appealedIds.has(String(v.id)))
  const openAccountTypes = new Set(
    data.appeals
      .filter((a) => ["pending", "under_review"].includes(String(a.status)) && !a.violation_id)
      .map((a) => String(a.appeal_type)),
  )
  const violationLabel = (a: Record<string, unknown>) => {
    if (!a.violation_id) {
      const label = (APPEAL_TYPE_LABELS as Record<string, string>)[String(a.appeal_type || "")]
      return label ? `${label} (account-level)` : "Account-level appeal"
    }
    const v = data.violations.find((x) => String(x.id) === String(a.violation_id))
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
          { header: "Subject", cell: (a) => <span className="font-medium capitalize">{violationLabel(a)}</span> },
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
          <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border bg-card p-6">
            <div>
              <label htmlFor="appeal-violation" className="mb-1 block text-sm font-medium">
                What this appeal is about
              </label>
              <select
                id="appeal-violation"
                value={violationId}
                onChange={(e) => setViolationId(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              >
                <option value="">
                  My account — suspension, reinstatement, de-escalation, or a dispute decision (no specific violation)
                </option>
                {appealable.map((v) => (
                  <option key={String(v.id)} value={String(v.id)}>
                    Violation: {String(v.violation_type || "Violation").replace(/_/g, " ")} — {fmtDate(v.created_at)} (
                    {String(v.status || "")})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                {appealable.length === 0 && data.violations.length > 0
                  ? "Every violation on your record already has an appeal on file — account-level appeals remain open below."
                  : "Violation appeals attach to the violation; account-level appeals (suspension, reinstatement, de-escalation, dispute decisions) file against your account."}
              </p>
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
            <div>
              <label htmlFor="appeal-evidence-file" className="mb-1 block text-sm font-medium">
                Upload evidence — invoice, receipt, or record <span className="text-muted-foreground">(optional)</span>
              </label>
              <input
                id="appeal-evidence-file"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.txt,.csv"
                disabled={uploading}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void uploadEvidence(f)
                  e.target.value = ""
                }}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {uploading
                  ? "Uploading…"
                  : "PDF, PNG/JPG, Word, CSV, or text, up to 10 MB. The uploaded file is attached to your appeal as evidence."}
              </p>
              {uploads.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm">
                  {uploads.map((u) => (
                    <li key={u.path} className="flex items-center justify-between gap-2 rounded-md bg-muted px-3 py-1.5">
                      <span className="truncate">{u.fileName}</span>
                      <button
                        type="button"
                        onClick={() => setUploads((prev) => prev.filter((x) => x.path !== u.path))}
                        className="shrink-0 text-xs font-medium text-destructive hover:underline"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {!violationId && appealType && openAccountTypes.has(appealType) && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                You already have an account-level appeal of this type pending — its decision will appear in the table above.
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || uploading}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {submitting ? "Filing…" : "Submit appeal"}
              </button>
            </div>
          </form>
      </div>
    </div>
  )
}
