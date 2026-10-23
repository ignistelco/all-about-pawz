"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, MetricCard, StatusBadge } from "@/components/ads/ui";
import { fetchCampaigns, fetchAnalytics, patchCampaign, money, count, budgetLabel, type CampaignRow, type AnalyticsData } from "@/components/ads/ads-data";

// Budget Controls (Y5, redefined in the Ads v2 architecture) with
// the Y6/Y10 companions — one component, three modes, all reading
// the real v2 contracts (campaigns list + analytics) and writing
// through the campaign PATCH:
//   strategy — each campaign's delivery tier (read-only here; it is
//              changed on the campaign's edit page) beside the Y10
//              budget-tier recommendation its daily budget falls in.
//              Recommendations are shown, never applied.
//   cbo      — Budget Controls proper: the daily and lifetime
//              MAXIMUMS per campaign, editable inline. A campaign
//              carries one budget at campaign level; delivery stops
//              the moment either cap is reached, and caps are
//              checked before every impression is reserved.
//   optimize — spend vs the lifetime maximum with pause/resume,
//              from the campaigns list + analytics totals.
// The legacy per-campaign strategy/CBO/delivery fields are gone:
// v2 budgets are maximums only, and money is never moved between
// placements, groups, or campaigns.

interface Tier {
  id: string;
  name: string;
  min_daily_budget: number;
  max_daily_budget: number | null;
}

const inputCls =
  "w-24 rounded-lg border border-neutral-200 px-2 py-1.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

function BudgetCell({
  campaignId,
  field,
  value,
  onSaved,
  onError,
}: {
  campaignId: string;
  field: "daily_budget_cents" | "lifetime_budget_cents";
  value: number | null;
  onSaved: (msg: string) => void;
  onError: () => void;
}) {
  const [draft, setDraft] = useState(value == null ? "" : String(value));
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setDraft(value == null ? "" : String(value));
  }, [value]);
  const save = async () => {
    setSaving(true);
    try {
      await patchCampaign(campaignId, {
        [field]: draft === "" ? 0 : Math.max(0, Math.round(Number(draft) * 100)),
      });
      onSaved(field === "daily_budget_cents" ? "Daily maximum saved." : "Lifetime maximum saved.");
    } catch {
      onError();
    } finally {
      setSaving(false);
    }
  };
  return (
    <span className="flex items-center gap-2">
      <span className="text-neutral-400">$</span>
      <input
        className={inputCls}
        type="number"
        min={0}
        step="0.01"
        value={draft}
        placeholder="No cap"
        onChange={(e) => setDraft(e.target.value)}
      />
      <button
        className="text-xs font-medium text-neutral-600 hover:underline disabled:opacity-50"
        onClick={save}
        disabled={saving}
      >
        {saving ? "Saving…" : "Save"}
      </button>
    </span>
  );
}

