"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, MetricCard, StatusBadge } from "@/components/ads/ui";
import { fetchCampaigns, fetchAnalytics, patchCampaign, money, count, budgetLabel, type CampaignRow, type AnalyticsData } from "@/components/ads/ads-data";

// Campaign budget strategy surfaces (Y5/Y6). One component, three
// modes, all reading the real campaigns list (GET /api/ads/campaigns
// returns the full row) and writing through the campaign PATCH:
//   strategy — budget_strategy + budget tier per campaign (Y6)
//   cbo      — campaign budget optimization toggle per campaign (Y5)
//   optimize — spend pacing vs budget with delivery actions (Y5)
// The fields are stored on the campaign row itself; nothing here is a
// local mock.

export interface StrategyCampaign extends CampaignRow {
  budget_strategy: string | null;
  budget_tier_id: string | null;
  cbo: boolean;
  delivery_type: string | null;
  split_test: boolean;
}

interface Tier {
  id: string;
  name: string;
  min_daily_budget: number;
  max_daily_budget: number | null;
}

const STRATEGIES = [
  { value: "lowest_cost", label: "Lowest cost" },
  { value: "cost_cap", label: "Cost cap" },
  { value: "bid_cap", label: "Bid cap" },
  { value: "max_value", label: "Highest value" },
];

const selectCls =
  "rounded-lg border border-neutral-200 px-2 py-1.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function CampaignStrategy({ mode }: { mode: "strategy" | "cbo" | "optimize" }) {
  const [campaigns, setCampaigns] = useState<StrategyCampaign[]>([]);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const rows = (await fetchCampaigns()) as StrategyCampaign[];
      setCampaigns(rows);
    } catch {
      setError("We couldn't load your campaigns.");
    }
  }, []);

  useEffect(() => {
    load();
    fetch("/api/ads/budget-tiers")
      .then((r) => r.json())
      .then((d) => setTiers(d.tiers ?? []))
      .catch(() => undefined);
    if (mode === "optimize") {
      fetchAnalytics().then(setAnalytics).catch(() => undefined);
    }
  }, [load, mode]);

  const update = async (id: string, body: Record<string, unknown>, msg: string) => {
    setError("");
    setNotice("");
    try {
      await patchCampaign(id, body);
      setNotice(msg);
      load();
    } catch {
      setError("The change couldn't be saved.");
    }
  };

  if (campaigns.length === 0) {
    return (
      <div>
        {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        <EmptyState
          title="No campaigns yet"
          description="Create a campaign first — its budget strategy, tier, and pacing appear here."
          action={{ label: "Create campaign", href: "/ads/campaigns/create" }}
        />
      </div>
    );
  }

  const metricsFor = (id: string) => analytics?.byCampaign.find((m) => m.id === id);

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      {mode === "optimize" && analytics && (
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <MetricCard label="Total spend" value={money(analytics.totals.spend)} />
          <MetricCard label="Impressions" value={count(analytics.totals.impressions)} />
          <MetricCard label="Clicks" value={count(analytics.totals.clicks)} />
          <MetricCard label="Conversions" value={count(analytics.totals.conversions)} />
        </div>
      )}
      <DataTable
        columns={[
          { key: "name", label: "Campaign", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
          { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
          { key: "budget", label: "Budget", render: (_: unknown, row: StrategyCampaign) => budgetLabel(row) },
          ...(mode === "optimize"
            ? [
                {
                  key: "pacing",
                  label: "Pacing (spent)",
                  render: (_: unknown, row: StrategyCampaign) => {
                    const budget = row.lifetime_budget ?? (row.daily_budget ? row.daily_budget * 30 : null);
                    const spent = row.spent ?? 0;
                    if (!budget) return `${money(spent)} spent (no cap set)`;
                    const pct = Math.min(100, Math.round((spent / budget) * 100));
                    return (
                      <span className="flex items-center gap-2">
                        <span className="h-2 w-24 overflow-hidden rounded-full bg-neutral-100">
                          <span className="block h-full bg-orange-500" style={{ width: `${pct}%` }} />
                        </span>
                        <span className="text-xs text-neutral-500">{money(spent)} of {money(budget)} ({pct}%)</span>
                      </span>
                    );
                  },
                },
                {
                  key: "results",
                  label: "Results",
                  render: (_: unknown, row: StrategyCampaign) => {
                    const m = metricsFor(row.id);
                    return m ? `${count(m.impressions)} impr. · ${count(m.clicks)} clicks` : "No delivery yet";
                  },
                },
                {
                  key: "act",
                  label: "",
                  render: (_: unknown, row: StrategyCampaign) =>
                    row.status === "active" ? (
                      <button className="text-xs font-medium text-neutral-600 hover:underline" onClick={() => update(row.id, { status: "paused" }, "Campaign paused.")}>Pause</button>
                    ) : (
                      <button className="text-xs font-medium text-emerald-600 hover:underline" onClick={() => update(row.id, { status: "active" }, "Campaign activated.")}>Activate</button>
                    ),
                },
              ]
            : []),
          ...(mode === "strategy"
            ? [
                {
                  key: "budget_strategy",
                  label: "Budget strategy",
                  render: (_: unknown, row: StrategyCampaign) => (
                    <select
                      className={selectCls}
                      value={row.budget_strategy ?? "lowest_cost"}
                      onChange={(e) => update(row.id, { budget_strategy: e.target.value }, "Budget strategy saved.")}
                    >
                      {STRATEGIES.map((s) => (
                        <option key={s.value} value={s.value}>{s.label}</option>
                      ))}
                    </select>
                  ),
                },
                {
                  key: "budget_tier_id",
                  label: "Budget tier",
                  render: (_: unknown, row: StrategyCampaign) => (
                    <select
                      className={selectCls}
                      value={row.budget_tier_id ?? ""}
                      onChange={(e) =>
                        update(row.id, { budget_tier_id: e.target.value || null }, "Budget tier saved.")
                      }
                    >
                      <option value="">Auto (by daily budget)</option>
                      {tiers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({money(t.min_daily_budget)}–{t.max_daily_budget ? money(t.max_daily_budget) : "∞"}/day)
                        </option>
                      ))}
                    </select>
                  ),
                },
              ]
            : []),
          ...(mode === "cbo"
            ? [
                {
                  key: "cbo",
                  label: "Campaign budget optimization",
                  render: (_: unknown, row: StrategyCampaign) => (
                    <label className="flex items-center gap-2 text-sm text-neutral-700">
                      <input
                        type="checkbox"
                        checked={row.cbo === true}
                        onChange={(e) =>
                          update(row.id, { cbo: e.target.checked }, e.target.checked ? "CBO on — budget is managed at campaign level." : "CBO off — budgets sit on ad groups.")
                        }
                      />
                      {row.cbo ? "On — one campaign budget" : "Off — per-group budgets"}
                    </label>
                  ),
                },
                {
                  key: "delivery_type",
                  label: "Delivery type",
                  render: (v: string | null) => (v ? v.replace(/_/g, " ") : "Standard"),
                },
              ]
            : []),
        ]}
        data={campaigns}
      />
      {mode === "cbo" && (
        <p className="mt-4 rounded-xl border border-neutral-200 bg-white p-5 text-sm text-neutral-600">
          With campaign budget optimization on, the campaign carries one budget and delivery spreads
          it across the campaign's ad groups and placements. With it off, each ad group spends
          against its own budget. The flag is stored on the campaign and shown in the campaign
          review, so the setting you see here is the setting the campaign runs with.
        </p>
      )}
    </div>
  );
}
