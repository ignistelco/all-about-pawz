'use client';

import { useEffect, useState } from 'react';

// Telemedicine §12 — the party's own view of the commercial
// instruments, over GET /api/telemed/commercial: the published §12
// documents for this account's audience (vet or pharmacy), read from
// the same doc_articles store the admin desk oversees, plus the
// §12.2 liability standing the platform holds. Nothing is shown that
// isn't published or recorded; an unpublished instrument is an
// honest absence, and the desk publishes through the Document Center.

type Doc = {
  id: string;
  number: string | null;
  title: string;
  slug: string;
  contentType: string;
  body: string | null;
  portalLink: string | null;
  publishedAt: string | null;
};

type Liability = {
  source: string | null;
  onFile: boolean;
  provider: string | null;
  policyNumber: string | null;
  expiresAt: string | null;
  expired: boolean;
};

export default function TelemedCommercialPage() {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [audience, setAudience] = useState<string | null>(null);
  const [liability, setLiability] = useState<Liability | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/telemed/commercial');
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not load the commercial documents.');
        return;
      }
      setDocs(Array.isArray(body?.documents) ? body.documents : []);
      setAudience(body?.audience ?? null);
      setLiability(body?.liability ?? null);
    })().catch(() => setError('Could not load the commercial documents.'));
  }, []);

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="text-2xl font-semibold text-neutral-900">Agreements &amp; terms</h1>
      <p className="mt-1 text-sm text-neutral-500">
        The commercial terms that govern your work on this platform
        {audience ? `, as published to the ${audience} audience` : ''}.
      </p>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : docs === null ? (
        <p className="mt-6 text-sm text-neutral-500">Loading…</p>
      ) : (
        <>
          {liability ? (
            <section className="mt-6 rounded-lg border border-neutral-200 p-4 text-sm">
              <h2 className="font-semibold text-neutral-900">
                Professional liability insurance (§12.2)
              </h2>
              <p className="mt-1 text-neutral-600">
                {liability.onFile ? (
                  <>
                    On file
                    {liability.provider ? ` with ${liability.provider}` : ''}
                    {liability.policyNumber ? ` · policy ${liability.policyNumber}` : ''}
                    {liability.expiresAt
                      ? ` · expires ${new Date(liability.expiresAt).toLocaleDateString()}`
                      : ''}
                    {liability.expired ? ' · this policy has expired — update it with the platform team.' : ''}
                  </>
                ) : liability.source ? (
                  'No liability policy is on file for your practice yet.'
                ) : (
                  'Veterinarian liability standing is carried in the partner agreement record; no separate policy store exists for vets.'
                )}
              </p>
            </section>
          ) : null}

          {docs.length === 0 ? (
            <p className="mt-6 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-6 text-center text-sm text-neutral-500">
              No commercial instruments have been published to your audience
              yet. When the platform publishes them — the data processing
              addendum, termination and dispute terms, non-circumvention, and
              the liability allocation matrix — they appear here in full.
            </p>
          ) : (
            <ul className="mt-6 divide-y divide-neutral-100 rounded-lg border border-neutral-200">
              {docs.map((d) => (
                <li key={d.id} className="px-4 py-3 text-sm">
                  <button
                    className="font-medium text-neutral-900 hover:underline"
                    onClick={() => setOpen(open === d.id ? null : d.id)}
                  >
                    {d.number ? `${d.number} · ` : ''}
                    {d.title}
                  </button>
                  {d.publishedAt ? (
                    <span className="text-neutral-400">
                      {' '}
                      · published {new Date(d.publishedAt).toLocaleDateString()}
                    </span>
                  ) : null}
                  {open === d.id ? (
                    <div className="mt-2 whitespace-pre-wrap text-neutral-700">
                      {d.body ?? 'This instrument has no body text yet.'}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
