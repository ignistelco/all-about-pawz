'use client';

// Documents — SA-153 View Documents: the customer's own crm_documents
// (waivers, intake forms, vaccination records the salon keeps), via
// GET /api/customer/documents with signed download links. The salon
// uploads these from your pet's record; honest empty state.
import { useCallback, useEffect, useState } from 'react';
import { Download, FileText, Loader2, StickyNote } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';

interface DocRow {
  id: string;
  name: string | null;
  type: string | null;
  petName: string | null;
  status: string | null;
  mimeType: string | null;
  uploadedAt: string | null;
  expiresAt: string | null;
  url: string | null;
}

interface NoteRow {
  id: string;
  body: string | null;
  pinned: boolean;
  petName: string | null;
  createdAt: string | null;
}

const fmtDay = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric' }) : '—';

export default function CustomerDocumentsPage() {
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/customer/documents', { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not load your documents');
      setDocs(Array.isArray(j.documents) ? j.documents : []);
      // Notes the salon marked for the customer (§1.18.2) — a failure
      // here must not take the documents list down with it.
      try {
        const nres = await fetch('/api/customer/notes', { cache: 'no-store' });
        const nj = await nres.json().catch(() => ({}));
        if (nres.ok) setNotes(Array.isArray(nj.notes) ? nj.notes : []);
      } catch { /* notes are additive */ }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your documents');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Documents</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Waivers, intake forms, and records the salon keeps on file for you and your pets.
        </p>
      </div>

      {loading ? (
        <PortalEmptyState icon={Loader2} title="Loading your documents…" description="Pulling the files on your record." />
      ) : error ? (
        <PortalEmptyState icon={FileText} title="We couldn’t load your documents" description={error} />
      ) : docs.length === 0 ? (
        <PortalEmptyState
          icon={FileText}
          title="No documents on file yet"
          description="When the salon adds a signed waiver, an intake form, or a vaccination record to your account, it will appear here to view and download. Vaccination records for your pets also live under Health Records."
        />
      ) : (
        <div className="rounded-xl border border-border bg-card divide-y divide-border">
          {docs.map((d) => (
            <div key={d.id} className="flex items-center gap-4 px-5 py-4">
              <div className="size-10 rounded-lg bg-muted border border-border flex items-center justify-center shrink-0">
                <FileText className="size-5 text-muted-foreground" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-medium text-foreground truncate">{d.name || d.type || 'Document'}</p>
                <p className="text-[12px] text-muted-foreground">
                  {d.type || 'Document'}
                  {d.petName ? ` · ${d.petName}` : ''}
                  {d.status ? ` · ${d.status}` : ''}
                  {' · '}Added {fmtDay(d.uploadedAt)}
                  {d.expiresAt ? ` · expires ${fmtDay(d.expiresAt)}` : ''}
                </p>
              </div>
              {d.url ? (
                <a
                  href={d.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:text-primary/80 shrink-0"
                >
                  <Download className="size-3.5" /> Download
                </a>
              ) : (
                <span className="text-[12px] text-muted-foreground shrink-0">Ask the salon for a copy</span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Notes from the salon — crm_notes the staff marked
          customer_visible (§1.18.2), via GET /api/customer/notes. */}
      {!loading && !error && (
        <div>
          <h2 className="font-bar text-lg font-semibold tracking-tight text-foreground">Notes from the salon</h2>
          <p className="text-[13px] text-muted-foreground mt-1">Care notes and updates the salon shared with you.</p>
          {notes.length === 0 ? (
            <p className="mt-3 text-[13px] text-muted-foreground">No notes shared yet. When the salon leaves a note on your record for you, it will appear here.</p>
          ) : (
            <div className="mt-3 rounded-xl border border-border bg-card divide-y divide-border">
              {notes.map((n) => (
                <div key={n.id} className="flex items-start gap-4 px-5 py-4">
                  <div className="size-10 rounded-lg bg-muted border border-border flex items-center justify-center shrink-0">
                    <StickyNote className="size-5 text-muted-foreground" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] text-foreground whitespace-pre-wrap">{n.body}</p>
                    <p className="text-[12px] text-muted-foreground mt-1">
                      {n.petName ? `${n.petName} · ` : ''}{fmtDay(n.createdAt)}{n.pinned ? ' · Pinned' : ''}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
