"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, Button, FormField, StatusBadge } from "@/components/ads/ui";
import { fetchCampaigns, type CampaignRow } from "@/components/ads/ads-data";

// Direct Sponsor Campaign Manager (U18) — sponsor records over
// ad_sponsor_campaigns: the sponsor's identity, logo, link, and the
// disclosure that runs with the campaign, plus flight dates and the
// lifecycle status. Before this surface the table had no UI at all.

interface Sponsor {
  id: string;
  campaign_id: string;
  campaign_name: string;
  sponsor_name: string;
  sponsor_logo_url: string | null;
  sponsor_url: string | null;
  disclosure: string | null;
  starts_at: string | null;
  ends_at: string | null;
  status: string;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function SponsorsManager() {
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ campaign_id: "", sponsor_name: "", sponsor_url: "", disclosure: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/sponsors");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      setSponsors(data.sponsors ?? []);
    } catch {
      setError("We couldn't load your sponsor campaigns.");
    }
  }, []);

  useEffect(() => {
    load();
    fetchCampaigns()
      .then((rows) => {
        setCampaigns(rows);
        if (rows[0]) setForm((f) => ({ ...f, campaign_id: rows[0].id }));
      })
      .catch(() => undefined);
  }, [load]);

  const create = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/sponsors", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          campaign_id: form.campaign_id,
          sponsor_name: form.sponsor_name,
          sponsor_url: form.sponsor_url || null,
          disclosure: form.disclosure || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "create_failed");
      setNotice("Sponsor record created as a draft — activate it when the sponsorship goes live.");
      setForm({ ...form, sponsor_name: "", sponsor_url: "", disclosure: "" });
      load();
    } catch {
      setError("The sponsor record couldn't be created.");
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (id: string, status: string) => {
    await fetch("/api/ads/sponsors", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, status }),
    }).catch(() => undefined);
    load();
  };

  const remove = async (id: string) => {
    await fetch(`/api/ads/sponsors?id=${id}`, { method: "DELETE" }).catch(() => undefined);
    load();
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-4 text-base font-semibold text-neutral-900">New sponsor record</h2>
          <div className="space-y-4">
            <FormField label="Campaign">
              <select className={inputCls} value={form.campaign_id} onChange={(e) => setForm({ ...form, campaign_id: e.target.value })}>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Sponsor name">
              <input className={inputCls} value={form.sponsor_name} onChange={(e) => setForm({ ...form, sponsor_name: e.target.value })} placeholder="Memphis Pet Supply Co." />
            </FormField>
            <FormField label="Sponsor URL">
              <input className={inputCls} value={form.sponsor_url} onChange={(e) => setForm({ ...form, sponsor_url: e.target.value })} placeholder="https://…" />
            </FormField>
            <FormField label="Disclosure" description="The sponsorship disclosure that runs with the ad, e.g. “Sponsored by Memphis Pet Supply Co.”">
              <input className={inputCls} value={form.disclosure} onChange={(e) => setForm({ ...form, disclosure: e.target.value })} />
            </FormField>
            <Button onClick={create} disabled={saving || !form.sponsor_name || !form.campaign_id}>
              {saving ? "Creating…" : "Create sponsor record"}
            </Button>
          </div>
        </div>
        <div>
          {sponsors.length === 0 ? (
            <EmptyState
              title="No sponsor campaigns yet"
              description="Direct sponsorships attach a sponsor's identity and disclosure to one of your campaigns."
            />
          ) : (
            <DataTable
              columns={[
                { key: "sponsor_name", label: "Sponsor", render: (v: string, row: Sponsor) => (
                  <span>
                    <span className="font-medium text-neutral-900">{v}</span>
                    <span className="block text-xs text-neutral-400">{row.campaign_name}</span>
                  </span>
                ) },
                { key: "disclosure", label: "Disclosure", render: (v: string | null) => v ?? "—" },
                { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
                {
                  key: "actions",
                  label: "",
                  render: (_: unknown, row: Sponsor) => (
                    <span className="flex gap-2">
                      {row.status !== "active" && (
                        <button className="text-xs font-medium text-emerald-600 hover:underline" onClick={() => setStatus(row.id, "active")}>Activate</button>
                      )}
                      {row.status === "active" && (
                        <button className="text-xs font-medium text-neutral-500 hover:underline" onClick={() => setStatus(row.id, "paused")}>Pause</button>
                      )}
                      <button className="text-xs font-medium text-red-500 hover:underline" onClick={() => remove(row.id)}>Delete</button>
                    </span>
                  ),
                },
              ]}
              data={sponsors}
            />
          )}
        </div>
      </div>
    </div>
  );
}
