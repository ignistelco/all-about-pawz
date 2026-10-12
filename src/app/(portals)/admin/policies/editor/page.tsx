'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, ScrollText } from 'lucide-react';

function EditorInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = searchParams.get('id') || '';

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    fetch(`/api/admin/policies?id=${encodeURIComponent(id)}`)
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error || `Request failed (${r.status})`);
        }
        return r.json();
      })
      .then((j) => {
        if (!j.policy) {
          setError('Policy not found.');
          return;
        }
        setTitle(j.policy.title || '');
        setBody(j.policy.body || '');
      })
      .catch((e) => setError(e.message || 'Failed to load policy'))
      .finally(() => setLoading(false));
  }, [id]);

  const save = async () => {
    setError('');
    setSaved(false);
    if (!title.trim()) {
      setError('Title is required.');
      return;
    }
    if (!body.trim()) {
      setError('Body is required.');
      return;
    }
    setSaving(true);
    try {
      const r = await fetch('/api/admin/policies', {
        method: id ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(id ? { id, title: title.trim(), body: body.trim() } : { title: title.trim(), body: body.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Save failed (${r.status})`);
      setSaved(true);
      if (!id && j.policy?.id) {
        router.replace(`/admin/policies/editor?id=${encodeURIComponent(j.policy.id)}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <ScrollText className="size-6" /> {id ? 'Edit Policy' : 'New Policy'}
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            {id ? 'Update the policy text, then save to publish.' : 'Write a new policy to publish across the marketplace.'}
          </p>
        </div>
        <Link href="/admin/policies"
          className="px-4 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer">
          Cancel
        </Link>
      </div>

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="block text-[12px] font-semibold text-foreground mb-1.5">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Returns & Refunds"
              className="w-full border border-border rounded-lg px-3 py-2 text-[14px] bg-card"
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-foreground mb-1.5">Body</label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write the full policy text…"
              rows={18}
              className="w-full border border-border rounded-lg px-3 py-2 text-[14px] bg-card resize-y"
            />
          </div>

          {error && (
            <div className="text-[13px] text-red-600 dark:text-red-400 font-medium">{error}</div>
          )}
          {saved && (
            <div className="text-[13px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
              <CheckCircle2 className="size-4" /> Policy saved.
            </div>
          )}

          <div className="flex gap-2">
            <Link href="/admin/policies"
              className="px-4 py-2.5 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer">
              Cancel
            </Link>
            <button
              onClick={save}
              disabled={saving}
              className="px-6 py-2.5 bg-ink text-white rounded-lg text-[13px] font-semibold cursor-pointer disabled:opacity-50">
              {saving ? 'Saving…' : 'Save Policy'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PolicyEditorPage() {
  return (
    <Suspense fallback={<div className="p-6 text-muted-foreground text-[13px]">Loading…</div>}>
      <EditorInner />
    </Suspense>
  );
}
