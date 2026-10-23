"use client";

import { useEffect, useState } from "react";
import { PageHeader, StatusBadge, DataTable, EmptyState } from "@/components/ads/ui";
import { money } from "@/components/ads/ads-data";

// Invoices (AB9) — an invoice here is a billing-run charge from the
// real ledger (ad_transactions, type 'charge'): one row per campaign
// charge, with its Stripe reference on the detail page. Before BL-5
// the page listed three invented invoices; no invoice could exist
// because no charge was ever written.

interface Txn {
  id: string;
  amount: number;
  status: string;
  campaign_name: string | null;
  created_at: string;
}

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState<Txn[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/ads/billing/transactions");
        if (!res.ok) throw new Error("load_failed");
        const data = await res.json();
        setInvoices(
          (data.transactions ?? []).filter((t: Txn & { type: string }) => t.type === "charge"),
        );
      } catch {
        setError("We couldn't load your invoices — check your connection and refresh.");
      }
    })();
  }, []);

  const badge = (s: string) =>
    s === "succeeded"
      ? { status: "completed", label: "Paid" }
      : s === "pending"
        ? { status: "draft", label: "Pending" }
        : { status: "paused", label: "Failed" };

  return (
    <div>
      <PageHeader title="Invoices" description="One invoice per billing charge, from your account's ledger." />

      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {invoices.length === 0 ? (
        <EmptyState
          title="No invoices yet"
          description="When a billing run charges accrued spend, the charge appears here as an invoice."
        />
      ) : (
        <DataTable
          columns={[
            {
              key: "id", label: "Invoice",
              render: (v: string) => <span className="font-medium text-neutral-900">INV-{v.slice(0, 8).toUpperCase()}</span>,
            },
            { key: "campaign_name", label: "Campaign", render: (v: string | null) => v ?? "Account" },
            {
              key: "created_at", label: "Date",
              render: (v: string) =>
                new Date(v).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
            },
            { key: "amount", label: "Amount", render: (v: number) => money(v) },
            {
              key: "status", label: "Status",
              render: (v: string) => {
                const b = badge(v);
                return <StatusBadge status={b.status as any} label={b.label} />;
              },
            },
          ]}
          data={invoices}
          rowHref={(row) => `/ads/billing/invoices/${row.id}`}
        />
      )}
    </div>
  );
}
