"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, Button, FormField, StatusToggle } from "@/components/ads/ui";
import { fetchCampaigns, count, type CampaignRow } from "@/components/ads/ads-data";

// Smart Links & Pre-Save (W8) — real short links over ad_smart_links.
// Each link hangs off a campaign; the public /l/[slug] resolver counts
// the click on the row and redirects to the destination. Turning a
// link off stops it resolving immediately.

interface SmartLink {
  id: string;
  campaign_id: string;
  campaign_name: string;
  slug: string;
  destination_url: string;
  title: string;
  clicks: number;
  active: boolean;
  created_at: string;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function SmartLinksManager() {
  const [links, setLinks] = useState<SmartLink[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ campaign_id: "", title: "", destination_url: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/smart-links");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      setLinks(data.links ?? []);
    } catch {
      setError("We couldn't load your smart links.");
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
      const res = await fetch("/api/ads/smart-links", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "create_failed");
      setNotice(`Smart link live at /l/${data.link.slug} — clicks count on the link.`);
      setForm({ ...form, title: "", destination_url: "" });
      load();
    } catch {
      setError("The link couldn't be created. The destination must be a full http(s) URL.");
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (link: SmartLink) => {
    await fetch("/api/ads/smart-links", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: link.id, active: !link.active }),
    }).catch(() => undefined);
    load();
  };

  const remove = async (id: string) => {
    await fetch(`/api/ads/smart-links?id=${id}`, { method: "DELETE" }).catch(() => undefined);
    load();
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-4 text-base font-semibold text-neutral-900">New smart link</h2>
          <div className="space-y-4">
            <FormField label="Campaign">
              <select className={inputCls} value={form.campaign_id} onChange={(e) => setForm({ ...form, campaign_id: e.target.value })}>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Title">
              <input className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Spring pre-save" />
            </FormField>
            <FormField label="Destination URL" description="Where the fan lands — a booking page, a pre-save page, your storefront.">
              <input className={inputCls} value={form.destination_url} onChange={(e) => setForm({ ...form, destination_url: e.target.value })} placeholder="https://aapawz.com/book" />
            </FormField>
            <Button onClick={create} disabled={saving || !form.title || !form.destination_url || !form.campaign_id}>
              {saving ? "Creating…" : "Create link"}
            </Button>
          </div>
        </div>
        <div>
          {links.length === 0 ? (
            <EmptyState
              title="No smart links yet"
              description="Smart links give a campaign one short URL to share anywhere; every click is counted on the link itself."
            />
          ) : (
            <DataTable
              columns={[
                { key: "title", label: "Link", render: (v: string, row: SmartLink) => (
                  <span>
                    <span className="font-medium text-neutral-900">{v}</span>
                    <span className="block text-xs text-neutral-400">/l/{row.slug} · {row.campaign_name}</span>
                  </span>
                ) },
                { key: "destination_url", label: "Destination", render: (v: string) => <span className="text-xs text-neutral-500">{v}</span> },
                { key: "clicks", label: "Clicks", render: (v: number) => count(v) },
                { key: "active", label: "Live", render: (_: unknown, row: SmartLink) => <StatusToggle active={row.active} onToggle={() => toggle(row)} /> },
                { key: "actions", label: "", render: (_: unknown, row: SmartLink) => (
                  <button className="text-xs font-medium text-red-500 hover:underline" onClick={() => remove(row.id)}>Delete</button>
                ) },
              ]}
              data={links}
            />
          )}
        </div>
      </div>
    </div>
  );
}
