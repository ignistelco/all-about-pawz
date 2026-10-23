"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { PageHeader, StatusBadge, Button } from "@/components/ads/ui";
import { money } from "@/components/ads/ads-data";

// Invoice detail (AB9) — the single ledger row behind the invoice:
// amount, campaign, status, and the Stripe PaymentIntent reference
// the charge settled with.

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

export default function InvoiceDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [txn, setTxn] = useState<Txn | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/ads/billing/transactions");
        if (!res.ok) throw new Error("load_failed");
        const data = await res.json();
        const found = (data.transactions ?? []).find((t: Txn) => t.id === id);
        if (!found) throw new Error("not_found");
        setTxn(found);
      } catch {
        setError("This invoice couldn't be found on your account's ledger.");
      }
    })();
  }, [id]);

  if (error) {
    return (
      <div>
        <PageHeader title="Invoice" description="" />
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      </div>
    );
  }
  if (!txn) return <PageHeader title="Invoice" description="Loading…" />;

  const badge =
    txn.status === "succeeded"
      ? { status: "completed", label: "Paid" }
      : txn.status === "pending"
        ? { status: "draft", label: "Pending" }
        : { status: "paused", label: "Failed" };

  const rows: Array<[string, React.ReactNode]> = [
    ["Invoice", `INV-${txn.id.slice(0, 8).toUpperCase()}`],
    ["Campaign", txn.campaign_name ?? "Account"],
    ["Type", <span key="t" className="capitalize">{txn.type}</span>],
    ["Amount", money(txn.amount)],
    ["Currency", txn.currency],
    ["Date", new Date(txn.created_at).toLocaleString("en-US")],
    ["Stripe reference", txn.provider_ref ?? "—"],
    ["Status", <StatusBadge key="s" status={badge.status as any} label={badge.label} />],
  ];

  return (
    <div>
      <PageHeader
        title={`Invoice INV-${txn.id.slice(0, 8).toUpperCase()}`}
        description="A billing charge from your advertising ledger."
        actions={<Link href="/ads/billing/transactions"><Button variant="secondary">Back to transactions</Button></Link>}
      />
      <div className="max-w-xl rounded-xl border border-neutral-100 bg-white p-6">
        <dl className="space-y-3 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-center justify-between">
              <dt className="text-neutral-500">{label}</dt>
              <dd className="font-medium text-neutral-900">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
