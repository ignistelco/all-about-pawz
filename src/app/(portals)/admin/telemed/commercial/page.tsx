'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Telemedicine §12 — the commercial oversight desk over
// GET /api/admin/telemed/commercial: exactly the published §12
// instruments each party (vet / pharmacy) sees in their portal,
// plus the fulfillment partner's §12.2 professional-liability
// standing. Authoring stays in the Document Center (/admin/docs);
// this face writes nothing. Founding-partner terms (§22.2) ride
// these same published instruments and are presented here the same
// way the parties see them.

type Doc = {
  id: string;
  number: string | null;
  title: string;
  slug: string;
  audience: string;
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

export default function AdminTelemedCommercialPage() {
  const [audiences, setAudiences] = useState<{ audience: string; documents: Doc[] }[] | null>(null);
  const [partner, setPartner] = useState<{ name: string; liability: Liability } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/admin/telemed/commercial');
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not load the commercial instruments.');
        return;
      }
      setAudiences(Array.isArray(body?.audiences) ? body.audiences : []);
      setPartner(body?.partner ?? null);
    })().catch(() => setError('Could not load the commercial instruments.'));
  }, []);

  // A failed read throws to the error boundary — no designed failure wall (standing rule).
  if (error) throw new Error(error);
  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <Link href="/admin/telemed" className="text-sm text-orange-600 hover:underline">
        ← Telemedicine desk
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-neutral-900">Commercial instruments</h1>
      <p className="mt-1 text-sm text-neutral-500">
        The §12 instruments as published to each audience — data processing
        addendum, professional liability, termination, dispute resolution,
        the single partner agreement, non-circumvention, and the liability
        allocation matrix. Edit them in the Document Center; acceptance is
        recorded by the partner agreement flow, not here.
      </p>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : audiences === null ? (
        <p className="mt-6 text-sm text-neutral-500">Loading…</p>
      ) : (
        <>
          {partner ? (
            <section className="mt-6 rounded-lg border border-neutral-200 p-4 text-sm">
              <h2 className="font-semibold text-neutral-900">
                Fulfillment partner — {partner.name}
              </h2>
              <p className="mt-1 text-neutral-600">
                Professional liability (§12.2):{' '}
                {partner.liability.onFile ? (
                  <>
                    on file
                    {partner.liability.provider ? ` with ${partner.liability.provider}` : ''}
                    {partner.liability.policyNumber
                      ? ` · policy ${partner.liability.policyNumber}`
                      : ''}
                    {partner.liability.expiresAt
                      ? ` · expires ${new Date(partner.liability.expiresAt).toLocaleDateString()}`
                      : ''}
                    {partner.liability.expired ? ' · EXPIRED' : ''}
                  </>
                ) : (
                  'not on file'
                )}
              </p>
            </section>
          ) : (
            <p className="mt-6 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-4 text-sm text-neutral-500">
              No fulfillment-partner profile exists yet, so no §12.2 liability
              standing can be read.
            </p>
          )}

          {audiences.map(({ audience, documents }) => (
            <section key={audience} className="mt-8">
              <h2 className="text-base font-semibold capitalize text-neutral-900">
                {audience} audience · {documents.length} published
              </h2>
              {documents.length === 0 ? (
                <p className="mt-3 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-4 text-sm text-neutral-500">
                  No §12 instruments are published to the {audience} audience
                  yet. Until they are, parties see an honest unpublished state —
                  nothing is fabricated in their place.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200">
                  {documents.map((d) => (
                    <li key={d.id} className="px-4 py-3 text-sm">
                      <button
                        className="font-medium text-neutral-900 hover:underline"
                        onClick={() => setOpen(open === d.id ? null : d.id)}
                      >
                        {d.number ? `${d.number} · ` : ''}
                        {d.title}
                      </button>
                      <span className="text-neutral-400">
                        {' '}
                        · {d.slug}
                        {d.publishedAt
                          ? ` · published ${new Date(d.publishedAt).toLocaleDateString()}`
                          : ''}
                      </span>
                      {open === d.id ? (
                        <div className="mt-2 whitespace-pre-wrap text-neutral-700">
                          {d.body ?? 'This instrument has no body text yet.'}
                          {d.portalLink ? (
                            <div className="mt-2 text-xs text-neutral-400">
                              Portal link: {d.portalLink}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
