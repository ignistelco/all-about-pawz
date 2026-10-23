"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader, DataTable, EmptyState, StatusBadge } from "@/components/ads/ui";
import { fetchCampaigns, patchCampaign, type CampaignRow } from "@/components/ads/ads-data";

// Delivery Type (Y14) — each campaign's delivery type, stored on the
// campaign row: standard spreads delivery across the day; accelerated
// spends as fast as inventory allows. Changed here through the same
// campaign PATCH the campaign editor uses.

interface Row extends CampaignRow {
  delivery_type: string | null;
}

const selectCls =
  "rounded-lg border border-neutral-200 px-2 py-1.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export default function DeliveryTypePage() {
  const [campaigns, setCampaigns] = useState<Row[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setCampaigns((await fetchCampaigns()) as Row[]);
    } catch {
      setError("We couldn't load your campaigns.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const update = async (id: string, delivery_type: string) => {
    setError("");
    setNotice("");
    try {
      await patchCampaign(id, { delivery_type });
      setNotice("Delivery type saved on the campaign.");
      load();
    } catch {
      setError("The delivery type couldn't be saved.");
    }
  };

  return (
    <div>
      <PageHeader
        title="Delivery Type"
        description="Standard delivery spreads a campaign's budget across the day; accelerated delivery spends as fast as eligible inventory allows."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Delivery Type" },
        ]}
      />
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      {campaigns.length === 0 ? (
        <EmptyState title="No campaigns yet" description="Delivery type is set per campaign once campaigns exist." />
      ) : (
        <DataTable
          columns={[
            { key: "name", label: "Campaign", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
            { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
            {
              key: "delivery_type",
              label: "Delivery type",
              render: (_: unknown, row: Row) => (
                <select
                  className={selectCls}
                  value={row.delivery_type ?? "standard"}
                  onChange={(e) => update(row.id, e.target.value)}
                >
                  <option value="standard">Standard — spread across the day</option>
                  <option value="accelerated">Accelerated — as fast as possible</option>
                </select>
              ),
            },
          ]}
          data={campaigns}
        />
      )}
    </div>
  );
}
