"use client";

import Link from "next/link";
import { MetricCard, StatusBadge, DataTable, PageHeader, BulkActionToolbar, EmptyState } from "@/components/ads/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  budgetLabel, count, dateRangeLabel, deleteCampaign, duplicateCampaign,
  fetchAnalytics, fetchCampaigns, money, patchCampaign, resultsLabel,
  OBJECTIVE_LABELS, type AnalyticsData, type CampaignRow,
} from "@/components/ads/ads-data";

// Business Command Center (O1/O2/O4) — wired to the real Ad Center
// data: KPI cards and the revenue snapshot read /api/ads/analytics
// (org-scoped), the campaign table reads /api/ads/campaigns merged with
// per-campaign metrics, and the bulk actions run the lifecycle API.
// Zeros here are honest zeros (a new advertiser has no campaigns yet).

export default function AdsDashboard() {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([fetchCampaigns(), fetchAnalytics()]);
      setCampaigns(c);
      setAnalytics(a);
      setError("");
    } catch {
      setError("We couldn't load your advertising data — check your connection and refresh.");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const metricsById = useMemo(() => {
    const map = new Map<string, AnalyticsData["byCampaign"][number]>();
    for (const row of analytics?.byCampaign ?? []) map.set(row.id, row);
    return map;
  }, [analytics]);

  const rows = useMemo(
    () =>
      campaigns.map((c) => ({
        id: c.id,
        name: c.name,
        status: c.status,
        objective: OBJECTIVE_LABELS[c.objective] ?? c.objective,
        budget: budgetLabel(c),
        spend: money(c.spent),
        results: resultsLabel(metricsById.get(c.id), c.objective),
        delivery:
          c.status === "active" ? "Delivering" : c.status === "paused" ? "Paused" : c.status === "draft" ? "Draft" : "Completed",
        date: dateRangeLabel(c),
      })),
    [campaigns, metricsById],
  );

  const toggleSelect = (id: string) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };
  const toggleAll = () => {
    if (selected.size === rows.length) setSelected(new Set());
    else setSelected(new Set(rows.map((c) => c.id)));
  };

  const bulk = async (action: "pause" | "resume" | "duplicate" | "delete") => {
    if (!selected.size || busy) return;
    setBusy(true);
    try {
      for (const id of selected) {
        if (action === "pause") await patchCampaign(id, { status: "paused" });
        else if (action === "resume") await patchCampaign(id, { status: "active" });
        else if (action === "duplicate") await duplicateCampaign(id);
        else if (action === "delete") await deleteCampaign(id);
      }
      setSelected(new Set());
      await load();
    } catch {
      setError("One of those actions didn't go through — the list has been refreshed.");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const t = analytics?.totals;
  const activeCount = campaigns.filter((c) => c.status === "active").length;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Monitor account health and jump into optimization."
        actions={
          <Link href="/ads/campaigns/create" className="flex h-10 items-center gap-2 rounded-lg border border-border bg-white px-5 text-sm font-medium text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
            Create Campaign
          </Link>
        }
      />

      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {/* KPI row — real totals from /api/ads/analytics */}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard label="Spend" value={money(t?.spend)} />
        <MetricCard label="Impressions" value={count(t?.impressions)} />
        <MetricCard label="CTR" value={t ? `${(t.ctr * 100).toFixed(2)}%` : "0.00%"} />
        <MetricCard label="CPA" value={money(t?.cpa)} />
      </div>

      {/* Delivery health */}
      <div className="mb-6 grid grid-cols-3 gap-4">
        <MetricCard label="Active campaigns" value={String(activeCount)} />
        <MetricCard label="Total conversions" value={count(t?.conversions)} />
        <MetricCard label="Total clicks" value={count(t?.clicks)} />
      </div>

      <BulkActionToolbar
        selectedCount={selected.size}
        actions={[
          { label: "Pause", onClick: () => bulk("pause") },
          { label: "Resume", onClick: () => bulk("resume") },
          { label: "Duplicate", onClick: () => bulk("duplicate") },
          { label: "Delete", onClick: () => bulk("delete"), variant: "danger" },
        ]}
      />

      {rows.length === 0 ? (
        <EmptyState
          title="No campaigns yet"
          description="Create your first campaign and it will appear here with live delivery and spend."
          action={<Link href="/ads/campaigns/create" className="text-sm font-medium text-neutral-900 underline">Create a campaign</Link>}
        />
      ) : (
        <DataTable
          columns={[
            { key: "name", label: "Campaign", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
            { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as any} /> },
            { key: "objective", label: "Objective" },
            { key: "budget", label: "Budget" },
            { key: "spend", label: "Spend", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
            { key: "results", label: "Results" },
            { key: "delivery", label: "Delivery", render: (v: string) => <span className={v === "Delivering" ? "text-emerald-600" : "text-neutral-500"}>{v}</span> },
          ]}
          data={rows}
          selectable
          selected={selected}
          onToggleSelect={toggleSelect}
          onToggleAll={toggleAll}
          rowHref={(row) => `/ads/campaigns/${row.id}`}
        />
      )}
    </div>
  );
}
