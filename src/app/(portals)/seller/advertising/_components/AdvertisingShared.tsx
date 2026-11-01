'use client'

// Shared pieces for the §15 advertising surfaces: the payload types for
// /api/seller/advertising + /campaigns, the create-campaign form (used
// by Campaigns §15.7 and, preset to sem, by SEM §15.5), and the campaign
// table with status actions (used by Manage §15.3 and Campaigns §15.7).
// All data is the seller's real campaign record — no invented metrics.

import { useState } from "react"
import { SellerTable, field, fmtCents, fmtDate, sellerPost, sellerSend, useSellerApi } from "@/components/pawz/seller/SellerData"

export type Campaign = Record<string, unknown> & {
  id: string
  name?: string
  campaign_type?: string
  status?: string
  budget_cents?: number
  spent_cents?: number
}

export type AdvertisingData = {
  capability: Record<string, unknown> | null
  canAdvertise: boolean
  enrollment: Record<string, unknown> | null
  campaigns: Campaign[]
  rewards: Record<string, unknown>[]
}

export type CampaignsData = {
  campaigns: Campaign[]
  canAdvertise: boolean
  capability: Record<string, unknown> | null
}

type CatalogData = { listings: Record<string, unknown>[] }

const inputCls = "w-full rounded-lg border bg-background px-3 py-2 text-sm"
const labelCls = "block text-sm font-medium"

export function CampaignCreateForm({
  presetType,
  onCreated,
}: {
  presetType?: "sponsored" | "sem" | "flash"
  onCreated: () => void
}) {
  const catalog = useSellerApi<CatalogData>("/api/seller/catalog")
  const [name, setName] = useState("")
  const [type, setType] = useState(presetType ?? "sponsored")
  const [budget, setBudget] = useState("")
  const [listingId, setListingId] = useState("")
  const [startsAt, setStartsAt] = useState("")
  const [endsAt, setEndsAt] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      const dollars = budget.trim() === "" ? 0 : Number(budget)
      if (!Number.isFinite(dollars) || dollars < 0) throw new Error("Budget must be a non-negative dollar amount")
      await sellerPost("/api/seller/advertising/campaigns", {
        name: name.trim(),
        campaign_type: type,
        budget_cents: Math.round(dollars * 100),
        listing_id: listingId || undefined,
        starts_at: startsAt ? new Date(`${startsAt}T00:00:00`).toISOString() : undefined,
        ends_at: endsAt ? new Date(`${endsAt}T00:00:00`).toISOString() : undefined,
      })
      setDone("Campaign created as a draft. Activate it from the campaign list when you're ready.")
      setName("")
      setBudget("")
      setListingId("")
      setStartsAt("")
      setEndsAt("")
      onCreated()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create campaign")
    } finally {
      setBusy(false)
    }
  }

  const listings = catalog.data?.listings ?? []

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border bg-card p-5">
      <h3 className="font-semibold">Create campaign</h3>
      {error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      {done && <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700">{done}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelCls}>
          Campaign name
          <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Autumn sponsored placement" />
        </label>
        <label className={labelCls}>
          Type
          <select value={type} onChange={(e) => setType(e.target.value as typeof type)} className={inputCls} disabled={!!presetType}>
            <option value="sponsored">Sponsored</option>
            <option value="sem">SEM (sponsored placement)</option>
            <option value="flash">Flash</option>
          </select>
        </label>
        <label className={labelCls}>
          Budget ($)
          <input type="number" min="0" step="0.01" value={budget} onChange={(e) => setBudget(e.target.value)} className={inputCls} placeholder="0.00" />
        </label>
        <label className={labelCls}>
          Listing (optional)
          <select value={listingId} onChange={(e) => setListingId(e.target.value)} className={inputCls}>
            <option value="">No specific listing</option>
            {listings.map((l) => (
              <option key={String(l.id)} value={String(l.id)}>
                {field(l, "title", "name", "sku") === "—" ? String(l.id) : field(l, "title", "name", "sku")}
              </option>
            ))}
          </select>
          {!catalog.loading && listings.length === 0 && (
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              No governed listings on your record yet — a campaign can still be created without one.
            </span>
          )}
        </label>
        <label className={labelCls}>
          Starts (optional)
          <input type="date" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className={inputCls} />
        </label>
        <label className={labelCls}>
          Ends (optional)
          <input type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className={inputCls} />
        </label>
      </div>
      <button type="submit" disabled={busy || !name.trim()} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
        {busy ? "Creating…" : "Create campaign (draft)"}
      </button>
    </form>
  )
}

