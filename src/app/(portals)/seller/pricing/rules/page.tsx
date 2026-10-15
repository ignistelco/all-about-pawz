'use client'

// Pricing rules — the seller's strategies (seller_pricing_strategies)
// and AutoPrice rules (seller_autoprice_rules) in one manager.
// Creating and deleting rules writes through /api/seller/pricing.

import { useState } from "react"
import { Plus, Trash2 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtDollars, sellerPost, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type PricingData = { strategies: Record<string, unknown>[]; autopriceRules: Record<string, unknown>[] }

export default function PricingRulesPage() {
  const { data, loading, error, reload } = useSellerApi<PricingData>("/api/seller/pricing")
  const [name, setName] = useState("")
  const [condition, setCondition] = useState("")
  const [action, setAction] = useState("")
  const [minPrice, setMinPrice] = useState("")
  const [maxPrice, setMaxPrice] = useState("")
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const create = async () => {
    if (!name.trim()) {
      setFormError("Give the rule a name.")
      return
    }
    setBusy(true)
    setFormError(null)
    try {
      await sellerPost("/api/seller/pricing", {
        action: "create_rule",
        rule: { name: name.trim(), condition: condition.trim(), action: action.trim() },
        min_price: minPrice ? Number(minPrice) : null,
        max_price: maxPrice ? Number(maxPrice) : null,
      })
      setName("")
      setCondition("")
      setAction("")
      setMinPrice("")
      setMaxPrice("")
      reload()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Couldn't create the rule")
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: unknown) => {
    try {
      await sellerPost("/api/seller/pricing", { action: "delete_rule", id: String(id) })
      reload()
    } catch {
      reload()
    }
  }

  const ruleCell = (r: Record<string, unknown>, key: string) => {
    const rule = (r.rule ?? {}) as Record<string, unknown>
    return typeof rule[key] === "string" && rule[key] ? String(rule[key]) : "—"
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Pricing rules"
        description="Strategies frame how you price; AutoPrice rules act inside the guardrails you set."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : (
        <>
          <div className="rounded-xl border bg-card p-5">
            <h3 className="font-semibold">Strategies</h3>
            <div className="mt-3">
              <SellerTable
                columns={[
                  { key: "name", label: "Strategy", render: (r) => field(r, "name", "strategy_type") || "Strategy" },
                  { key: "strategy_type", label: "Type", render: (r) => (field(r, "strategy_type") || "—").replace(/_/g, " ") },
                  { key: "is_active", label: "Status", render: (r) => <StatusPill status={r.is_active === false ? "inactive" : "active"} /> },
                ]}
                rows={data.strategies}
                empty="No pricing strategies yet. Strategies are created with your first AutoPrice rule set or by the platform during onboarding."
              />
            </div>
          </div>

          <div className="rounded-xl border bg-card p-5">
            <h3 className="font-semibold">AutoPrice rules</h3>
            {data.autopriceRules.length === 0 ? (
              <SellerEmptyState
                icon={Plus}
                title="No rules yet"
                description="Add your first rule below — a name, the condition that triggers it, and the action it takes, inside your min/max guardrails."
              />
            ) : (
              <div className="mt-3">
                <SellerTable
                  columns={[
                    { key: "name", label: "Rule", render: (r) => ruleCell(r, "name") },
                    { key: "condition", label: "When", render: (r) => ruleCell(r, "condition") },
                    { key: "action", label: "Then", render: (r) => ruleCell(r, "action") },
                    {
                      key: "guardrails",
                      label: "Guardrails",
                      render: (r) =>
                        `${r.min_price != null ? fmtDollars(r.min_price) : "—"} – ${r.max_price != null ? fmtDollars(r.max_price) : "—"}`,
                    },
                    { key: "is_active", label: "Status", render: (r) => <StatusPill status={r.is_active === false ? "inactive" : "active"} /> },
                    {
                      key: "act",
                      label: "",
                      render: (r) => (
                        <button
                          type="button"
                          onClick={() => remove(r.id)}
                          className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/5"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                      ),
                    },
                  ]}
                  rows={data.autopriceRules}
                  empty="No rules."
                />
              </div>
            )}

            <div className="mt-5 grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-5">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rule name" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
              <input value={condition} onChange={(e) => setCondition(e.target.value)} placeholder="When… (e.g. competitor drops price)" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
              <input value={action} onChange={(e) => setAction(e.target.value)} placeholder="Then… (e.g. match, minus $1)" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
              <input value={minPrice} onChange={(e) => setMinPrice(e.target.value)} type="number" min="0" step="0.01" placeholder="Min price $" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
              <input value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} type="number" min="0" step="0.01" placeholder="Max price $" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
            </div>
            {formError && <p className="mt-2 text-sm text-destructive">{formError}</p>}
            <button
              type="button"
              onClick={create}
              disabled={busy}
              className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              <Plus className="h-4 w-4" /> Add rule
            </button>
          </div>
        </>
      )}
    </div>
  )
}
