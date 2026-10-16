'use client'

// Pricing rules — the seller's strategies (seller_pricing_strategies)
// and AutoPrice rules (seller_autoprice_rules) in one manager.
// Creating, activating/deactivating, and deleting strategies AND
// rules writes through /api/seller/pricing (actions: create_strategy /
// update_strategy / delete_strategy / create_rule / delete_rule), and
// "Run repricer now" executes the active rules' strategies against
// the live catalog through the same API (action: run_repricer): each
// rule carries a machine-executable strategy — match the lowest
// competing price for the SKU, or undercut it by a set amount —
// clamped into the rule's min/max guardrails.

import { useState } from "react"
import { Play, Plus, Trash2 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtCents, fmtDollars, sellerPost, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type RepricerResult = {
  rules: number
  applied: { rule: string; listing: string; sku: string; from_cents: number; to_cents: number; competing_lowest_cents: number }[]
  skipped: { rule: string; listing?: string; reason: string }[]
}

type PricingData = { strategies: Record<string, unknown>[]; autopriceRules: Record<string, unknown>[] }

export default function PricingRulesPage() {
  const { data, loading, error, reload } = useSellerApi<PricingData>("/api/seller/pricing")
  const [name, setName] = useState("")
  const [condition, setCondition] = useState("")
  const [action, setAction] = useState("")
  const [minPrice, setMinPrice] = useState("")
  const [maxPrice, setMaxPrice] = useState("")
  const [strategy, setStrategy] = useState("match_lowest")
  const [undercut, setUndercut] = useState("1.00")
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [runResult, setRunResult] = useState<RepricerResult | null>(null)
  const [runError, setRunError] = useState<string | null>(null)
  const [strategyName, setStrategyName] = useState("")
  const [strategyType, setStrategyType] = useState("manual")
  const [strategyBusy, setStrategyBusy] = useState(false)
  const [strategyError, setStrategyError] = useState<string | null>(null)

  // Strategies (§D.4/D.5) — create, activate/deactivate, delete, all
  // through /api/seller/pricing against seller_pricing_strategies.
  const createStrategy = async () => {
    if (!strategyName.trim()) {
      setStrategyError("Give the strategy a name.")
      return
    }
    setStrategyBusy(true)
    setStrategyError(null)
    try {
      await sellerPost("/api/seller/pricing", {
        action: "create_strategy",
        name: strategyName.trim(),
        strategy_type: strategyType,
      })
      setStrategyName("")
      setStrategyType("manual")
      reload()
    } catch (err) {
      setStrategyError(err instanceof Error ? err.message : "Couldn't create the strategy")
    } finally {
      setStrategyBusy(false)
    }
  }

  const toggleStrategy = async (r: Record<string, unknown>) => {
    try {
      await sellerPost("/api/seller/pricing", {
        action: "update_strategy",
        id: String(r.id),
        is_active: r.is_active === false,
      })
      reload()
    } catch {
      reload()
    }
  }

  const removeStrategy = async (r: Record<string, unknown>) => {
    try {
      await sellerPost("/api/seller/pricing", { action: "delete_strategy", id: String(r.id) })
      reload()
    } catch {
      reload()
    }
  }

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
        rule: {
          name: name.trim(),
          condition: condition.trim(),
          action: action.trim(),
          strategy,
          ...(strategy === "undercut_lowest"
            ? { undercut_cents: Math.max(1, Math.round(Number(undercut || "1") * 100)) }
            : {}),
        },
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

  const runRepricer = async () => {
    setRunning(true)
    setRunError(null)
    setRunResult(null)
    try {
      const res = await sellerPost("/api/seller/pricing", { action: "run_repricer" })
      setRunResult(res.repricer as RepricerResult)
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "Repricer run failed")
    } finally {
      setRunning(false)
    }
  }

  const strategyLabel = (r: Record<string, unknown>) => {
    const rule = (r.rule ?? {}) as Record<string, unknown>
    if (rule.strategy === "match_lowest") return "Match lowest"
    if (rule.strategy === "undercut_lowest") {
      return `Undercut by ${fmtCents(rule.undercut_cents ?? 100)}`
    }
    return "Note only — no strategy"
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
                  {
                    key: "act",
                    label: "",
                    render: (r) => (
                      <span className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleStrategy(r)}
                          className="rounded-md border px-2 py-1 text-xs font-medium hover:bg-muted"
                        >
                          {r.is_active === false ? "Activate" : "Deactivate"}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeStrategy(r)}
                          className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/5"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                      </span>
                    ),
                  },
                ]}
                rows={data.strategies}
                empty="No pricing strategies yet. Create your first one below — a strategy frames how a set of AutoPrice rules price your listings."
              />
            </div>
            <div className="mt-5 grid gap-3 border-t pt-4 sm:grid-cols-3">
              <input value={strategyName} onChange={(e) => setStrategyName(e.target.value)} placeholder="Strategy name" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
              <select value={strategyType} onChange={(e) => setStrategyType(e.target.value)} className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" aria-label="Strategy type">
                <option value="manual">Manual</option>
                <option value="match_lowest">Match lowest</option>
                <option value="undercut_lowest">Undercut lowest</option>
                <option value="margin_based">Margin based</option>
              </select>
              <button
                type="button"
                onClick={createStrategy}
                disabled={strategyBusy}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                <Plus className="h-4 w-4" /> Add strategy
              </button>
            </div>
            {strategyError && <p className="mt-2 text-sm text-destructive">{strategyError}</p>}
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
                    { key: "strategy", label: "Strategy", render: (r) => strategyLabel(r) },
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

            <div className="mt-5 grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-3">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rule name" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
              <select value={strategy} onChange={(e) => setStrategy(e.target.value)} className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" aria-label="Repricer strategy">
                <option value="match_lowest">Match the lowest competing price</option>
                <option value="undercut_lowest">Undercut the lowest competing price</option>
              </select>
              {strategy === "undercut_lowest" ? (
                <input value={undercut} onChange={(e) => setUndercut(e.target.value)} type="number" min="0.01" step="0.01" placeholder="Undercut by $" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
              ) : (
                <span className="hidden lg:block" />
              )}
              <input value={condition} onChange={(e) => setCondition(e.target.value)} placeholder="When… (note, e.g. competitor drops price)" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
              <input value={action} onChange={(e) => setAction(e.target.value)} placeholder="Then… (note, e.g. match, minus $1)" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
              <span className="hidden lg:block" />
              <input value={minPrice} onChange={(e) => setMinPrice(e.target.value)} type="number" min="0" step="0.01" placeholder="Min price $ (floor)" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
              <input value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} type="number" min="0" step="0.01" placeholder="Max price $ (ceiling)" className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
            </div>
            {formError && <p className="mt-2 text-sm text-destructive">{formError}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={create}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                <Plus className="h-4 w-4" /> Add rule
              </button>
              <button
                type="button"
                onClick={runRepricer}
                disabled={running || data.autopriceRules.length === 0}
                className="inline-flex items-center gap-1.5 rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
              >
                <Play className="h-4 w-4" /> {running ? "Running…" : "Run repricer now"}
              </button>
              <span className="text-xs text-muted-foreground">
                Runs every active rule with a strategy against your live listings and writes the new prices immediately.
              </span>
            </div>
            {runError && <p className="mt-3 rounded-md bg-destructive/10 px-4 py-2 text-sm text-destructive">{runError}</p>}
            {runResult && (
              <div className="mt-4 rounded-lg border bg-muted/30 p-4 text-sm">
                <p className="font-medium">
                  Repricer ran {runResult.rules} rule{runResult.rules === 1 ? "" : "s"}: {runResult.applied.length} price
                  change{runResult.applied.length === 1 ? "" : "s"}, {runResult.skipped.length} skipped.
                </p>
                {runResult.applied.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {runResult.applied.map((a, i) => (
                      <li key={i}>
                        {a.listing} ({a.sku}): {fmtCents(a.from_cents)} → {fmtCents(a.to_cents)} — lowest competing{" "}
                        {fmtCents(a.competing_lowest_cents)} · rule “{a.rule}”
                      </li>
                    ))}
                  </ul>
                )}
                {runResult.skipped.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
                    {runResult.skipped.map((s, i) => (
                      <li key={i}>
                        {s.listing ? `${s.listing} · ` : ""}rule “{s.rule}”: {s.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
