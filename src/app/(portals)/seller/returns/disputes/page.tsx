'use client'

// Disputes — chargebacks and payment disputes on the seller's orders
// (seller_disputes). The seller's job here is to RESPOND with evidence:
// the form appends an evidence link to the case's evidence_urls and
// records the seller's note via PATCH /api/seller/returns
// (kind:"dispute"); a case waiting on the seller moves to
// 'evidence_submitted'. The response is then FORWARDED to the Stripe
// dispute itself when the case's order carries one (the API resolves
// order → payment intent → charge → dispute and submits the evidence);
// the outcome is recorded on the case as a 'stripe_submission' entry
// and reported back here. seller_disputes carries no amount column —
// the table shows the dispute type instead of a fabricated figure.

import { useState } from "react"
import { Loader2, ShieldAlert } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useReturnsData, field, formatDate, isOpenDispute } from "../_components/useReturnsData"

export default function DisputesPage() {
  const { data, loading, error, reload } = useReturnsData()
  const [openId, setOpenId] = useState<string | null>(null)
  const [evidenceUrl, setEvidenceUrl] = useState("")
  const [notes, setNotes] = useState("")
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const respond = async (id: string) => {
    setBusy(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/returns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "dispute",
          id,
          evidence_url: evidenceUrl.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Your response didn't go through — please try again.")
      const fwd = d.stripe_forward as { status?: string; detail?: string } | undefined
      setNotice(
        fwd?.detail
          ? `Response recorded. ${fwd.detail}`
          : "Response recorded — your evidence is on the case.",
      )
      setOpenId(null)
      setEvidenceUrl("")
      setNotes("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Your response didn't go through — please try again.")
    } finally {
      setBusy(false)
    }
  }

  const inputCls = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"

  return (
    <div>
      <SellerPageHeader
        title="Disputes"
        description="Chargebacks and payment disputes filed against your orders. Respond with evidence: for a Stripe chargeback it is submitted to Stripe itself; for a platform-side case it is kept on the case record."
      />
      {notice && <p className="mb-4 rounded-lg bg-muted px-4 py-2 text-sm">{notice}</p>}
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load disputes: {error}</p>
      ) : data.disputes.length === 0 ? (
        <SellerEmptyState
          icon={ShieldAlert}
          title="No disputes"
          description="No chargebacks or payment disputes have been filed against your orders."
        />
      ) : (
        <div className="space-y-3">
          {data.disputes.map((d: any, i: number) => {
            const id = field(d, "id")
            const evidence = Array.isArray(d.evidence_urls) ? d.evidence_urls : []
            const expanded = openId === id
            return (
              <div key={id + i} className="rounded-xl border bg-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">
                      Dispute #{id.slice(0, 8)}
                      <span className="ml-2 text-sm font-normal capitalize text-muted-foreground">
                        {field(d, "dispute_type").replace(/_/g, " ")}
                      </span>
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Order #{field(d, "order_id", "orderId").slice(0, 8)} · Filed {formatDate(d.created_at)} ·{" "}
                      <span className="capitalize">{field(d, "status").replace(/_/g, " ")}</span>
                    </p>
                    {d.notes ? <p className="mt-2 text-sm">{String(d.notes)}</p> : null}
                    {evidence.length > 0 && (
                      <ul className="mt-2 space-y-1 text-sm">
                        {evidence.map((e: any, j: number) => {
                          if (e?.type === "stripe_submission") {
                            return (
                              <li key={j} className="text-muted-foreground">
                                {e.status === "submitted"
                                  ? `Evidence submitted to Stripe${e.stripe_dispute_id ? ` (dispute ${String(e.stripe_dispute_id)})` : ""}`
                                  : e.status === "failed"
                                    ? "Forwarding to Stripe failed — the platform team has the case"
                                    : "No Stripe chargeback on this order — evidence held on the case"}
                                {e.at ? ` · ${formatDate(e.at)}` : ""}
                              </li>
                            )
                          }
                          const url = typeof e === "string" ? e : e?.url
                          return url ? (
                            <li key={j}>
                              <a href={String(url)} target="_blank" rel="noreferrer" className="underline">
                                Evidence {j + 1}
                              </a>
                              {e?.added_by ? <span className="text-muted-foreground"> · added by {String(e.added_by)}</span> : null}
                            </li>
                          ) : null
                        })}
                      </ul>
                    )}
                  </div>
                  {isOpenDispute(d) && (
                    <button
                      onClick={() => { setOpenId(expanded ? null : id); setEvidenceUrl(""); setNotes("") }}
                      className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"
                    >
                      {expanded ? "Close" : "Respond with evidence"}
                    </button>
                  )}
                </div>
                {expanded && (
                  <div className="mt-4 space-y-3 border-t pt-4">
                    <label className="block">
                      <span className="mb-1 block text-sm font-medium">Evidence link</span>
                      <input value={evidenceUrl} onChange={(e) => setEvidenceUrl(e.target.value)} placeholder="https://… (tracking page, invoice, delivery photo)" className={inputCls} />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-sm font-medium">Your note for the case</span>
                      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={inputCls} placeholder="What happened with this order, and what the evidence shows…" />
                    </label>
                    <button
                      onClick={() => respond(id)}
                      disabled={busy || (!evidenceUrl.trim() && !notes.trim())}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                      {busy && <Loader2 className="h-4 w-4 animate-spin" />} Submit response
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
