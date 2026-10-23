"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AddCardForm, { stripeJsAvailable } from "@/components/pawz/AddCardForm";

// Add Payment Method (AB8) — the raw card inputs that used to sit here
// collected numbers into the void. The real flow: POST
// /api/ads/billing/setup-intent mints a SetupIntent on the ad account's
// Stripe customer; Stripe Elements (AddCardForm) confirms the card
// straight to Stripe; the confirmed payment-method id is saved to
// ad_payment_methods via POST /api/ads/billing/payment-methods.

export default function AddPaymentMethodPage() {
  const router = useRouter();
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/ads/billing/setup-intent", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.clientSecret) {
          throw new Error(data.error ?? "setup_failed");
        }
        if (!cancelled) setClientSecret(data.clientSecret as string);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Card setup is unavailable right now.");
        }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const onSaved = async (paymentMethodId: string) => {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/ads/billing/payment-methods", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payment_method_id: paymentMethodId }),
      });
      if (!res.ok) throw new Error("save_failed");
      router.push("/ads/billing/payment-methods");
    } catch {
      setError("The card was confirmed with Stripe but couldn't be saved to your account — try again.");
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-900">Add Payment Method</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Securely add a card to your advertising account. It becomes the rail your accrued spend is billed against.
        </p>
      </div>
      <div className="mx-auto max-w-lg rounded-xl border border-neutral-100 bg-white p-6">
        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        )}
        {saving ? (
          <p className="text-sm text-neutral-500">Saving your card…</p>
        ) : clientSecret ? (
          <AddCardForm
            clientSecret={clientSecret}
            onSaved={onSaved}
            onCancel={() => router.push("/ads/billing/payment-methods")}
          />
        ) : !stripeJsAvailable() ? (
          <p className="text-sm text-neutral-500">Card entry is unavailable right now — please try again later.</p>
        ) : (
          !error && <p className="text-sm text-neutral-500">Preparing secure card entry…</p>
        )}
      </div>
    </div>
  );
}
