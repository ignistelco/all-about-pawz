"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader, MetricCard, StatusBadge, DataTable, EmptyState, Button } from "@/components/ads/ui";
import { money } from "@/components/ads/ads-data";

// Transactions (AB9) — the ad account's real billing ledger from
// ad_transactions, written by the billing run, plus the live unbilled
// position per campaign. "Run billing" collects everything owed (>=
// $0.50 per campaign) against the default payment method. Before BL-5
// this page showed three invented transactions and no charge could
// ever exist.

interface Txn {
  id: string;
  type: string;
  amount: number;
  currency: string;
  status: string;
  provider_ref: string | null;
  campaign_name: string | null;
  created_at: string;
}
interface CampaignBill {
  campaign_id: string;
  name: string;
  spent: number;
  billed: number;
  unbilled: number;
}

export default function TransactionsPage() {
  const [transactions, setTransactions] = useState<Txn[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignBill[]>([]);
  const [totals, setTotals] = useState({ spent: 0, billed: 0, unbilled: 0 });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/billing/transactions");
      if (!res.ok) throw new Error("load_failed");
      const data = await res.json();
      setTransactions(data.transactions ?? []);
      setCampaigns(data.campaigns ?? []);
      setTotals(data.totals ?? { spent: 0, billed: 0, unbilled: 0 });
      setError("");
    } catch {
      setError("We couldn't load your billing ledger — check your connection and refresh.");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const runBilling = async () => {
    setRunning(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/billing/charge", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          data.state === "no_payment_method"
            ? "Add a payment method before running billing — there is no card to charge."
            : "The billing run didn't complete — try again.",
        );
        return;
      }
      setNotice(
        data.charged > 0
          ? `Billing run complete: charged ${money(data.total)} across ${data.charged} campaign${data.charged === 1 ? "" : "s"}${data.failed ? `; ${data.failed} charge${data.failed === 1 ? "" : "s"} failed — see the ledger below` : ""}.`
          : "Billing run complete: nothing was due at or above the $0.50 minimum.",
      );
      await load();
    } catch {
      setError("The billing run didn't complete — try again.");
    } finally {
      setRunning(false);
    }
  };

  const statusBadge = (s: string) =>
    s === "succeeded" ? "completed" : s === "pending" ? "draft" : "paused";

  return (
    <div>
      <PageHeader
        title="Transactions"
        description="Full transaction history for your account, and what is still owed."
        actions={<Button onClick={runBilling} disabled={running}>{running ? "Running billing…" : "Run billing"}</Button>}
      />

      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}
      {notice && (
        <div className="mb-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>
      )}

      <div className="mb-6 grid grid-cols-3 gap-4">
        <MetricCard label="Accrued spend" value={money(totals.spent)} />
        <MetricCard label="Billed" value={money(totals.billed)} />
        <MetricCard label="Unbilled balance" value={money(totals.unbilled)} />
      </div>

      {campaigns.some((c) => c.unbilled > 0) && (
        <div className="mb-8">
          <h2 className="mb-3 text-sm font-semibold text-neutral-900">Unbilled by campaign</h2>
          <DataTable
            columns={[
              { key: "name", label: "Campaign", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
              { key: "spentLabel", label: "Accrued" },
              { key: "billedLabel", label: "Billed" },
              { key: "unbilledLabel", label: "Unbilled" },
            ]}
            data={campaigns
              .filter((c) => c.unbilled > 0)
              .map((c) => ({
                id: c.campaign_id,
                name: c.name,
                spentLabel: money(c.spent),
                billedLabel: money(c.billed),
                unbilledLabel: money(c.unbilled),
              }))}
          />
        </div>
      )}

      <h2 className="mb-3 text-sm font-semibold text-neutral-900">Ledger</h2>
      {transactions.length === 0 ? (
        <EmptyState
          title="No transactions yet"
          description="Charges written by billing runs will appear here with their Stripe references."
        />
      ) : (
        <DataTable
          columns={[
            {
              key: "id", label: "Transaction",
              render: (v: string) => <span className="font-medium text-neutral-900">TXN-{v.slice(0, 8).toUpperCase()}</span>,
            },
            { key: "campaign_name", label: "Campaign", render: (v: string | null) => v ?? "Account" },
            { key: "type", label: "Type", render: (v: string) => <span className="capitalize">{v}</span> },
            { key: "amount", label: "Amount", render: (v: number) => money(v) },
            {
              key: "created_at", label: "Date",
              render: (v: string) =>
                new Date(v).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
            },
            {
              key: "status", label: "Status",
              render: (v: string) => (
                <StatusBadge status={statusBadge(v) as any} label={v === "succeeded" ? "Succeeded" : v === "pending" ? "Pending" : "Failed"} />
              ),
            },
          ]}
          data={transactions}
        />
      )}
    </div>
  );
}
