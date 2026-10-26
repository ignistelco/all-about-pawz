"use client";

import { useEffect, useState } from "react";
import { PageHeader, MetricCard, FilterBar, DataTable, StatusBadge, TabBar, BulkActionToolbar, Button } from "@/components/ads/ui";

// AA1/AA2 — Campaign Analytics Dashboard + Performance Metrics, wired to
// /api/ads/analytics (public.ad_analytics). All figures are live reads;
// a tenant with no ad activity sees honest zeros and an empty table.

type Totals = { impressions: number; clicks: number; conversions: number; spend: number; ctr: number; cpa: number };
type CampaignRow = {
  id: string; name: string; status: string; objective: string;
  impressions: number; clicks: number; conversions: number; spend: number; leads: number;
};
type PlacementRow = { placement: string; impressions: number; clicks: number; spend: number };

const compact = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K` : `${n}`;
const usd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

export default function AnalyticsOverview() {
  const [view, setView] = useState(0);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [placements, setPlacements] = useState<PlacementRow[]>([]);

  useEffect(() => {
    fetch("/api/ads/analytics")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setTotals(d.totals);
        setCampaigns(d.byCampaign ?? []);
        setPlacements(d.byPlacement ?? []);
      })
      .catch(() => undefined);
  }, []);

  const campaignData = campaigns.map((c) => ({
    id: c.id,
    name: c.name,
    status: c.status,
    spend: usd(c.spend),
    impressions: compact(c.impressions),
    clicks: compact(c.clicks),
    ctr: pct(c.impressions > 0 ? c.clicks / c.impressions : 0),
    cpa: c.conversions > 0 ? usd(c.spend / c.conversions) : "—",
    conversions: `${c.conversions}`,
  }));

  const placementData = placements.map((p) => ({
    id: p.placement,
    name: p.placement,
    status: "active",
    spend: usd(p.spend),
    impressions: compact(p.impressions),
    clicks: compact(p.clicks),
    ctr: pct(p.impressions > 0 ? p.clicks / p.impressions : 0),
    cpa: "—",
    conversions: "—",
  }));

  return (
    <div>
      <PageHeader title="Analytics Overview" description="Diagnose performance across campaigns, ad groups, ads, and audiences." />

      {/* Breakdown selector */}
      <div className="mb-6 flex gap-2">
        {["Campaign", "Ad Group", "Ad", "Audience", "Creative", "Delivery"].map((v, i) => (
          <button key={v} onClick={() => setView(i)} className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${i === view ? "bg-brand-teal/10 text-brand-teal" : "border border-neutral-200 text-neutral-600 hover:bg-neutral-50"}`}>{v}</button>
        ))}
      </div>

      {/* Metric scorecards — live from ad_analytics */}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-6">
        <MetricCard label="Spend" value={totals ? usd(totals.spend) : "—"} />
        <MetricCard label="Impressions" value={totals ? compact(totals.impressions) : "—"} />
        <MetricCard label="Clicks" value={totals ? compact(totals.clicks) : "—"} />
        <MetricCard label="CTR" value={totals ? pct(totals.ctr) : "—"} />
        <MetricCard label="CPA" value={totals ? (totals.conversions > 0 ? usd(totals.cpa) : "—") : "—"} />
        <MetricCard label="Conversions" value={totals ? `${totals.conversions}` : "—"} />
      </div>

      {/* Date + column controls */}
      <div className="mb-4 flex items-center justify-between">
        <div className="flex gap-2">
          <select className="rounded-lg border border-neutral-200 px-3 py-1.5 text-sm text-neutral-700"><option>Last 30 days</option><option>Last 7 days</option><option>Last 90 days</option></select>
          <select className="rounded-lg border border-neutral-200 px-3 py-1.5 text-sm text-neutral-700"><option>Breakdown: None</option><option>By placement</option><option>By audience</option><option>By device</option><option>By time</option></select>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary">Customize columns</Button>
          <Button variant="secondary">Export</Button>
        </div>
      </div>

      {/* Performance table — Campaign view reads campaigns; Delivery view reads placements */}
      <DataTable
        columns={[
          { key: "name", label: view === 5 ? "Placement" : "Campaign", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
          { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as any} /> },
          { key: "spend", label: "Spend" },
          { key: "impressions", label: "Impressions" },
          { key: "clicks", label: "Clicks" },
          { key: "ctr", label: "CTR" },
          { key: "cpa", label: "CPA" },
          { key: "conversions", label: "Conversions" },
        ]}
        data={view === 5 ? placementData : campaignData}
        rowHref={view === 5 ? undefined : (row) => `/ads/campaigns/${row.id}`}
      />
      {campaigns.length === 0 && (
        <p className="mt-4 text-sm text-neutral-500">
          No ad activity yet. When a campaign serves on the shop, its impressions, clicks, and spend appear here in real time.
        </p>
      )}
    </div>
  );
}
