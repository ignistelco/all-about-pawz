'use client'

// Pause operations — vacation mode is an operational change the
// platform team applies to the seller's account (there is no
// self-serve pause flag in the seller schema, and the previous version
// stored a fake toggle in localStorage). This page shows the account's
// real status and files the pause/resume request as a Seller Support
// ticket with the requested dates — the team confirms through the
// ticket when it's applied.

import { useState } from "react"
import Link from "next/link"
import { ArrowLeft, CheckCircle2, Info, Palmtree } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, sellerPost, useSellerApi } from "@/components/pawz/seller/SellerData"
import type { SellerShellData } from "@/lib/sellers/nav"

export default function PauseOperationsPage() {
  const shell = useSellerApi<SellerShellData>("/api/seller/shell")
  const [start, setStart] = useState("")
  const [end, setEnd] = useState("")
  const [note, setNote] = useState("")
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [sending, setSending] = useState(false)

  const invalidRange = Boolean(start && end && end < start)
  const status = String(shell.data?.seller?.status || "")

  async function submit(action: "pause" | "resume") {
    setSending(true)
    setNotice(null)
    try {
      const res = (await sellerPost("/api/seller/support", {
        category: "seller_support",
        subject:
          action === "pause"
            ? `Pause operations request — ${start || "ASAP"} to ${end || "open-ended"}`
            : "Resume operations request",
        body:
          action === "pause"
            ? `Please pause operations (vacation mode) for my shop from ${start || "as soon as possible"} to ${end || "open-ended"}. ${note}`.trim()
            : `Please resume operations for my shop. ${note}`.trim(),
      })) as { ticketRef?: string }
      setNotice({
        kind: "ok",
        text: `Request sent${res.ticketRef ? ` (ticket ${res.ticketRef})` : ""}. The platform team will confirm through Seller Support when it's applied.`,
      })
      setNote("")
    } catch (e) {
      setNotice({ kind: "err", text: e instanceof Error ? e.message : "Failed to send request" })
    } finally {
      setSending(false)
    }
  }

  if (shell.loading) return <SellerLoading label="Loading your account status…" />

  return (
    <div>
      <Link
        href="/seller/orders/inbox"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to orders
      </Link>
      <SellerPageHeader
        title="Pause operations"
        description="Request vacation mode to pause new order fulfillment while you're away."
      />

      <div className="max-w-xl space-y-4">
        <div className="flex items-center gap-3 rounded-xl border bg-card p-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
            <Palmtree className="h-5 w-5 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium">Account status: <span className="capitalize">{status || "—"}</span></p>
            <p className="text-sm text-muted-foreground">
              {status === "suspended"
                ? "Your account is currently suspended — see Governance for the record."
                : "Your shop is operating under its account status. Pausing is applied by the platform team on request."}
            </p>
          </div>
        </div>

        {notice && (
          <div
            className={`flex items-start gap-2 rounded-md border p-3 text-sm ${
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

        <div className="rounded-xl border bg-card p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Away from</span>
              <input
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Back on</span>
              <input
                type="date"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>
          </div>
          {invalidRange && (
            <p className="mt-3 text-sm text-destructive">The return date must be after the away date.</p>
          )}
          <label className="mt-4 block">
            <span className="mb-1 block text-sm font-medium">Note for the team (optional)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              placeholder="Anything they should know — pending orders, a contact while you're away…"
            />
          </label>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              onClick={() => submit("pause")}
              disabled={invalidRange || sending}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {sending ? "Sending…" : "Request pause"}
            </button>
            <button
              onClick={() => submit("resume")}
              disabled={sending}
              className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
            >
              Request resume
            </button>
          </div>
          <p className="mt-6 border-t pt-4 text-xs text-muted-foreground">
            Requests go to the platform team as a Seller Support ticket — pausing listings and
            checkout is applied on their side so it holds across every device and session, and
            they confirm on the ticket when it takes effect.
          </p>
        </div>
      </div>
    </div>
  )
}
