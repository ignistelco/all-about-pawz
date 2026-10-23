"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, StatusBadge } from "@/components/ads/ui";

// Frequency Capping (Y14/U16) — Ads v2 model: the cap is a property
// of the campaign's delivery tier, set automatically by tier and
// enforced by serve per viewer per day (tracked in ad_frequency).
// This surface lists every campaign with the cap its tier carries.
// To change a campaign's cap, change its tier on the campaign's
// edit page — there is no separate per-campaign number to drift
// out of sync with what serve enforces.

interface Cap {
  id: string;
  campaign_id: string;
  campaign_name: string;
  campaign_status: string;
  scope: string;
  max_impressions: number;
  window_hours: number;
  tier_code?: string;
}

export function CapsManager() {
  const [caps, setCaps] = useState<Cap[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/frequency-caps");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      setCaps(data.caps ?? []);
    } catch {
      setError("We couldn't load your frequency caps.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      <p className="mb-4 rounded-lg bg-neutral-50 px-4 py-3 text-sm text-neutral-600">
        Frequency is determined automatically by each campaign&rsquo;s delivery tier: a viewer sees a
        campaign at most the tier&rsquo;s cap of times per day, and serve enforces it on every
        request. To change a cap, change the campaign&rsquo;s tier on its edit page.
      </p>
      {caps.length === 0 ? (
        <EmptyState
          title="No campaigns yet"
          description="Frequency caps arrive with your campaigns — each campaign's tier sets how many times one viewer can see it per day."
        />
      ) : (
        <DataTable
          columns={[
            { key: "campaign_name", label: "Campaign", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
            { key: "campaign_status", label: "Campaign status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
            { key: "tier_code", label: "Tier", render: (v: string | undefined) => (v ? v[0].toUpperCase() + v.slice(1) : "—") },
            { key: "max_impressions", label: "Max impressions", render: (v: number) => `${v} per viewer` },
            { key: "window_hours", label: "Window", render: (v: number) => `${v} hours` },
          ]}
          data={caps}
        />
      )}
    </div>
  );
}
