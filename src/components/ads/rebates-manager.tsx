"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, Button, FormField, StatusBadge } from "@/components/ads/ui";
import { fetchCampaigns, money, type CampaignRow } from "@/components/ads/ads-data";

// Rebate Offer System (Y11) — real offers over ad_rebates. A rebate is
// a percent-off, fixed-credit, or bonus-impressions offer on the ad
// account, optionally scoped to one campaign, with the lifecycle the
// advertiser controls (draft → active → paused → ended). The billing
// desk renders the same rows at /ads/billing/rebates.

interface Rebate {
  id: string;
  name: string;
  rebate_type: string;
  amount: number | null;
  percent: number | null;
  status: string;
  campaign_id: string | null;
  campaign_name: string | null;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

const TYPE_LABELS: Record<string, string> = {
  percent_off: "Percent off spend",
  fixed_credit: "Fixed account credit",
  bonus_impressions: "Bonus impressions",
};

export function RebatesManager() {
  const [rebates, setRebates] = useState<Rebate[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    name: "",
    rebate_type: "percent_off",
    percent: 10,
    amount: 25,
    campaign_id: "",
  });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/rebates");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      setRebates(data.rebates ?? []);
    } catch {
      setError("We couldn't load your rebate offers.");
    }
  }, []);

  useEffect(() => {
    load();
    fetchCampaigns().then(setCampaigns).catch(() => undefined);
  }, [load]);

  const create = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/rebates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          rebate_type: form.rebate_type,
          percent: form.rebate_type === "percent_off" ? form.percent : null,
          amount: form.rebate_type === "percent_off" ? null : form.amount,
          campaign_id: form.campaign_id || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "create_failed");
      setNotice("Rebate offer created as a draft — activate it when it should apply.");
      setForm({ ...form, name: "" });
      load();
    } catch {
      setError("The rebate couldn't be created. Check the name and value.");
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (id: string, status: string) => {
    await fetch("/api/ads/rebates", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, status }),
    }).catch(() => undefined);
    load();
  };

  const remove = async (id: string) => {
    await fetch(`/api/ads/rebates?id=${id}`, { method: "DELETE" }).catch(() => undefined);
    load();
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-4 text-base font-semibold text-neutral-900">New rebate offer</h2>
          <div className="space-y-4">
            <FormField label="Offer name">
              <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Spring grooming push" />
            </FormField>
            <FormField label="Type">
              <select className={inputCls} value={form.rebate_type} onChange={(e) => setForm({ ...form, rebate_type: e.target.value })}>
                {Object.entries(TYPE_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </FormField>
            {form.rebate_type === "percent_off" ? (
              <FormField label="Percent off">
                <input className={inputCls} type="number" min={1} max={100} value={form.percent} onChange={(e) => setForm({ ...form, percent: Number(e.target.value) })} />
              </FormField>
            ) : (
              <FormField label={form.rebate_type === "fixed_credit" ? "Credit amount ($)" : "Bonus impressions"}>
                <input className={inputCls} type="number" min={1} value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} />
              </FormField>
            )}
            <FormField label="Campaign (optional)">
              <select className={inputCls} value={form.campaign_id} onChange={(e) => setForm({ ...form, campaign_id: e.target.value })}>
                <option value="">Whole account</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </FormField>
            <Button onClick={create} disabled={saving || !form.name}>
              {saving ? "Creating…" : "Create offer"}
            </Button>
          </div>
        </div>
        <div>
          {rebates.length === 0 ? (
            <EmptyState
              title="No rebate offers yet"
              description="Rebate offers you create appear here and on the billing desk. Nothing is charged or credited until an offer is active."
            />
          ) : (
            <DataTable
              columns={[
                { key: "name", label: "Offer", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
                { key: "rebate_type", label: "Type", render: (v: string) => TYPE_LABELS[v] ?? v },
                {
                  key: "value",
                  label: "Value",
                  render: (_: unknown, row: Rebate) =>
                    row.rebate_type === "percent_off"
                      ? `${row.percent ?? 0}%`
                      : row.rebate_type === "fixed_credit"
                        ? money(row.amount)
                        : `${(row.amount ?? 0).toLocaleString()} impressions`,
                },
                { key: "campaign_name", label: "Scope", render: (v: string | null) => v ?? "Whole account" },
                { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
                {
                  key: "actions",
                  label: "",
                  render: (_: unknown, row: Rebate) => (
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
              data={rebates}
            />
          )}
        </div>
      </div>
    </div>
  );
}
