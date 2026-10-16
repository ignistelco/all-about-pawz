'use client';
import { useState } from 'react';
import { CheckCircle2, Upload } from 'lucide-react';
import type { DocRef } from './types';
export type UploadFn = (documentType: string, step: number, file: File) => Promise<DocRef>;
export function DocUpload({ label, documentType, step, value, onUpload, required }: {
  label: string; documentType: string; step: number; value: DocRef | null; onUpload: UploadFn; required?: boolean;
}) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  return (<div className="block"><span className="text-xs font-medium text-muted-foreground">{label}{required ? ' *' : ''}</span>
    {value ? <p className="mt-1 flex items-center gap-2 text-sm text-foreground"><CheckCircle2 className="size-4 text-emerald-600" /> {value.filename ?? 'Uploaded'}</p>
    : <label className="mt-1 flex items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground cursor-pointer">
        <Upload className="size-4" /> {busy ? 'Uploading…' : 'Choose file (PDF or image, up to 10 MB)'}
        <input type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.webp" disabled={busy} onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return; setBusy(true); setErr(null);
          try { await onUpload(documentType, step, f); } catch (ex) { setErr((ex as Error).message); } finally { setBusy(false); } }} />
      </label>}
    {err && <p className="mt-1 text-sm text-destructive">{err}</p>}</div>);
}
