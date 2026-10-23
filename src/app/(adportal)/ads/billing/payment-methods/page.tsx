"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader, DataTable, EmptyState, Button } from "@/components/ads/ui";

// Payment Methods (AB8) — the ad account's real saved cards from
// ad_payment_methods (written through Stripe SetupIntents; the cards
// themselves live in Stripe, this table holds brand/last4/default).
// Set-default and Remove run the billing API. Before BL-5 this page
// rendered two invented cards and no payment method could ever exist.

interface Method {
  id: string;
  brand: string | null;
  last4: string | null;
  method_type: string;
  is_default: boolean | null;
  created_at: string;
}

export default function PaymentMethodsPage() {
  const [methods, setMethods] = useState<Method[]>([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/billing/payment-methods");
      if (!res.ok) throw new Error("load_failed");
      const data = await res.json();
      setMethods(data.payment_methods ?? []);
      setError("");
    } catch {
      setError("We couldn't load your payment methods — check your connection and refresh.");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const act = async (id: string, action: "default" | "remove") => {
    setBusyId(id);
    try {
      const res = action === "default"
        ? await fetch(`/api/ads/billing/payment-methods/${id}/default`, { method: "POST" })
        : await fetch(`/api/ads/billing/payment-methods/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("action_failed");
      await load();
    } catch {
      setError("That action didn't go through — the list has been refreshed.");
      await load();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Payment Methods"
        description="The cards your advertising bills to. Charges run against the default card."
        actions={<Link href="/ads/billing/payment-methods/add"><Button>Add Payment Method</Button></Link>}
      />

      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {methods.length === 0 ? (
        <EmptyState
          title="No payment methods yet"
          description="Add a card so accrued advertising spend can be billed. Without one, campaigns serve but can never be charged."
          action={<Link href="/ads/billing/payment-methods/add" className="text-sm font-medium text-neutral-900 underline">Add a payment method</Link>}
        />
      ) : (
        <DataTable
          columns={[
            {
              key: "method", label: "Method",
              render: (_: any, row: Method) => (
                <span className="font-medium capitalize text-neutral-900">
                  {row.brand ?? row.method_type} {row.last4 ? `ending ${row.last4}` : ""}
                </span>
              ),
            },
            { key: "method_type", label: "Type", render: (v: string) => <span className="capitalize">{v}</span> },
            { key: "is_default", label: "Default", render: (_: any, row: Method) => (row.is_default ? "Yes" : "No") },
            {
              key: "added", label: "Added",
              render: (_: any, row: Method) =>
                new Date(row.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
            },
            {
              key: "actions", label: "",
              render: (_: any, row: Method) => (
                <div className="flex items-center gap-2">
                  {!row.is_default && (
                    <button
                      onClick={() => act(row.id, "default")}
                      disabled={busyId === row.id}
                      className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                    >
                      Set default
                    </button>
                  )}
                  <button
                    onClick={() => act(row.id, "remove")}
                    disabled={busyId === row.id}
                    className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    Remove
                  </button>
                </div>
              ),
            },
          ]}
          data={methods}
        />
      )}
    </div>
  );
}
