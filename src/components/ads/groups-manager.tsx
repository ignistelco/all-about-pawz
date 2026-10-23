"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, Button, FormField, StatusBadge } from "@/components/ads/ui";
import { fetchCampaigns, type CampaignRow } from "@/components/ads/ads-data";

// Ad Group Setup (Y12) — the group-level store over
// ad_campaign_groups (via /api/ads/groups). Ads v2: a group is a
// creative organizer inside one campaign; placements, targeting,
// and budgets live on the CAMPAIGN (the table shows them as
// read-through context from the parent campaign). The campaign
// wizard creates the primary group; this surface manages all of
// them — create, pause, delete.

interface Group {
  id: string;
  campaign_id: string;
  campaign_name: string;
  name: string;
  budget: number | null;
  placements: string[] | null;
  targeting: Record<string, unknown> | null;
  delivery_type: string | null;
  creative_count?: number;
  status: string;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function GroupsManager({ campaignId: fixedCampaignId }: { campaignId?: string }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ campaign_id: fixedCampaignId ?? "", name: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const url = fixedCampaignId ? `/api/ads/groups?campaign_id=${fixedCampaignId}` : "/api/ads/groups";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      setGroups(data.groups ?? []);
    } catch {
      setError("We couldn't load your ad groups.");
    }
  }, [fixedCampaignId]);

  useEffect(() => {
    load();
    if (!fixedCampaignId) {
      fetchCampaigns()
        .then((rows) => {
          setCampaigns(rows);
          if (rows[0]) setForm((f) => ({ ...f, campaign_id: rows[0].id }));
        })
        .catch(() => undefined);
    }
  }, [load, fixedCampaignId]);

  const create = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/groups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          campaign_id: form.campaign_id,
          name: form.name,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "create_failed");
      setNotice("Ad group created — add creatives to it from the Creative Library. Placements, targeting, and budget are set on the campaign.");
      setForm({ ...form, name: "" });
      load();
    } catch {
      setError("The ad group couldn't be created.");
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (id: string, status: string) => {
    await fetch("/api/ads/groups", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, status }),
    }).catch(() => undefined);
    load();
  };

  const remove = async (id: string) => {
    await fetch(`/api/ads/groups?id=${id}`, { method: "DELETE" }).catch(() => undefined);
    load();
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-4 text-base font-semibold text-neutral-900">New ad group</h2>
          <div className="space-y-4">
            {!fixedCampaignId && (
              <FormField label="Campaign">
                <select className={inputCls} value={form.campaign_id} onChange={(e) => setForm({ ...form, campaign_id: e.target.value })}>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </FormField>
            )}
            <FormField label="Group name">
              <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Memphis dog owners" />
            </FormField>
            <p className="text-xs leading-relaxed text-neutral-500">
              Groups organize a campaign&rsquo;s creatives. Placements, targeting, and budget are
              set once on the campaign itself and apply to every group in it.
            </p>
            <Button onClick={create} disabled={saving || !form.name || !form.campaign_id}>
              {saving ? "Creating…" : "Create ad group"}
            </Button>
          </div>
        </div>
        <div>
          {groups.length === 0 ? (
            <EmptyState
              title="No ad groups yet"
              description="Ad groups organize a campaign's creatives. Campaign creation makes the first group automatically."
            />
          ) : (
            <DataTable
              columns={[
                { key: "name", label: "Ad group", render: (v: string, row: Group) => (
                  <span>
                    <span className="font-medium text-neutral-900">{v}</span>
                    {!fixedCampaignId && <span className="block text-xs text-neutral-400">{row.campaign_name}</span>}
                  </span>
                ) },
                { key: "creative_count", label: "Creatives", render: (v: number | undefined) => String(v ?? 0) },
                { key: "placements", label: "Placements (campaign)", render: (v: string[] | null) => (v && v.length ? v.join(", ") : "All") },
                {
                  key: "targeting",
                  label: "Targeting (campaign)",
                  render: (v: Record<string, unknown> | null) => {
                    const locs = ((v?.locations as string[]) ?? []).join(", ");
                    return locs || "Everywhere";
                  },
                },
                { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
                {
                  key: "actions",
                  label: "",
                  render: (_: unknown, row: Group) => (
                    <span className="flex gap-2">
                      {row.status === "active" ? (
                        <button className="text-xs font-medium text-neutral-500 hover:underline" onClick={() => setStatus(row.id, "paused")}>Pause</button>
                      ) : (
                        <button className="text-xs font-medium text-emerald-600 hover:underline" onClick={() => setStatus(row.id, "active")}>Activate</button>
                      )}
                      <button className="text-xs font-medium text-red-500 hover:underline" onClick={() => remove(row.id)}>Delete</button>
                    </span>
                  ),
                },
              ]}
              data={groups}
            />
          )}
        </div>
      </div>
    </div>
  );
}
