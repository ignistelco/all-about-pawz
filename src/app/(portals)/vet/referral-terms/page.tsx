'use client';

import { useEffect, useState } from 'react';

// Telemedicine §5.3 — Vet Care Referral Terms. Renders the published
// terms document (doc_articles 'vet-care-referral-terms', served by
// /api/telemed/referral-terms) when the platform has published it.
// Until then the page states that plainly, and states what IS in
// force today — the referral flow's enforced mechanics — instead of
// presenting terms nobody has issued. Acceptance is not recorded:
// no acceptance store exists, and this page does not pretend one
// does (the gap is named below).

type TermsDoc = {
  title: string;
  number: string | null;
  body: string | null;
  publishedAt: string | null;
};

export default function ReferralTermsPage() {
  const [doc, setDoc] = useState<TermsDoc | null>(null);
  const [published, setPublished] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/telemed/referral-terms');
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not load the referral terms.');
        return;
      }
      setPublished(body?.published === true);
      setDoc(body?.document ?? null);
    })().catch(() => setError('Could not load the referral terms.'));
  }, []);

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="text-2xl font-semibold text-neutral-900">Vet Care Referral Terms</h1>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : published === null ? (
        <p className="mt-6 text-sm text-neutral-500">Loading…</p>
      ) : published && doc ? (
        <>
          <p className="mt-1 text-sm text-neutral-500">
            {doc.number ? `${doc.number} · ` : ''}
            {doc.publishedAt
              ? `Published ${new Date(doc.publishedAt).toLocaleDateString()}`
              : ''}
          </p>
          <div className="mt-6 whitespace-pre-wrap text-sm leading-relaxed text-neutral-800">
            {doc.body ?? 'This document has no body text yet.'}
          </div>
        </>
      ) : (
        <div className="mt-6 space-y-4 text-sm leading-relaxed text-neutral-700">
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
            The Vet Care Referral Terms have not been published yet. When the
            platform publishes them, the full text appears here. Nothing below
            is a substitute for those terms.
          </p>
          <p>What is in force today is the referral flow itself:</p>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              A referral is written to the case-referral record with its
              specialty, reason, and urgency, and matched against the referral
              directory — the platform&rsquo;s directory of practices (the
              vet-acquisition engine), labeled as directory practices, not
              bookable platform vets.
            </li>
            <li>
              Referrals you author make the patient part of your patient list,
              and the referral rides the patient&rsquo;s record for every vet
              with a clinical link to that pet.
            </li>
            <li>
              Acceptance of referral terms is not recorded anywhere yet —
              there is no acceptance store — so no screen will tell you that
              you accepted terms that have not been published.
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
