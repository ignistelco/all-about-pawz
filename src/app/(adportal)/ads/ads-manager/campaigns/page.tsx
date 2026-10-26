"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader, FilterBar, DataTable, StatusBadge, BulkActionToolbar, EmptyState } from "@/components/ads/ui";
import {
  budgetLabel, count, deleteCampaign, duplicateCampaign, fetchAnalytics,
  fetchCampaigns, money, patchCampaign, OBJECTIVE_LABELS,
  type AnalyticsData, type CampaignRow,
} from "@/components/ads/ads-data";

// Ads Manager — Campaigns (W9). The ops table reads the same real
// chain as the campaign list (GET /api/ads/campaigns + per-campaign
// metrics from /api/ads/analytics) and its bulk actions run the
// lifecycle API — an operator can actually pause, resume, duplicate,
// and delete from here now.

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([fetchCampaigns(), fetchAnalytics()]);
      setCampaigns(c);
      setAnalytics(a);
      setError("");
    } catch {
      setError("We couldn't load campaigns — check your connection and refresh.");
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
      campaigns.map((c) => {
        const m = metricsById.get(c.id);
        return {
          id: c.id,
          name: c.name,
          objective: OBJECTIVE_LABELS[c.objective] ?? c.objective,
          status: c.status,
          budget: budgetLabel(c),
          spend: money(c.spent),
          impressions: m ? count(m.impressions) : "0",
          clicks: m ? count(m.clicks) : "0",
          ctr: m && m.impressions > 0 ? `${((m.clicks / m.impressions) * 100).toFixed(1)}%` : "—",
        };
      }),
    [campaigns, metricsById],
  );

  const filtered = rows.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()));

  const toggleSelect = (id: string) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };
  const toggleAll = () => {
    if (selected.size === filtered.length) setSelected(new Set());
    else setSelected(new Set(filtered.map((c) => c.id)));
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

  return (
    <div className="mx-auto max-w-7xl p-6">
      <PageHeader
        title="Campaigns"
        description="View and manage all your advertising campaigns."
        breadcrumbs={[{ label: "Ads Manager", href: "/ads/ads-manager" }, { label: "Campaigns" }]}
        actions={
          <Link href="/ads/campaigns/create" className="flex h-9 items-center rounded-lg border border-border bg-white px-4 text-sm font-medium text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">
            + Create Campaign
          </Link>
        }
      />

      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      <FilterBar searchPlaceholder="Search campaigns…" onSearch={setSearch} />

      <BulkActionToolbar
        selectedCount={selected.size}
        actions={[
          { label: "Pause", onClick: () => bulk("pause") },
          { label: "Resume", onClick: () => bulk("resume") },
          { label: "Duplicate", onClick: () => bulk("duplicate") },
          { label: "Delete", onClick: () => bulk("delete"), variant: "danger" },
        ]}
      />

      {filtered.length === 0 ? (
        <EmptyState title="No campaigns" description="Campaigns you create will appear here with live delivery metrics." />
      ) : (
        <DataTable
          columns={[
            { key: "name", label: "Campaign", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
            { key: "objective", label: "Objective" },
            { key: "status", label: "Status", render: (_: any, row: any) => <StatusBadge status={row.status} /> },
            { key: "budget", label: "Budget" },
            { key: "spend", label: "Spend" },
            { key: "impressions", label: "Impressions" },
            { key: "clicks", label: "Clicks" },
            { key: "ctr", label: "CTR" },
          ]}
          data={filtered}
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
