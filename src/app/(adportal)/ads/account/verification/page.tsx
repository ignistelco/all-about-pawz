"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeader, Button, EmptyState } from "@/components/ads/ui";

// Verification — the advertiser's real business-verification state
// from GET /api/ads/verification (ad_account_verifications +
// ad_accounts.verified). Before ship-ads (2026-10-23) this page was a
// hollow shell and its start/status pages rendered invented template
// rows; the onboarding wizard's "complete it from your account page"
// step lands here, so this surface is the one that has to be real.

interface Latest {
  id: string;
  kind: string;
  status: string;
  notes: string | null;
  documents: { business_name?: string; website?: string } | null;
  reviewed_at: string | null;
  created_at: string;
}

interface State {
  verified: boolean;
  account: { id: string; name: string } | null;
  latest: Latest | null;
}

export default function VerificationPage() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/ads/verification");
        if (!res.ok) throw new Error("load_failed");
        setState(await res.json());
      } catch {
        setError("We couldn't load your verification status — check your connection and refresh.");
      }
    })();
  }, []);

  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  return (
    <div>
      <PageHeader
        title="Verification"
        description="Business verification status and process. Verification enables full ad delivery and payment features."
      />
      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}
      {!state && !error && <p className="text-sm text-neutral-500">Loading your verification status…</p>}

      {state && state.verified && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
          <p className="font-semibold text-emerald-900">Your business is verified</p>
          <p className="mt-1 text-sm text-emerald-800">
            {state.account?.name ?? "Your ad account"} completed business verification
            {state.latest?.reviewed_at ? ` on ${fmt(state.latest.reviewed_at)}` : ""}. Full ad
            delivery and payment features are enabled.
          </p>
        </div>
      )}

      {state && !state.verified && state.latest?.status === "pending" && (
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <p className="font-semibold text-neutral-900">Verification in review</p>
          <p className="mt-1 text-sm text-neutral-500">
            You submitted {state.latest.documents?.business_name ?? "your business"} for
            verification on {fmt(state.latest.created_at)}. Reviews are completed by the
            platform team; the outcome will appear here and on the status page.
          </p>
          <div className="mt-4">
            <Link href="/ads/account/verification/status"><Button variant="secondary">View submission</Button></Link>
          </div>
        </div>
      )}

      {state && !state.verified && state.latest?.status === "rejected" && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-5">
          <p className="font-semibold text-red-900">Verification needs another look</p>
          <p className="mt-1 text-sm text-red-800">
            Your submission of {fmt(state.latest.created_at)} was not approved
            {state.latest.notes ? `: ${state.latest.notes}` : "."} You can submit again with
            corrected details.
          </p>
          <div className="mt-4">
            <Link href="/ads/account/verification/start"><Button>Submit again</Button></Link>
          </div>
        </div>
      )}

      {state && !state.verified && !state.latest && (
        <EmptyState
          title="Not verified yet"
          description="Verify your business to enable full ad delivery and payment features. It takes a minute: tell us the business name and website, and the platform team reviews it."
          action={<Link href="/ads/account/verification/start" className="text-sm font-medium text-neutral-900 underline">Start verification</Link>}
        />
      )}
    </div>
  );
}