export function CampaignStrategy({ mode }: { mode: "strategy" | "cbo" | "optimize" }) {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const rows = await fetchCampaigns();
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

  const saved = (msg: string) => {
    setError("");
    setNotice(msg);
    load();
  };
  const saveFailed = () => setError("The change couldn't be saved.");

  if (campaigns.length === 0) {
    return (
      <div>
        {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        <EmptyState
          title="No campaigns yet"
          description="Create a campaign first — its budget maximums, tier, and pacing appear here."
          action={{ label: "Create campaign", href: "/ads/campaigns/create" }}
        />
      </div>
    );
  }

  const metricsFor = (id: string) => analytics?.byCampaign.find((m) => m.id === id);
  const recommendedTier = (row: CampaignRow) => {
    const daily = row.daily_budget ?? 0;
    return tiers.find(
      (t) => daily >= Number(t.min_daily_budget) && (t.max_daily_budget == null || daily <= Number(t.max_daily_budget)),
    );
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      {mode === "optimize" && analytics && (
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <MetricCard label="Total spend" value={money(analytics.totals.spend)} />
          <MetricCard label="Impressions" value={count(analytics.totals.impressions)} />
          <MetricCard label="Clicks" value={count(analytics.totals.clicks)} />
          <MetricCard label="Leads" value={count(analytics.byCampaign.reduce((a, m) => a + (m.leads ?? 0), 0))} />
        </div>
      )}
      <DataTable
        columns={[
          { key: "name", label: "Campaign", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
          { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
          ...(mode === "cbo"
            ? [
                {
                  key: "daily_budget",
                  label: "Daily maximum",
                  render: (_: unknown, row: CampaignRow) => (
                    <BudgetCell campaignId={row.id} field="daily_budget_cents" value={row.daily_budget} onSaved={saved} onError={saveFailed} />
                  ),
                },
                {
                  key: "lifetime_budget",
                  label: "Lifetime maximum",
                  render: (_: unknown, row: CampaignRow) => (
                    <BudgetCell campaignId={row.id} field="lifetime_budget_cents" value={row.lifetime_budget} onSaved={saved} onError={saveFailed} />
                  ),
                },
                {
                  key: "spent",
                  label: "Spent so far",
                  render: (_: unknown, row: CampaignRow) => money(row.spent),
                },
              ]
            : []),
          ...(mode === "strategy"
            ? [
                { key: "objective", label: "Delivery tier", render: (v: string) => v || "—" },
                { key: "budget", label: "Budget", render: (_: unknown, row: CampaignRow) => budgetLabel(row) },
                {
                  key: "recommended",
                  label: "Recommended budget tier (Y10)",
                  render: (_: unknown, row: CampaignRow) => {
                    const t = recommendedTier(row);
                    return t
                      ? `${t.name} (${money(t.min_daily_budget)}–${t.max_daily_budget ? money(t.max_daily_budget) : "∞"}/day)`
                      : "—";
                  },
                },
              ]
            : []),
          ...(mode === "optimize"
            ? [
                { key: "budget", label: "Budget", render: (_: unknown, row: CampaignRow) => budgetLabel(row) },
                {
                  key: "pacing",
                  label: "Spend vs lifetime maximum",
                  render: (_: unknown, row: CampaignRow) => {
                    const budget = row.lifetime_budget ?? null;
                    const spent = row.spent ?? 0;
                    if (!budget) return `${money(spent)} spent (no lifetime cap set)`;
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
                  render: (_: unknown, row: CampaignRow) => {
                    const m = metricsFor(row.id);
                    return m ? `${count(m.impressions)} impr. · ${count(m.clicks)} clicks` : "No delivery yet";
                  },
                },
                {
                  key: "act",
                  label: "",
                  render: (_: unknown, row: CampaignRow) =>
                    row.status === "active" ? (
                      <button className="text-xs font-medium text-neutral-600 hover:underline" onClick={() => update(row.id, { status: "paused" }, "Campaign paused.")}>Pause</button>
                    ) : row.status === "paused" ? (
                      <button className="text-xs font-medium text-emerald-600 hover:underline" onClick={() => update(row.id, { status: "active" }, "Campaign resumed.")}>Resume</button>
                    ) : (
                      <span className="text-xs text-neutral-400">—</span>
                    ),
                },
              ]
            : []),
        ]}
        data={campaigns}
      />
      {mode === "cbo" && (
        <p className="mt-4 rounded-xl border border-neutral-200 bg-white p-5 text-sm text-neutral-600">
          Every campaign carries one budget at campaign level: a daily maximum and a lifetime
          maximum. Delivery stops the moment either cap is reached — caps are checked before every
          impression is reserved, against the campaign&rsquo;s launch rate snapshots. Budgets are
          never moved between campaigns, groups, or placements, and clearing a maximum (saving it
          empty) means that cap no longer applies.
        </p>
      )}
      {mode === "strategy" && (
        <p className="mt-4 rounded-xl border border-neutral-200 bg-white p-5 text-sm text-neutral-600">
          The budget-tier column is a recommendation only: it shows which platform budget tier a
          campaign&rsquo;s daily maximum falls in. Nothing is applied automatically — budget
          maximums are edited on Budget Controls, and the delivery tier is changed on the
          campaign&rsquo;s edit page.
        </p>
      )}
    </div>
  );
}
