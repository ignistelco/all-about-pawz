"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader, MetricCard, Button } from "@/components/ads/ui";
import { money } from "@/components/ads/ads-data";

// Billing Overview (O2 Revenue/Spend Snapshot, AB8) — the account's
// real position from the billing ledger: lifetime spend, what has
// been billed, and what is still unbilled per the transactions API.

interface Totals {
  spent: number;
  billed: number;
  unbilled: number;
}

export default function BillingOverviewPage() {
  const [totals, setTotals] = useState<Totals | null>(null);
  const [txnCount, setTxnCount] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/ads/billing/transactions")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        setTotals(d.totals ?? { spent: 0, billed: 0, unbilled: 0 });
        setTxnCount((d.transactions ?? []).length);
      })
      .catch(() => setError("We couldn't load your billing summary."));
  }, []);

  return (
    <div>
      <PageHeader
        title="Billing"
        description="Your ad account's spend position — what delivery has accrued, what billing has collected, and what is still owed."
        breadcrumbs={[{ label: "Ad Center", href: "/ads" }, { label: "Billing" }]}
        actions={
          <Link href="/ads/billing/transactions">
            <Button variant="secondary">View transactions</Button>
          </Link>
        }
      />
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard label="Lifetime spend" value={totals ? money(totals.spent) : "—"} />
        <MetricCard label="Billed" value={totals ? money(totals.billed) : "—"} />
        <MetricCard label="Unbilled balance" value={totals ? money(totals.unbilled) : "—"} />
        <MetricCard label="Ledger entries" value={txnCount} />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {[
          { title: "Invoices", body: "Billing runs and their invoices.", href: "/ads/billing/invoices" },
          { title: "Payment methods", body: "The cards billing charges — a default is required to run billing.", href: "/ads/billing/payment-methods" },
          { title: "Rebates", body: "Rebate offers that reduce what you owe.", href: "/ads/billing/rebates" },
        ].map((c) => (
          <Link key={c.href} href={c.href} className="rounded-xl border border-neutral-200 bg-white p-5 transition-colors hover:border-neutral-300">
            <h3 className="text-sm font-semibold text-neutral-900">{c.title}</h3>
            <p className="mt-1 text-sm text-neutral-500">{c.body}</p>
          </Link>
        ))}
      </div>
      <p className="mt-6 text-sm text-neutral-500">
        This is ad spend, not revenue: the platform does not attribute store revenue to campaigns,
        so no revenue or ROAS figure is shown anywhere in the Ad Center.
      </p>
    </div>
  );
}
