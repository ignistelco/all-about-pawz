"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader, FilterBar, StatusBadge, DataTable, BulkActionToolbar, EmptyState } from "@/components/ads/ui";
import {
  budgetLabel, dateRangeLabel, deleteCampaign, duplicateCampaign,
  fetchAnalytics, fetchCampaigns, money, patchCampaign, resultsLabel,
  OBJECTIVE_LABELS, type AnalyticsData, type CampaignRow,
} from "@/components/ads/ads-data";

// All Campaigns (Y2 read-back) — the list reads GET /api/ads/campaigns
// (the org's real campaigns) merged with per-campaign metrics from
// /api/ads/analytics. Before BL-5 no page called the GET at all: a
// created campaign was invisible in the portal that created it, and
// this table rendered invented rows. Bulk actions run the lifecycle
// API (pause/resume via PATCH status, duplicate, delete).

export default function AllCampaignsPage() {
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
      setError("We couldn't load your campaigns — check your connection and refresh.");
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
        date: dateRangeLabel(c),
      })),
    [campaigns, metricsById],
  );

  const filtered = search
    ? rows.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()))
    : rows;

  const toggleSelect = (id: string) => {
    const n = new Set(selected);
    n.has(id) ? n.delete(id) : n.add(id);
    setSelected(n);
  };
  const toggleAll = () => {
    setSelected(selected.size === filtered.length ? new Set() : new Set(filtered.map((c) => c.id)));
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
    <div>
      <PageHeader
        title="All Campaigns"
        description="Find, compare, pause, duplicate, edit, and report on campaigns."
        actions={
          <Link href="/ads/campaigns/create" className="flex h-9 items-center gap-2 rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-800">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14" /></svg>
            Create Campaign
          </Link>
        }
      />

      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      <FilterBar
        searchPlaceholder="Search campaigns…"
        onSearch={setSearch}
        filters={[
          { label: "Status", options: ["Active", "Paused", "Draft", "Completed"] },
          { label: "Objective", options: ["Awareness", "Consideration", "Conversions"] },
          { label: "Date range", options: ["Last 7 days", "Last 30 days", "Last 90 days", "Custom"] },
        ]}
      />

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
        <EmptyState
          title={search ? "No campaigns match your search" : "No campaigns yet"}
          description={search ? "Try a different search term." : "Campaigns you create will be listed here with their live status and spend."}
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
            { key: "date", label: "Date range", render: (v: string) => <span className="text-neutral-400">{v}</span> },
            {
              key: "id", label: "", className: "w-10",
              render: (_: any, row: any) => (
                <div className="flex items-center gap-1">
                  <Link href={`/ads/campaigns/${row.id}/edit`} className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700" title="Edit">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                  </Link>
                  <Link href={`/ads/campaigns/${row.id}`} className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700" title="Analytics">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 3v18h18" /><path d="M7 16l4-4 4 4 5-5" /></svg>
                  </Link>
                </div>
              ),
            },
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
