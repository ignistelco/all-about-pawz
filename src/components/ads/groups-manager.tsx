"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, Button, FormField, StatusBadge } from "@/components/ads/ui";
import { fetchCampaigns, money, type CampaignRow } from "@/components/ads/ads-data";

// Ad Group Setup (Y12) — the group-level store over ad_groups (via
// /api/ads/groups). Groups carry the placements + targeting serve
// evaluates, plus their own budget, delivery type, and frequency
// capping document. The campaign wizard creates the primary group;
// this surface manages all of them.

interface Group {
  id: string;
  campaign_id: string;
  campaign_name: string;
  name: string;
  budget: number | null;
  placements: string[] | null;
  targeting: Record<string, unknown> | null;
  delivery_type: string | null;
  status: string;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function GroupsManager({ campaignId: fixedCampaignId }: { campaignId?: string }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [placementKeys, setPlacementKeys] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ campaign_id: fixedCampaignId ?? "", name: "", budget: 25, placements: [] as string[], locations: "" });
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
    fetch("/api/ads/placements")
      .then((r) => r.json())
      .then((d) => setPlacementKeys((d.placements ?? []).filter((p: { active: boolean }) => p.active).map((p: { key: string }) => p.key)))
      .catch(() => undefined);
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
          budget: form.budget,
          placements: form.placements.length ? form.placements : null,
          targeting: {
            locations: form.locations.split(",").map((s) => s.trim()).filter(Boolean),
            languages: [],
            devices: [],
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "create_failed");
      setNotice("Ad group created — serve evaluates its placements and targeting on the next request.");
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

  const togglePlacement = (key: string) => {
    setForm((f) => ({
      ...f,
      placements: f.placements.includes(key) ? f.placements.filter((p) => p !== key) : [...f.placements, key],
    }));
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
            <FormField label="Group budget ($)">
              <input className={inputCls} type="number" min={0} value={form.budget} onChange={(e) => setForm({ ...form, budget: Number(e.target.value) })} />
            </FormField>
            <FormField label="Locations (comma separated)">
              <input className={inputCls} value={form.locations} onChange={(e) => setForm({ ...form, locations: e.target.value })} placeholder="Memphis" />
            </FormField>
            <FormField label="Placements">
              <div className="flex flex-wrap gap-2">
                {placementKeys.map((key) => (
                  <button
                    key={key}
                    onClick={() => togglePlacement(key)}
                    className={`rounded-full px-3 py-1 text-xs font-medium ${form.placements.includes(key) ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-500"}`}
                  >
                    {key}
                  </button>
                ))}
                {placementKeys.length === 0 && <span className="text-sm text-neutral-400">All placements</span>}
              </div>
            </FormField>
            <Button onClick={create} disabled={saving || !form.name || !form.campaign_id}>
              {saving ? "Creating…" : "Create ad group"}
            </Button>
          </div>
        </div>
        <div>
          {groups.length === 0 ? (
            <EmptyState
              title="No ad groups yet"
              description="Ad groups hold the placements and targeting serve evaluates. Campaign creation makes the first group automatically."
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
                { key: "budget", label: "Budget", render: (v: number | null) => (v == null ? "Campaign budget" : money(v)) },
                { key: "placements", label: "Placements", render: (v: string[] | null) => (v && v.length ? v.join(", ") : "All") },
                {
                  key: "targeting",
                  label: "Targeting",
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
