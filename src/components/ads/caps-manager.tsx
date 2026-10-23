"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, Button, FormField, StatusBadge } from "@/components/ads/ui";
import { fetchCampaignDetail, patchCampaign } from "@/components/ads/ads-data";

// Frequency Capping (Y14/U16) — the cap store serve enforces
// (ad_frequency_caps, scope 'user'). This surface lists every cap on
// the account's campaigns from GET /api/ads/frequency-caps and edits a
// campaign's cap through the campaign PATCH — the same write serve
// reads, so a change here changes delivery immediately.

interface Cap {
  id: string;
  campaign_id: string;
  campaign_name: string;
  campaign_status: string;
  scope: string;
  max_impressions: number;
  window_hours: number;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function CapsManager() {
  const [caps, setCaps] = useState<Cap[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<string>("");
  const [max, setMax] = useState(3);
  const [windowHours, setWindowHours] = useState(24);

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

  const beginEdit = async (campaignId: string) => {
    setEditing(campaignId);
    try {
      const detail = await fetchCampaignDetail(campaignId);
      const cap = (detail?.frequency_caps ?? [])[0];
      if (cap) {
        setMax(cap.max_impressions ?? 3);
        setWindowHours(cap.window_hours ?? 24);
      }
    } catch {
      /* defaults stay */
    }
  };

  const save = async (campaignId: string) => {
    setError("");
    setNotice("");
    try {
      await patchCampaign(campaignId, {
        frequency_cap: { max_impressions: max, window_hours: windowHours },
      });
      setNotice("Frequency cap saved — serve enforces it on the next request.");
      setEditing("");
      load();
    } catch {
      setError("The cap couldn't be saved.");
    }
  };

  const clear = async (campaignId: string) => {
    try {
      await patchCampaign(campaignId, { frequency_cap: null });
      setNotice("Frequency cap removed.");
      load();
    } catch {
      setError("The cap couldn't be removed.");
    }
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      {caps.length === 0 ? (
        <EmptyState
          title="No frequency caps set"
          description="Caps limit how many times one viewer sees a campaign in a time window. Set one when creating a campaign, or from the campaign's edit page — serve enforces it per viewer."
        />
      ) : (
        <DataTable
          columns={[
            { key: "campaign_name", label: "Campaign", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
            { key: "campaign_status", label: "Campaign status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
            { key: "max_impressions", label: "Max impressions", render: (v: number) => `${v} per viewer` },
            { key: "window_hours", label: "Window", render: (v: number) => `${v} hours` },
            {
              key: "actions",
              label: "",
              render: (_: unknown, row: Cap) => (
                <span className="flex gap-2">
                  <button className="text-xs font-medium text-neutral-600 hover:underline" onClick={() => beginEdit(row.campaign_id)}>Edit</button>
                  <button className="text-xs font-medium text-red-500 hover:underline" onClick={() => clear(row.campaign_id)}>Remove</button>
                </span>
              ),
            },
          ]}
          data={caps}
        />
      )}
      {editing && (
        <div className="mt-6 max-w-md rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-4 text-base font-semibold text-neutral-900">Edit cap</h2>
          <div className="space-y-4">
            <FormField label="Max impressions per viewer">
              <input className={inputCls} type="number" min={1} value={max} onChange={(e) => setMax(Number(e.target.value))} />
            </FormField>
            <FormField label="Window (hours)">
              <input className={inputCls} type="number" min={1} value={windowHours} onChange={(e) => setWindowHours(Number(e.target.value))} />
            </FormField>
            <div className="flex gap-2">
              <Button onClick={() => save(editing)}>Save cap</Button>
              <Button variant="secondary" onClick={() => setEditing("")}>Cancel</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
