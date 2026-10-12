'use client'

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft, Palmtree } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { cn } from "@/lib/utils"

const STORAGE_KEY = "aapawz:seller:vacation-mode"

type VacationState = { enabled: boolean; start: string; end: string }

// Vacation / pause-operations mode. Stored on this device until the seller
// profile backend supports vacation settings — the page says so explicitly.
export default function PauseOperationsPage() {
  const [state, setState] = useState<VacationState>({ enabled: false, start: "", end: "" })
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) setState(JSON.parse(raw))
    } catch {
      // ignore
    }
  }, [])

  const save = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch {
      // ignore
    }
  }

  const invalidRange = state.start && state.end && state.end < state.start

  return (
    <div>
      <Link href="/seller/orders/inbox" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to orders
      </Link>
      <SellerPageHeader
        title="Pause operations"
        description="Turn on vacation mode to pause new order fulfillment while you're away."
      />

      <div className="max-w-xl rounded-xl border bg-card p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
              <Palmtree className="h-5 w-5 text-muted-foreground" />
            </div>
            <div>
              <p className="font-medium">Vacation mode</p>
              <p className="text-sm text-muted-foreground">
                {state.enabled ? "Your shop is paused." : "Your shop is active."}
              </p>
            </div>
          </div>
          <button
            role="switch"
            aria-checked={state.enabled}
            aria-label="Vacation mode"
            onClick={() => setState((s) => ({ ...s, enabled: !s.enabled }))}
            className={cn(
              "relative h-6 w-11 rounded-full transition-colors",
              state.enabled ? "bg-primary" : "bg-input"
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all",
                state.enabled ? "left-[22px]" : "left-0.5"
              )}
            />
          </button>
        </div>

        {state.enabled && (
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Away from</span>
              <input
                type="date"
                value={state.start}
                onChange={(e) => setState((s) => ({ ...s, start: e.target.value }))}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Back on</span>
              <input
                type="date"
                value={state.end}
                onChange={(e) => setState((s) => ({ ...s, end: e.target.value }))}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>
          </div>
        )}

        {invalidRange && (
          <p className="mt-3 text-sm text-destructive">The return date must be after the away date.</p>
        )}

        <div className="mt-6 flex items-center gap-3">
          <button
            onClick={save}
            disabled={!!invalidRange}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            Save changes
          </button>
          {saved && <span className="text-sm text-emerald-600">Saved.</span>}
        </div>

        <p className="mt-6 border-t pt-4 text-xs text-muted-foreground">
          Note: vacation settings are currently stored on this device only. Full backend sync
          (pausing listings and checkout across devices) will land with the seller-profile settings update.
        </p>
      </div>
    </div>
  )
}
