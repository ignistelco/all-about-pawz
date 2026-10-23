"use client";

import { useEffect, useState } from "react";
import { MetricCard, DataTable, EmptyState } from "@/components/ads/ui";
import { fetchAnalytics, count, money, type AnalyticsData } from "@/components/ads/ads-data";

// Performance Metrics (AA2) — every metric page renders the same real
// analytics contract (GET /api/ads/analytics): org totals plus the
// per-campaign breakdown for the metric it names. The numbers are the
// ad_analytics rows serve and click-through write — no page invents
// its own series.

export type MetricKey =
  | "impressions" | "clicks" | "conversions" | "spend"
  | "ctr" | "cpc" | "cpm" | "cpa" | "reach" | "delivery" | "overview";

const LABELS: Record<MetricKey, string> = {
  impressions: "Impressions",
  clicks: "Clicks",
  conversions: "Conversions",
  spend: "Spend",
  ctr: "Click-through rate",
  cpc: "Cost per click",
  cpm: "Cost per 1,000 impressions",
  cpa: "Cost per conversion",
  reach: "Reach",
  delivery: "Delivery by placement",
  overview: "Overview",
};

function metricValue(m: AnalyticsData["byCampaign"][number], key: MetricKey): number {
  switch (key) {
    case "impressions": return m.impressions;
    case "clicks": return m.clicks;
    case "conversions": return m.conversions;
    case "spend": return m.spend;
    case "ctr": return m.impressions > 0 ? (m.clicks / m.impressions) * 100 : 0;
    case "cpc": return m.clicks > 0 ? m.spend / m.clicks : 0;
    case "cpm": return m.impressions > 0 ? (m.spend / m.impressions) * 1000 : 0;
    case "cpa": return m.conversions > 0 ? m.spend / m.conversions : 0;
    case "reach": return m.reach ?? 0;
    default: return m.impressions;
  }
}

function formatValue(key: MetricKey, v: number): string {
  if (key === "spend" || key === "cpc" || key === "cpm" || key === "cpa") return money(v);
  if (key === "ctr") return `${v.toFixed(2)}%`;
  return count(Math.round(v));
}

export function MetricView({ metric }: { metric: MetricKey }) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchAnalytics()
      .then(setData)
      .catch(() => setError("We couldn't load your analytics."));
  }, []);

  if (error) return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (!data) return <p className="text-sm text-neutral-400">Loading analytics…</p>;

  const t = data.totals;
  const totalFor = (key: MetricKey): number => {
    if (key === "ctr") return t.ctr * 100;
    if (key === "cpc") return t.clicks > 0 ? t.spend / t.clicks : 0;
    if (key === "cpm") return t.impressions > 0 ? (t.spend / t.impressions) * 1000 : 0;
    if (key === "cpa") return t.cpa;
    if (key === "reach") return t.reach ?? 0;
    if (key === "impressions") return t.impressions;
    if (key === "clicks") return t.clicks;
    if (key === "conversions") return t.conversions;
    return t.spend;
  };

  if (metric === "delivery") {
    return (
      <div>
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <MetricCard label="Impressions" value={count(t.impressions)} />
          <MetricCard label="Clicks" value={count(t.clicks)} />
          <MetricCard label="Spend" value={money(t.spend)} />
          <MetricCard label="Placements delivering" value={data.byPlacement.length} />
        </div>
        {data.byPlacement.length === 0 ? (
          <EmptyState title="No delivery yet" description="Once campaigns serve, delivery per placement appears here." />
        ) : (
          <DataTable
            columns={[
              { key: "placement", label: "Placement", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
              { key: "impressions", label: "Impressions", render: (v: number) => count(v) },
              { key: "clicks", label: "Clicks", render: (v: number) => count(v) },
              { key: "spend", label: "Spend", render: (v: number) => money(v) },
            ]}
            data={data.byPlacement.map((p) => ({ ...p, id: p.placement }))}
          />
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard label={LABELS[metric]} value={formatValue(metric, totalFor(metric))} />
        <MetricCard label="Impressions" value={count(t.impressions)} />
        <MetricCard label="Clicks" value={count(t.clicks)} />
        <MetricCard label="Spend" value={money(t.spend)} />
      </div>
      {data.byCampaign.length === 0 ? (
        <EmptyState title="No campaign delivery yet" description="Metrics appear once campaigns start serving." />
      ) : (
        <DataTable
          columns={[
            { key: "name", label: "Campaign", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
            { key: "value", label: LABELS[metric], render: (_: unknown, row: AnalyticsData["byCampaign"][number]) => formatValue(metric, metricValue(row, metric)) },
            { key: "impressions", label: "Impressions", render: (v: number) => count(v) },
            { key: "clicks", label: "Clicks", render: (v: number) => count(v) },
            { key: "spend", label: "Spend", render: (v: number) => money(v) },
          ]}
          data={data.byCampaign}
        />
      )}
    </div>
  );
}
