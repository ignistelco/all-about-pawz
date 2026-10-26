'use client'

// AdDestinations — the SEM leg (§15.5): the destinations a campaign's
// ads point to, stored as real rows (seller_ad_destinations) via
// /api/seller/advertising/destinations, with a CSV export of the same
// rows. There is no third-party ads-platform sync — the export is the
// handoff artifact, and this component says so. The campaign picker
// reads the seller door's campaigns, which are Ads v2 ad_campaigns
// rows — creates therefore send campaign_v2_id (20261166); the list
// below shows legacy destinations (from the old seller campaigns)
// and v2 ones together, flagged by the API's `engine` field.

import { useState } from "react"
import { Download, Link2, Plus, Trash2 } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, SellerTable, field, useSellerApi } from "@/components/pawz/seller/SellerData"

type Destination = Record<string, unknown> & { id: string }
type DestinationsData = { provisioned: boolean; destinations: Destination[] }
type Campaign = Record<string, unknown> & { id: string; name: string }
type CampaignsData = { provisioned: boolean; campaigns: Campaign[] }

export default function AdDestinations() {
  const { data, loading, error, reload } = useSellerApi<DestinationsData>("/api/seller/advertising/destinations")
  const campaignsApi = useSellerApi<CampaignsData>("/api/seller/advertising/campaigns")
  const [campaignId, setCampaignId] = useState("")
  const [url, setUrl] = useState("")
  const [headline, setHeadline] = useState("")
  const [description, setDescription] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const campaigns = campaignsApi.data?.campaigns ?? []

  async function create() {
    setBusy("create")
    setFormError(null)
    try {
      const r = await fetch("/api/seller/advertising/destinations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaign_v2_id: campaignId, destination_url: url.trim(), headline, description }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
      setUrl("")
      setHeadline("")
      setDescription("")
      reload()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Couldn't save the destination")
    } finally {
      setBusy(null)
    }
  }

  async function remove(id: string) {
    setBusy(id)
    setFormError(null)
    try {
      const r = await fetch(`/api/seller/advertising/destinations?id=${encodeURIComponent(id)}`, { method: "DELETE" })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
      reload()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Couldn't delete the destination")
    } finally {
      setBusy(null)
    }
  }

  if (loading) return <SellerLoading />
  if (error || !data) return <SellerLoadError message={error} />
  if (!data.provisioned) {
    return (
      <SellerEmptyState
        icon={Link2}
        title="Destination storage isn't provisioned yet"
        description="The platform migration that creates the ad-destination record hasn't been applied yet, so destinations can't be saved."
      />
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {data.destinations.length} destination{data.destinations.length === 1 ? "" : "s"} on your record. Destinations are
          stored records — export them as CSV to hand off to any ad channel you run; nothing syncs to an ads platform automatically.
        </p>
        {data.destinations.length > 0 && (
          <a
            href="/api/seller/advertising/destinations?format=csv"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted/40"
          >
            <Download className="h-4 w-4" /> Export CSV
          </a>
        )}
      </div>

      {formError && <p className="text-sm text-destructive">{formError}</p>}

      <div className="space-y-3 rounded-xl border bg-card p-5">
        <p className="font-semibold">Add a destination</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Campaign</span>
            <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className="w-full rounded-lg border bg-background px-3 py-2">
              <option value="">Choose a campaign…</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Destination URL</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} className="w-full rounded-lg border bg-background px-3 py-2" placeholder="https://…" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Headline (optional)</span>
            <input value={headline} onChange={(e) => setHeadline(e.target.value)} className="w-full rounded-lg border bg-background px-3 py-2" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Description (optional)</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-lg border bg-background px-3 py-2" />
          </label>
        </div>
        <button
          type="button"
          disabled={busy === "create" || !campaignId || !url.trim()}
          onClick={create}
          className="inline-flex items-center gap-1 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" /> {busy === "create" ? "Saving…" : "Save destination"}
        </button>
        {campaigns.length === 0 && (
          <p className="text-sm text-muted-foreground">Create a campaign first — a destination belongs to a campaign.</p>
        )}
      </div>

      {data.destinations.length === 0 ? (
        <SellerEmptyState
          icon={Link2}
          title="No destinations yet"
          description="Add the landing page a campaign's ads should point to. The record — campaign, URL, headline, description — is yours to export whenever you need it."
        />
      ) : (
        <SellerTable
          columns={[
            { key: "campaign_name", label: "Campaign", render: (r) => `${field(r, "campaign_name")}${r.engine === "legacy" ? " (legacy campaign)" : ""}` },
            { key: "destination_url", label: "Destination", render: (r) => field(r, "destination_url") },
            { key: "headline", label: "Headline", render: (r) => field(r, "headline") || "—" },
            { key: "campaign_status", label: "Campaign status", render: (r) => field(r, "campaign_status") },
            {
              key: "actions",
              label: "",
              render: (r: Destination) => (
                <button type="button" disabled={busy === r.id} onClick={() => remove(r.id)} className="inline-flex items-center gap-1 text-sm font-medium text-destructive hover:underline disabled:opacity-50">
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              ),
            },
          ]}
          rows={data.destinations}
          empty="No destinations yet"
        />
      )}
    </div>
  )
}
