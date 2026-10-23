"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader, Button, FormField } from "@/components/ads/ui";

// Start verification — files a real verification request through
// POST /api/ads/verification (a row in ad_account_verifications,
// status 'pending', the submitted details in `documents`). Before
// ship-ads (2026-10-23) this page rendered invented template rows
// ("Item 1/2/3") and filed nothing.

export default function StartVerificationPage() {
  const router = useRouter();
  const [businessName, setBusinessName] = useState("");
  const [website, setWebsite] = useState("");
  const [kind, setKind] = useState("business");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/ads/verification", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          business_name: businessName,
          website: website || undefined,
          kind,
          notes: notes || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.error === "already_verified") {
          router.push("/ads/account/verification");
          return;
        }
        throw new Error(data.error ?? "submit_failed");
      }
      router.push("/ads/account/verification/status");
    } catch {
      setError("Your verification couldn't be submitted — check the details and try again.");
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Start Verification"
        description="Tell us about the business behind this ad account. The platform team reviews each submission; the outcome lands on your verification status page."
      />
      <form onSubmit={submit} className="mx-auto max-w-lg rounded-xl border border-neutral-100 bg-white p-6">
        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        )}
        <div className="space-y-4">
          <FormField label="Business name">
            <input
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              required
              placeholder="Your registered business name"
              className="w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900"
            />
          </FormField>
          <FormField label="Business website">
            <input
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="https://..."
              className="w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900"
            />
          </FormField>
          <FormField label="Verification type">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              className="w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900"
            >
              <option value="business">Business verification</option>
              <option value="advertiser">Advertiser identity</option>
              <option value="agency">Agency verification</option>
            </select>
          </FormField>
          <FormField label="Anything the review team should know (optional)">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900"
            />
          </FormField>
        </div>
        <div className="mt-6 flex items-center justify-end gap-3">
          <Button type="submit" disabled={busy || !businessName.trim()}>
            {busy ? "Submitting…" : "Submit for review"}
          </Button>
        </div>
      </form>
    </div>
  );
}
