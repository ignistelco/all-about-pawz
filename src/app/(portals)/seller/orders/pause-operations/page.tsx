'use client'

// Pause operations (E.8) — vacation mode is a real seller-level flag
// (sellers.operations_paused, migration 20261132), not a support
// request: setting it here takes effect immediately, and the orders
// APIs honor it — acknowledge, ship, and label purchases are refused
// while paused, and every orders surface shows the paused banner.
// Cancelling an order and updating tracking on shipped orders stay
// available so a buyer is never trapped by the pause.

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft, CheckCircle2, Info, Palmtree, Play } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading } from "@/components/pawz/seller/SellerData"

type PauseState = {
  paused: boolean
  from: string | null
  to: string | null
  note: string | null
  paused_at: string | null
}

export default function PauseOperationsPage() {
  const [state, setState] = useState<PauseState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [start, setStart] = useState("")
  const [end, setEnd] = useState("")
  const [note, setNote] = useState("")
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => {
    fetch("/api/seller/orders/pause", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error)
        setState(d)
        setStart(d.from || "")
        setEnd(d.to || "")
        setNote(d.note || "")
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : "Couldn't load your pause status"))
  }, [])

  useEffect(load, [load])

  const invalidRange = Boolean(start && end && end < start)

  async function submit(action: "pause" | "resume") {
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/orders/pause", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "pause"
            ? { action, from: start || undefined, to: end || undefined, note: note.trim() || undefined }
            : { action },
        ),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "That change didn't go through — please try again.")
      setState(d)
      setNotice({
        kind: "ok",
        text:
          action === "pause"
            ? "Operations are now paused. Acknowledging, shipping, and label purchases are on hold until you resume."
            : "Operations resumed — you can acknowledge and ship orders again.",
      })
    } catch (e) {
      setNotice({ kind: "err", text: e instanceof Error ? e.message : "That change didn't go through" })
    } finally {
      setSaving(false)
    }
  }

  if (loadError) {
    return (
      <div className="rounded-xl border bg-card p-8 text-center">
        <p className="text-sm font-medium text-destructive">Couldn't load your pause status</p>
        <p className="mt-1 text-sm text-muted-foreground">{loadError}</p>
      </div>
    )
  }
  if (!state) return <SellerLoading label="Loading your operations status…" />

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
        description="Vacation mode: pause new fulfillment while you're away. Takes effect immediately."
      />

      <div className="max-w-xl space-y-4">
        <div className="flex items-center gap-3 rounded-xl border bg-card p-6">
          <div className={`flex h-10 w-10 items-center justify-center rounded-full ${state.paused ? "bg-amber-100 dark:bg-amber-900/30" : "bg-muted"}`}>
            <Palmtree className={`h-5 w-5 ${state.paused ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground"}`} />
          </div>
          <div>
            <p className="font-medium">
              Operations:{" "}
              <span className={state.paused ? "text-amber-700 dark:text-amber-300" : ""}>
                {state.paused ? "Paused" : "Running"}
              </span>
            </p>
            <p className="text-sm text-muted-foreground">
              {state.paused
                ? `Paused${state.from ? ` from ${state.from}` : ""}${state.to ? ` until ${state.to}` : ""}. Acknowledge, ship, and label purchases are on hold; cancelling and tracking updates still work.`
                : "Your shop is fulfilling orders normally."}
            </p>
            {state.paused && state.note && (
              <p className="mt-1 text-sm text-muted-foreground">Note: {state.note}</p>
            )}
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
            <span className="mb-1 block text-sm font-medium">Note (optional)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              placeholder="Anything to remember about this pause — pending orders, a contact while you're away…"
            />
          </label>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {state.paused ? (
              <>
                <button
                  onClick={() => submit("resume")}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  <Play className="h-4 w-4" /> {saving ? "Working…" : "Resume operations"}
                </button>
                <button
                  onClick={() => submit("pause")}
                  disabled={invalidRange || saving}
                  className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
                >
                  Update pause window
                </button>
              </>
            ) : (
              <button
                onClick={() => submit("pause")}
                disabled={invalidRange || saving}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                <Palmtree className="h-4 w-4" /> {saving ? "Working…" : "Pause operations"}
              </button>
            )}
          </div>
          <p className="mt-6 border-t pt-4 text-xs text-muted-foreground">
            Pausing applies to your whole shop at once and holds across every device and session.
            Orders already placed stay visible; new acknowledging, shipping, and label purchases
            wait until you resume.
          </p>
        </div>
      </div>
    </div>
  )
}
