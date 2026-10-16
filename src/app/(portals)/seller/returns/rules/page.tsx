'use client'

import { useState } from "react"
import { Loader2, Plus, ScrollText, X } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useReturnsData, field } from "../_components/useReturnsData"

const SECTIONS = [
  {
    key: "keep_it",
    title: "Keep It",
    desc: "Low-value items the customer keeps instead of shipping back — you refund without a return label.",
  },
  {
    key: "replacement",
    title: "Replacement",
    desc: "Send a replacement item first, then accept the original back (or not at all).",
  },
  {
    key: "exemption",
    title: "Item-level exemptions",
    desc: "Items that can't be returned — final sale, personalized, perishable, or opened consumables.",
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
  const mine = rules.filter(
    (r) => String(r.rule_type || r.type || "").toLowerCase() === section.key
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
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const save = async () => {
    if (!addingType || !name.trim()) return
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/returns/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rule_type: addingType, name: name.trim() }),
      })
      const d = await r.json()
      if (d.error) throw new Error(d.error)
      setNotice("Rule saved.")
      setAddingType(null)
      setName("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to save rule")
    } finally {
      setSaving(false)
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
            const known = new Set(SECTIONS.map((x) => x.key))
            const others = data.rules.filter(
              (r: any) => !known.has(String(r.rule_type || r.type || "").toLowerCase()),
            )
            return others.length ? (
              <RuleSection
                section={{ key: "__other", title: "Other rules", desc: "Rules that don't belong to one of the desks above." }}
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
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setAddingType(null)}
                className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
              >
                Cancel
              </button>
              <button
                onClick={save}
                disabled={saving || !name.trim()}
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
