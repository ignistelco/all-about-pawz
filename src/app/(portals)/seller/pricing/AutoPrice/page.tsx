"use client"

import { useState } from "react"
import { Sparkles, Plus, X } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

type Rule = {
  id: number
  name: string
  condition: string
  action: string
}

export default function AutoPricePage() {
  // Form-only UI; no backend wiring yet.
  const [rules, setRules] = useState<Rule[]>([])
  const [name, setName] = useState("")
  const [condition, setCondition] = useState("competitor_price_lower")
  const [action, setAction] = useState("match_competitor")
  const [toast, setToast] = useState<string | null>(null)
  const nextId = rules.length + 1

  const addRule = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setToast("Give your rule a name first.")
      window.setTimeout(() => setToast(null), 2500)
      return
    }
    setRules((r) => [...r, { id: nextId, name: name.trim(), condition, action }])
    setName("")
    setToast(`Rule "${name.trim()}" created (local only).`)
    window.setTimeout(() => setToast(null), 2500)
  }

  const removeRule = (id: number) => setRules((r) => r.filter((rule) => rule.id !== id))

  return (
    <div className="space-y-6">
      <div className="rounded-xl border bg-card p-6">
        <h2 className="text-lg font-semibold">New AutoPrice rule</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Describe when the rule fires and what price change it should make.
        </p>
        <form onSubmit={addRule} className="mt-4 grid gap-4 md:grid-cols-3">
          <div className="md:col-span-3">
            <label htmlFor="rule-name" className="text-sm font-medium">
              Rule name
            </label>
            <input
              id="rule-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Stay competitive on dog food"
              className="mt-1 block w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="rule-condition" className="text-sm font-medium">
              Condition
            </label>
            <select
              id="rule-condition"
              value={condition}
              onChange={(e) => setCondition(e.target.value)}
              className="mt-1 block w-full rounded-md border bg-background px-3 py-2 text-sm"
            >
              <option value="competitor_price_lower">Competitor price goes lower</option>
              <option value="competitor_price_higher">Competitor price goes higher</option>
              <option value="low_stock">Stock falls below reorder point</option>
              <option value="no_buy_box">Not winning the buy box</option>
            </select>
          </div>
          <div>
            <label htmlFor="rule-action" className="text-sm font-medium">
              Action
            </label>
            <select
              id="rule-action"
              value={action}
              onChange={(e) => setAction(e.target.value)}
              className="mt-1 block w-full rounded-md border bg-background px-3 py-2 text-sm"
            >
              <option value="match_competitor">Match competitor price</option>
              <option value="beat_by_percent">Beat by 1%</option>
              <option value="raise_by_percent">Raise by 2%</option>
              <option value="floor">Hold at minimum price</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Plus className="h-4 w-4" />
              Add rule
            </button>
          </div>
        </form>
      </div>

      {rules.length === 0 ? (
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={Sparkles}
            title="No AutoPrice rules"
            description="Create your first automated repricing rule with the builder above."
          />
        </div>
      ) : (
        <div className="space-y-3">
          {rules.map((rule) => (
            <div
              key={rule.id}
              className="flex items-center justify-between rounded-xl border bg-card p-4"
            >
              <div>
                <p className="font-semibold">{rule.name}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  When <span className="font-medium">{rule.condition.replaceAll("_", " ")}</span>{" "}
                  → <span className="font-medium">{rule.action.replaceAll("_", " ")}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => removeRule(rule.id)}
                aria-label={`Remove ${rule.name}`}
                className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 right-6 z-50 rounded-lg bg-foreground px-4 py-3 text-sm font-medium text-background shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}
