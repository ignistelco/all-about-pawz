'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Search } from 'lucide-react';

// ============================================================================
// Clinical protocols (§9.4) — the care team's browse surface over
// clinical.vet_knowledge_base, the same document set the triage
// engine retrieves from when it grounds a disposition. Until this
// page the protocols were an engine input no clinician could read;
// here they are a library: filter by category or species, search the
// text, open the full document. Read-only — protocol content is
// authored through the knowledge pipeline, never edited here.
// ============================================================================

interface ProtocolSummary {
  id: string;
  title: string;
  category: string | null;
  species: string[];
  source: string | null;
  updatedAt: string;
}

interface ProtocolDocument extends ProtocolSummary {
  content: string;
  createdAt: string;
}

export default function TelemedProtocolsPage() {
  const [protocols, setProtocols] = useState<ProtocolSummary[] | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState<string>('');
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<ProtocolDocument | null>(null);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (q.trim()) params.set('q', q.trim());
    const t = setTimeout(() => {
      fetch(`/api/telemed/protocols${params.toString() ? `?${params}` : ''}`, {
        cache: 'no-store',
      })
        .then(async (res) => {
          const body = await res.json().catch(() => null);
          if (!res.ok) {
            setError(body?.error ?? 'Could not load the protocol library.');
            setProtocols([]);
            return;
          }
          setError(null);
          setProtocols(body.protocols ?? []);
          setCategories(body.categories ?? []);
        })
        .catch(() => {
          setError('Could not load the protocol library.');
          setProtocols([]);
        });
    }, 200);
    return () => clearTimeout(t);
  }, [category, q]);

  const openProtocol = async (id: string) => {
    setOpening(true);
    try {
      const res = await fetch(`/api/telemed/protocols/${id}`, { cache: 'no-store' });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.protocol) setOpen(body.protocol as ProtocolDocument);
      else setError(body?.error ?? 'That protocol could not be opened.');
    } catch {
      setError('That protocol could not be opened.');
    } finally {
      setOpening(false);
    }
  };

  if (open) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <button
          type="button"
          onClick={() => setOpen(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-600 hover:text-neutral-900"
        >
          <ArrowLeft className="h-4 w-4" /> All protocols
        </button>
        <h1 className="mt-4 text-2xl font-semibold text-neutral-900">{open.title}</h1>
        <p className="mt-1 text-sm text-neutral-500">
          {open.category ? `${open.category} · ` : ''}
          {open.species.length ? `Species: ${open.species.join(', ')} · ` : ''}
          {open.source ? `Source: ${open.source} · ` : ''}
          Updated {new Date(open.updatedAt).toLocaleDateString('en-US')}
        </p>
        <div className="mt-6 space-y-4 text-sm leading-6 text-neutral-800">
          {open.content.split(/\n{2,}/).map((para, i) => (
            <p key={i} className="whitespace-pre-wrap">{para}</p>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl p-6">
      <div className="flex items-center gap-2">
        <BookOpen className="h-6 w-6 text-neutral-700" />
        <h1 className="text-2xl font-semibold text-neutral-900">Clinical protocols</h1>
      </div>
      <p className="mt-1 text-sm text-neutral-500">
        The protocol library the triage engine grounds its dispositions on — the same
        documents, readable. When a triage record names a retrieved document, this is
        where you read it in full.
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <label className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-neutral-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search protocols…"
            className="w-64 rounded-lg border border-neutral-300 py-2 pl-9 pr-3 text-sm"
          />
        </label>
        <button
          type="button"
          onClick={() => setCategory('')}
          className={`rounded-full px-3 py-1 text-xs font-medium ${
            category === '' ? 'bg-brand-teal/10 text-brand-teal' : 'bg-neutral-100 text-neutral-600'
          }`}
        >
          All categories
        </button>
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              category === c ? 'bg-brand-teal/10 text-brand-teal' : 'bg-neutral-100 text-neutral-600'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      {protocols === null ? (
        <p className="mt-6 text-sm text-neutral-500">Loading the library…</p>
      ) : protocols.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-6 text-center text-sm text-neutral-500">
          No active protocols match. The library holds the documents the knowledge
          pipeline has authored and activated — nothing is listed here that the
          engine cannot also retrieve.
        </p>
      ) : (
        <ul className="mt-6 divide-y divide-neutral-100 rounded-lg border border-neutral-200">
          {protocols.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                disabled={opening}
                onClick={() => openProtocol(p.id)}
                className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left hover:bg-neutral-50 disabled:opacity-60"
              >
                <span>
                  <span className="block text-sm font-medium text-neutral-900">{p.title}</span>
                  <span className="mt-0.5 block text-xs text-neutral-500">
                    {p.category ? `${p.category} · ` : ''}
                    {p.species.length ? `${p.species.join(', ')} · ` : ''}
                    Updated {new Date(p.updatedAt).toLocaleDateString('en-US')}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-medium text-neutral-400">Read →</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