export function CampaignTable({
  campaigns,
  onChanged,
  showActions = true,
}: {
  campaigns: Campaign[]
  onChanged?: () => void
  showActions?: boolean
}) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // §15.2 / N.3 — set the ad budget on an existing campaign. The PATCH
  // route has always accepted budget_cents; this is its control.
  const [budgetEditId, setBudgetEditId] = useState<string | null>(null)
  const [budgetDraft, setBudgetDraft] = useState("")

  async function act(c: Campaign, action: "activate" | "pause" | "end" | "delete") {
    setBusyId(c.id)
    setError(null)
    try {
      if (action === "delete") {
        await sellerSend("DELETE", "/api/seller/advertising/campaigns", { id: c.id })
      } else {
        const status = action === "activate" ? "active" : action === "pause" ? "paused" : "ended"
        await sellerSend("PATCH", "/api/seller/advertising/campaigns", { id: c.id, status })
      }
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed")
    } finally {
      setBusyId(null)
    }
  }

  async function saveBudget(c: Campaign) {
    const dollars = Number(budgetDraft)
    if (!Number.isFinite(dollars) || dollars < 0) {
      setError("Budget must be a non-negative dollar amount")
      return
    }
    setBusyId(c.id)
    setError(null)
    try {
      await sellerSend("PATCH", "/api/seller/advertising/campaigns", {
        id: c.id,
        budget_cents: Math.round(dollars * 100),
      })
      setBudgetEditId(null)
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to set budget")
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-3">
      {error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      <SellerTable
        columns={[
          { key: "name", label: "Campaign", render: (r) => field(r, "name") },
          { key: "campaign_type", label: "Type", render: (r) => (field(r, "campaign_type") || "—").replace(/_/g, " ") },
          { key: "status", label: "Status", render: (r) => field(r, "status") },
          { key: "budget", label: "Budget", render: (r) => fmtCents(r.budget_cents) },
          { key: "spent", label: "Spent", render: (r) => fmtCents(r.spent_cents) },
          { key: "starts_at", label: "Starts", render: (r) => fmtDate(r.starts_at) },
          { key: "ends_at", label: "Ends", render: (r) => fmtDate(r.ends_at) },
          ...(showActions
            ? [
                {
                  key: "actions",
                  label: "Actions",
                  render: (r: Record<string, unknown>) => {
                    const c = r as Campaign
                    const status = field(r, "status")
                    const busy = busyId === c.id
                    return (
                      <span className="flex flex-wrap gap-1">
                        {status !== "active" && status !== "ended" && (
                          <button disabled={busy} onClick={() => act(c, "activate")} className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50">Activate</button>
                        )}
                        {status === "active" && (
                          <button disabled={busy} onClick={() => act(c, "pause")} className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50">Pause</button>
                        )}
                        {status !== "ended" && (
                          <button disabled={busy} onClick={() => act(c, "end")} className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50">End</button>
                        )}
                        {status === "draft" && (
                          <button disabled={busy} onClick={() => act(c, "delete")} className="rounded border px-2 py-1 text-xs text-destructive hover:bg-muted disabled:opacity-50">Delete</button>
                        )}
                        {status !== "ended" && budgetEditId !== c.id && (
                          <button
                            disabled={busy}
                            onClick={() => { setBudgetEditId(c.id); setBudgetDraft(String((Number(c.budget_cents) || 0) / 100)) }}
                            className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
                          >
                            Set budget
                          </button>
                        )}
                        {budgetEditId === c.id && (
                          <span className="flex items-center gap-1">
                            <span className="text-xs text-muted-foreground">$</span>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={budgetDraft}
                              onChange={(e) => setBudgetDraft(e.target.value)}
                              className="w-24 rounded border bg-background px-2 py-1 text-xs"
                              aria-label="Campaign budget in dollars"
                            />
                            <button disabled={busy} onClick={() => saveBudget(c)} className="rounded bg-primary px-2 py-1 text-xs font-medium text-primary-foreground disabled:opacity-50">Save</button>
                            <button disabled={busy} onClick={() => setBudgetEditId(null)} className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50">Cancel</button>
                          </span>
                        )}
                      </span>
                    )
                  },
                },
              ]
            : []),
        ]}
        rows={campaigns}
        empty="No campaigns on your record yet."
      />
    </div>
  )
}
