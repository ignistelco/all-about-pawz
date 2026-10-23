"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader, MetricCard, FormField, Button } from "@/components/ads/ui";
import { money } from "@/components/ads/ads-data";

// Ad Account (AB1) — the account ad_accounts holds for this
// organization: name (editable — the account API is the table's first
// writer outside provisioning), status, tier, verification, and the
// billing summary. The page was an empty shell before BL-5.

interface AccountData {
  account: {
    id: string;
    name: string;
    status: string;
    verified: boolean | null;
    tier: string;
    organization_name: string | null;
    created_at: string;
  } | null;
  billing: {
    payment_methods: number;
    has_default: boolean;
    unbilled_total: number;
    campaign_count: number;
    active_campaigns: number;
  };
}

const inputCls = "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export default function AccountPage() {
  const [data, setData] = useState<AccountData | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/account");
      if (!res.ok) throw new Error("load_failed");
      const d = (await res.json()) as AccountData;
      setData(d);
      setName(d.account?.name ?? "");
      setError("");
    } catch {
      setError("We couldn't load your ad account — check your connection and refresh.");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!name.trim()) return;
    setSaving(true);
    setSaved(false);
    try {
      const res = await fetch("/api/ads/account", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      if (!res.ok) throw new Error("save_failed");
      setSaved(true);
      await load();
    } catch {
      setError("The account name couldn't be saved — try again.");
    } finally {
      setSaving(false);
    }
  };

  if (!data) {
    return (
      <div>
        <PageHeader title="Ad Account" description="" />
        {error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        ) : (
          <p className="text-sm text-neutral-400">Loading account…</p>
        )}
      </div>
    );
  }

  const account = data.account;

  return (
    <div>
      <PageHeader title="Ad Account" description="The advertising account for your organization." />

      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      <div className="mb-6 grid grid-cols-4 gap-4">
        <MetricCard label="Campaigns" value={String(data.billing.campaign_count)} sub={`${data.billing.active_campaigns} active`} />
        <MetricCard label="Payment methods" value={String(data.billing.payment_methods)} sub={data.billing.has_default ? "Default set" : "No default"} />
        <MetricCard label="Unbilled balance" value={money(data.billing.unbilled_total)} />
        <MetricCard label="Account status" value={account?.status ?? "—"} sub={account?.verified ? "Verified" : "Not verified"} />
      </div>

      <div className="max-w-2xl rounded-xl border border-neutral-100 bg-white p-6">
        <div className="space-y-4">
          <FormField label="Account name">
            <div className="flex gap-3">
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
              <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
            </div>
          </FormField>
          {saved && <p className="text-sm text-emerald-600">Saved.</p>}
          <dl className="space-y-2 pt-2 text-sm">
            <div className="flex justify-between"><dt className="text-neutral-500">Organization</dt><dd className="font-medium text-neutral-900">{account?.organization_name ?? "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-neutral-500">Tier</dt><dd className="font-medium capitalize text-neutral-900">{account?.tier ?? "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-neutral-500">Status</dt><dd className="font-medium capitalize text-neutral-900">{account?.status ?? "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-neutral-500">Verified</dt><dd className="font-medium text-neutral-900">{account?.verified ? "Yes" : "No"}</dd></div>
            <div className="flex justify-between"><dt className="text-neutral-500">Account since</dt><dd className="font-medium text-neutral-900">{account ? new Date(account.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—"}</dd></div>
          </dl>
        </div>
      </div>

      <div className="mt-6 flex gap-3">
        <Link href="/ads/onboarding"><Button variant="secondary">Ad Center setup</Button></Link>
        <Link href="/ads/billing/payment-methods"><Button variant="secondary">Payment methods</Button></Link>
        <Link href="/ads/billing/transactions"><Button variant="secondary">Billing & transactions</Button></Link>
      </div>
    </div>
  );
}
