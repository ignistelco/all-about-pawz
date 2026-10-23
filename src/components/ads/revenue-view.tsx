"use client";

import { useEffect, useState } from "react";
import { MetricCard } from "@/components/ads/ui";
import { fetchAnalytics, money, count, type AnalyticsData } from "@/components/ads/ads-data";

// Revenue / ROAS (AA2) — the honest surface. The ad platform records
// delivery and spend in ad_analytics; it has no revenue attribution
// source (no order-to-campaign join exists), so no revenue or ROAS
// number is computed or shown. What IS real — spend and conversions —
// is shown, with the gap stated plainly, exactly as the dashboard
// states it.

export function RevenueView({ kind }: { kind: "revenue" | "roas" }) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchAnalytics()
      .then(setData)
      .catch(() => setError("We couldn't load your analytics."));
  }, []);

  if (error) return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (!data) return <p className="text-sm text-neutral-400">Loading…</p>;
  const t = data.totals;

  return (
    <div>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <MetricCard label="Ad spend" value={money(t.spend)} />
        <MetricCard label="Conversions recorded" value={count(t.conversions)} />
        <MetricCard label={kind === "revenue" ? "Attributed revenue" : "ROAS"} value="Not tracked" />
      </div>
      <p className="rounded-xl border border-neutral-200 bg-white p-5 text-sm text-neutral-600">
        {kind === "revenue"
          ? "Revenue is not attributed to campaigns on this platform: orders and bookings are not joined to ad campaigns, so any revenue figure here would be invented. Spend and conversion counts above are the real numbers, from the same analytics every other page reports."
          : "ROAS needs attributed revenue, which this platform does not have — orders and bookings are not joined to ad campaigns. Rather than divide spend by an invented revenue number, ROAS is reported as not tracked. Spend and conversions above are real."}
      </p>
    </div>
  );
}
