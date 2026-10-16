'use client'

import { useEffect, useState } from "react"
import { Loader2, Plus, ScrollText, X } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useReturnsData, field, formatDate } from "../_components/useReturnsData"

const SECTIONS = [
  {
    key: "keep_it",
    match: ["keep_it"],
    title: "Keep It",
    desc: "Low-value items the customer keeps instead of shipping back — you refund without a return label.",
  },
  {
    key: "replacement",
    match: ["replacement"],
    title: "Replacement",
    desc: "Send a replacement item first, then accept the original back (or not at all).",
  },
  {
    key: "item_level",
    // Rules filed under the old 'exemption' type are item-level rules
    // too — they belong to this desk, not a hidden bucket.
    match: ["item_level", "exemption"],
    title: "Item-level rules",
    desc: "Rules for one specific listing — items that can't be returned (final sale, personalized, perishable, opened consumables) or with their own handling.",
  },
]

function RuleSection({ section, rules, onAdd, onToggle, onDelete, busyId }: {
  section: (typeof SECTIONS)[number]
  rules: any[]
  onAdd: (type: string) => void
  onToggle: (rule: any) => void
  onDelete: (rule: any) => void
  busyId: string | null
}) {
  const mine = rules.filter((r) =>
    section.match.includes(String(r.rule_type || r.type || "").toLowerCase()),
  )
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="font-semibold">{section.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{section.desc}</p>
        </div>
        {section.key !== "__other" && (
          <button
            onClick={() => onAdd(section.key)}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            <Plus className="h-4 w-4" /> Add rule
          </button>
        )}
      </div>
      <div className="mt-4">
        {mine.length === 0 ? (
          <p className="text-sm text-muted-foreground">No {section.title.toLowerCase()} rules yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {mine.map((r: any, i: number) => (
              <li key={field(r, "id") + i} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className={r.is_active === false ? "text-muted-foreground" : ""}>
                  <span className="font-medium">{field(r, "name", "title")}</span>
                  {r.is_active === false && <span className="ml-2 text-xs">(inactive)</span>}
                  {r.listing_id && <span className="block text-xs text-muted-foreground">Listing #{String(r.listing_id).slice(0, 8)}</span>}
                  {r.conditions?.max_amount != null && (
                    <span className="block text-xs text-muted-foreground">Up to ${Number(r.conditions.max_amount).toFixed(2)}</span>
                  )}
                  {r.conditions?.note && <span className="block text-xs text-muted-foreground">{String(r.conditions.note)}</span>}
                </span>
                <span className="flex shrink-0 gap-1.5">
                  <button
                    onClick={() => onToggle(r)}
                    disabled={busyId !== null}
                    className="rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
                  >
                    {busyId === field(r, "id") ? "Working…" : r.is_active === false ? "Activate" : "Deactivate"}
                  </button>
                  <button
                    onClick={() => onDelete(r)}
                    disabled={busyId !== null}
                    className="rounded-md border border-destructive/40 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-muted disabled:opacity-50"
                  >
                    Delete
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

export default function ReturnRulesPage() {
  const { data, loading, error, reload } = useReturnsData()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [addingType, setAddingType] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [listingId, setListingId] = useState("")
  const [maxAmount, setMaxAmount] = useState("")
  const [ruleNote, setRuleNote] = useState("")
  const [listings, setListings] = useState<{ id: string; title?: string | null; sku?: string | null }[]>([])
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  // F.9 exemption request state
  const [exReason, setExReason] = useState("")
  const [exListingId, setExListingId] = useState("")
  const [exSaving, setExSaving] = useState(false)

  // The seller's listings, for item-level rules and exemption requests.
  // Failure-isolated: without the list, the selects render empty and the
  // rule forms still work shop-wide.
  useEffect(() => {
    fetch("/api/seller/catalog", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setListings(Array.isArray(d.listings) ? d.listings : []))
      .catch(() => setListings([]))
  }, [])

  const save = async () => {
    if (!addingType || !name.trim()) return
    if (addingType === "item_level" && !listingId) {
      setNotice("An item-level rule needs its listing — pick the listing it applies to.")
      return
    }
    setSaving(true)
    setNotice(null)
    try {
      const conditions: Record<string, unknown> = {}
      if (addingType === "keep_it" && maxAmount.trim() !== "" && Number.isFinite(Number(maxAmount))) {
        conditions.max_amount = Number(maxAmount)
      }
      if (ruleNote.trim()) conditions.note = ruleNote.trim()
      const r = await fetch("/api/seller/returns/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rule_type: addingType,
          name: name.trim(),
          listing_id: listingId || undefined,
          conditions,
        }),
      })
      const d = await r.json()
      if (d.error) throw new Error(d.error)
      setNotice("Rule saved.")
      setAddingType(null)
      setName("")
      setListingId("")
      setMaxAmount("")
      setRuleNote("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to save rule")
    } finally {
      setSaving(false)
    }
  }

  const requestExemption = async () => {
    if (!exReason.trim()) return
    setExSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "exemption_request",
          reason: exReason.trim(),
          listing_id: exListingId || undefined,
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "The request didn't go through — please try again.")
      setNotice("Exemption requested — the platform team decides it, and the decision shows here.")
      setExReason("")
      setExListingId("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The request didn't go through — please try again.")
    } finally {
      setExSaving(false)
    }
  }

  const patchRule = async (rule: any, payload: Record<string, unknown>, okText: string) => {
    const id = field(rule, "id")
    setBusyId(id)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/returns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "rule", id, ...payload }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "That update didn't go through — please try again.")
      setNotice(okText)
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "That update didn't go through — please try again.")
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div>
      <SellerPageHeader
        title="Return rules"
        description="Automate how returns are handled for your shop."
      />

      {notice && (
        <p className="mb-4 rounded-md bg-muted px-4 py-2 text-sm text-muted-foreground">{notice}</p>
      )}

      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load rules: {error}</p>
      ) : (
        <div className="grid gap-4">
          {(() => {
            // Rules whose type isn't one of the three desks (e.g. a
            // 'general' rule created through the API) still belong to
            // the seller — show them under their own section rather
            // than hiding them.
            const known = new Set(SECTIONS.flatMap((x) => x.match))
            const others = data.rules.filter(
              (r: any) => !known.has(String(r.rule_type || r.type || "").toLowerCase()),
            )
            return others.length ? (
              <RuleSection
                section={{ key: "__other", match: ["__other"], title: "Other rules", desc: "Rules that don't belong to one of the desks above." }}
                rules={others.map((r: any) => ({ ...r, rule_type: "__other" }))}
                onAdd={setAddingType}
                onToggle={(r) => patchRule(r, { action: "toggle" }, "Rule updated.")}
                onDelete={(r) => patchRule(r, { action: "delete" }, "Rule deleted.")}
                busyId={busyId}
              />
            ) : null
          })()}
          {SECTIONS.map((s) => (
            <RuleSection
              key={s.key}
              section={s}
              rules={data.rules}
              onAdd={setAddingType}
              onToggle={(r) => patchRule(r, { action: "toggle" }, "Rule updated.")}
              onDelete={(r) => patchRule(r, { action: "delete" }, "Rule deleted.")}
              busyId={busyId}
            />
          ))}
        </div>
      )}

      {/* F.9 — request a return-policy exemption from the platform. The
          request is decided by the platform team (it files into the
          appeals store); its status and decision show here. */}
      {!loading && data && (
        <div className="mt-4 rounded-xl border bg-card p-5">
          <h2 className="font-semibold">Return policy exemptions</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Ask the platform to exempt a listing — or a kind of item — from the standard return policy
            (for example, live animals, custom-made, or perishable goods). The platform team decides;
            the exemption applies only once it's approved.
          </p>
          <div className="mt-4 grid gap-3">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Listing (optional)</span>
              <select
                value={exListingId}
                onChange={(e) => setExListingId(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">Shop-wide request — no specific listing</option>
                {listings.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title || `Listing ${String(l.id).slice(0, 8)}`}{l.sku ? ` · ${l.sku}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">What exemption, and why</span>
              <textarea
                value={exReason}
                onChange={(e) => setExReason(e.target.value)}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                placeholder="e.g. Live reptiles can't be re-shipped safely once delivered — asking to exempt them from the 30-day return window."
              />
            </label>
            <div>
              <button
                onClick={requestExemption}
                disabled={exSaving || !exReason.trim()}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {exSaving && <Loader2 className="h-4 w-4 animate-spin" />} Request exemption
              </button>
            </div>
          </div>
          {data.exemption_requests.length > 0 && (
            <ul className="mt-4 divide-y rounded-md border">
              {data.exemption_requests.map((x: any) => (
                <li key={String(x.id)} className="px-4 py-2.5 text-sm">
                  <span className="font-medium capitalize">{String(x.status || "pending").replace(/_/g, " ")}</span>
                  <span className="text-muted-foreground"> · requested {formatDate(x.created_at)}</span>
                  <span className="block text-muted-foreground">{String(x.appeal_text || "").slice(0, 240)}</span>
                  {x.decision && <span className="block">Decision: {String(x.decision)}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {addingType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-card p-6 shadow-lg">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">
                Add {SECTIONS.find((s) => s.key === addingType)?.title} rule
              </h2>
              <button onClick={() => setAddingType(null)} aria-label="Close">
                <X className="h-5 w-5 text-muted-foreground" />
              </button>
            </div>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Rule name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Keep items under $10"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>
            {addingType === "item_level" && (
              <label className="mt-3 block">
                <span className="mb-1 block text-sm font-medium">Listing this rule applies to</span>
                <select
                  value={listingId}
                  onChange={(e) => setListingId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">Choose a listing…</option>
                  {listings.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title || `Listing ${String(l.id).slice(0, 8)}`}{l.sku ? ` · ${l.sku}` : ""}
                    </option>
                  ))}
                </select>
                {listings.length === 0 && (
                  <span className="mt-1 block text-xs text-muted-foreground">No listings loaded — item-level rules need one of your listings.</span>
                )}
              </label>
            )}
            {addingType === "keep_it" && (
              <label className="mt-3 block">
                <span className="mb-1 block text-sm font-medium">Applies to items up to ($)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={maxAmount}
                  onChange={(e) => setMaxAmount(e.target.value)}
                  placeholder="e.g. 10.00"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </label>
            )}
            <label className="mt-3 block">
              <span className="mb-1 block text-sm font-medium">Details (optional)</span>
              <input
                value={ruleNote}
                onChange={(e) => setRuleNote(e.target.value)}
                placeholder="e.g. Final sale — no returns"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setAddingType(null)}
                className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
              >
                Cancel
              </button>
              <button
                onClick={save}
                disabled={saving || !name.trim() || (addingType === "item_level" && !listingId)}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save rule
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
