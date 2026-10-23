"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeader, Button, EmptyState } from "@/components/ads/ui";

// Verification status — the read-back of the advertiser's latest
// ad_account_verifications row via GET /api/ads/verification. Before
// ship-ads (2026-10-23) this page was template filler with invented
// rows; it now shows the real submission and its review state.

interface Latest {
  id: string;
  kind: string;
  status: string;
  notes: string | null;
  documents: { business_name?: string; website?: string; submitted_by_email?: string } | null;
  reviewed_at: string | null;
  created_at: string;
}

interface State {
  verified: boolean;
  account: { id: string; name: string } | null;
  latest: Latest | null;
}

export default function VerificationStatusPage() {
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

  const latest = state?.latest;

  return (
    <div>
      <PageHeader
        title="Verification Status"
        description="Where your business verification stands."
        actions={<Link href="/ads/account/verification"><Button variant="secondary">Back to Verification</Button></Link>}
      />
      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}
      {!state && !error && <p className="text-sm text-neutral-500">Loading your verification status…</p>}

      {state && !latest && (
        <EmptyState
          title="No verification submitted"
          description="You haven't filed a verification request yet. Start one and its status will appear here."
          action={<Link href="/ads/account/verification/start" className="text-sm font-medium text-neutral-900 underline">Start verification</Link>}
        />
      )}

      {state && latest && (
        <div className="mx-auto max-w-lg rounded-xl border border-neutral-200 bg-white p-6">
          <dl className="space-y-4 text-sm">
            <div>
              <dt className="font-medium text-neutral-500">Status</dt>
              <dd className="mt-0.5 font-semibold capitalize text-neutral-900">
                {state.verified ? "Verified" : latest.status}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-neutral-500">Business</dt>
              <dd className="mt-0.5 text-neutral-900">{latest.documents?.business_name ?? "—"}</dd>
            </div>
            {latest.documents?.website && (
              <div>
                <dt className="font-medium text-neutral-500">Website</dt>
                <dd className="mt-0.5 text-neutral-900">{latest.documents.website}</dd>
              </div>
            )}
            <div>
              <dt className="font-medium text-neutral-500">Submitted</dt>
              <dd className="mt-0.5 text-neutral-900">{fmt(latest.created_at)}</dd>
            </div>
            {latest.reviewed_at && (
              <div>
                <dt className="font-medium text-neutral-500">Reviewed</dt>
                <dd className="mt-0.5 text-neutral-900">{fmt(latest.reviewed_at)}</dd>
              </div>
            )}
            {latest.notes && (
              <div>
                <dt className="font-medium text-neutral-500">Notes</dt>
                <dd className="mt-0.5 text-neutral-900">{latest.notes}</dd>
              </div>
            )}
          </dl>
          {latest.status === "pending" && !state.verified && (
            <p className="mt-5 text-sm text-neutral-500">
              Your submission is with the platform team. Nothing else is needed from you —
              this page updates when the review completes.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
