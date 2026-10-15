'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, LifeBuoy, Loader2, Lock, NotebookPen, Paperclip, Send, Sparkles } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Ticket — one case on the employee Support surface. The thread, the
// append-only event timeline (internal notes live in the timeline —
// they are events, never conversation rows), the ticket's stored
// escalation state, engine drafts waiting for a human, and the
// composer's macro/canned/template shelf, which only ever produces
// drafts or composer text: a person sends, every time.
// The §6 regulated detail (DMCA / privacy / chargeback case file)
// renders only for staff holding its permission; everyone else sees
// the ticket with the restriction named.
// ============================================================================

interface Ticket {
  id: string;
  ticketRef: string;
  requesterType: string;
  requesterName: string | null;
  requesterEmail: string | null;
  subject: string;
  category: string;
  status: string;
  priority: string;
  assignedStaffId: string | null;
  visibilityLevel: string;
  teamName: string | null;
  firstResponseDueAt: string | null;
  resolutionDueAt: string | null;
  firstResponseBreachedAt: string | null;
  resolutionBreachedAt: string | null;
  createdAt: string;
}

interface ThreadMessage {
  id: string;
  from: string;
  text: string;
  internal: boolean;
  at: string;
}

interface TicketEvent {
  id: string;
  type: string;
  actorLabel: string | null;
  detail: Record<string, unknown>;
  at: string;
}

interface AttachmentRow {
  id: string;
  filename: string | null;
  sizeBytes: number | null;
  visibility: string;
  scanStatus: string;
  createdAt: string;
}

const fmtSize = (n: number | null) =>
  n === null || n === undefined
    ? ''
    : n < 1024
      ? `${n} B`
      : n < 1024 * 1024
        ? `${(n / 1024).toFixed(1)} KB`
        : `${(n / (1024 * 1024)).toFixed(1)} MB`;

const scanLabel = (s: string) =>
  s === 'clean'
    ? 'Scan clean'
    : s === 'infected'
      ? 'Scan failed — infected'
      : s === 'failed'
        ? 'Scan failed'
        : 'Awaiting scan';

interface Assignee { id: string; display_name: string | null; role: string | null }

const TZ = 'America/Chicago';
const fmtWhen = (iso: string | null) =>
  iso
    ? `${new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' })} · ${new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}`
    : null;
const title = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());

const STATUSES = ['open', 'pending', 'resolved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const CATEGORIES = ['general', 'billing', 'technical', 'seller_support', 'payments', 'dmca', 'privacy_request', 'trust_safety', 'legal', 'law_enforcement', 'chargeback'];

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';
const selectCls =
  'rounded-lg border border-border bg-background px-2.5 py-2 text-[12px] text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function EmployeeSupportTicketPage() {
  const params = useParams<{ id: string }>();
  const ticketId = params?.id;
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;

  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [events, setEvents] = useState<TicketEvent[]>([]);
  const [escalation, setEscalation] = useState<{ warnings: number; breaches: number; escalations: number } | null>(null);
  const [drafts, setDrafts] = useState<{ id: string; body: string; createdAt: string }[]>([]);
  const [regulated, setRegulated] = useState<Record<string, unknown> | null>(null);
  const [regulatedRestricted, setRegulatedRestricted] = useState<{ code: string } | null>(null);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [attachments, setAttachments] = useState<AttachmentRow[]>([]);
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [attachVisibility, setAttachVisibility] = useState<'internal' | 'public'>('internal');
  const [attachBusy, setAttachBusy] = useState(false);
  const [accessLevel, setAccessLevel] = useState('read');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [draftText, setDraftText] = useState('');
  const [mode, setMode] = useState<'reply' | 'note'>('reply');
  const [sending, setSending] = useState(false);
  const [shelf, setShelf] = useState<{ macros: any[]; cannedReplies: any[]; templates: any[] } | null>(null);
  const [macroId, setMacroId] = useState('');
  const [busy, setBusy] = useState(false);

  const canWrite = accessLevel === 'write' || accessLevel === 'full';

  const load = useCallback(async () => {
    if (!userId || !ticketId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/employee/modules/support/${ticketId}?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (res.status === 403) { setNotAssigned(true); setTicket(null); return; }
      if (res.status === 404) { setError('This ticket isn’t in your location’s queue.'); setTicket(null); return; }
      if (!res.ok) throw new Error(j.error || 'Failed to load the ticket');
      setTicket(j.ticket);
      setMessages(Array.isArray(j.messages) ? j.messages : []);
      setEvents(Array.isArray(j.events) ? j.events : []);
      setEscalation(j.escalation || null);
      setDrafts(Array.isArray(j.drafts) ? j.drafts : []);
      setRegulated(j.regulated ?? null);
      setRegulatedRestricted(j.regulatedRestricted ?? null);
      setAssignees(Array.isArray(j.assignees) ? j.assignees : []);
      if (typeof j.accessLevel === 'string') setAccessLevel(j.accessLevel);
      const ares = await fetch(`/api/employee/modules/support/${ticketId}/attachments?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const aj = await ares.json().catch(() => ({}));
      if (ares.ok) setAttachments(Array.isArray(aj.attachments) ? aj.attachments : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load the ticket');
    } finally {
      setLoading(false);
    }
  }, [userId, ticketId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  useEffect(() => {
    if (!userId || !ticketId || notAssigned) return;
    let alive = true;
    fetch(`/api/employee/modules/support/${ticketId}/composer?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j) setShelf(j); })
      .catch(() => {});
    return () => { alive = false; };
  }, [userId, ticketId, notAssigned]);

  const api = async (path: string, method: string, body?: unknown) => {
    const res = await fetch(`${path}?user_id=${encodeURIComponent(userId || '')}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'Action failed');
    return j;
  };

  const send = async () => {
    if (!ticketId || !draftText.trim()) return;
    setSending(true);
    setNotice(null);
    try {
      await api(`/api/employee/modules/support/${ticketId}/messages`, 'POST', { body: draftText.trim(), kind: mode });
      setDraftText('');
      setNotice(mode === 'note' ? 'Internal note added to the timeline. The requester never sees it.' : 'Reply sent.');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to send');
    } finally {
      setSending(false);
    }
  };

  const uploadAttachment = async () => {
    if (!ticketId || !attachFile || !userId) return;
    setAttachBusy(true);
    setNotice(null);
    try {
      const form = new FormData();
      form.set('file', attachFile);
      form.set('visibility', attachVisibility);
      const res = await fetch(`/api/employee/modules/support/${ticketId}/attachments?user_id=${encodeURIComponent(userId)}`, {
        method: 'POST',
        body: form,
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Attach failed');
      setAttachFile(null);
      setNotice('File attached. Downloads open once its security scan is clean.');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Attach failed');
    } finally {
      setAttachBusy(false);
    }
  };

  const downloadAttachment = async (a: AttachmentRow) => {
    if (!ticketId || !userId) return;
    setNotice(null);
    try {
      const res = await fetch(`/api/employee/modules/support/${ticketId}/attachments/${a.id}?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Download failed');
      if (typeof j.url === 'string') window.open(j.url, '_blank', 'noopener');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Download failed');
    }
  };

  const rescanAttachment = async (a: AttachmentRow) => {
    if (!ticketId) return;
    setAttachBusy(true);
    setNotice(null);
    try {
      await api(`/api/employee/modules/support/${ticketId}/attachments/${a.id}`, 'POST', { action: 'rescan' });
      setNotice('Scan re-run requested — the file is awaiting its scan again.');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rescan failed');
    } finally {
      setAttachBusy(false);
    }
  };

  const patch = async (body: Record<string, unknown>, msg: string) => {
    if (!ticketId) return;
    setBusy(true);
    setNotice(null);
    try {
      await api(`/api/employee/modules/support/${ticketId}`, 'PATCH', body);
      setNotice(msg);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  const composerPost = async (body: Record<string, unknown>) => {
    if (!ticketId) return null;
    return api(`/api/employee/modules/support/${ticketId}/composer`, 'POST', body);
  };

  const applyShelf = async (kind: 'canned' | 'template', ref: Record<string, unknown>) => {
    setBusy(true);
    try {
      const j = await composerPost({ kind, ...ref });
      if (!j) return;
      const text = kind === 'canned' ? j.text : j.body;
      if (typeof text === 'string') {
        setDraftText(text);
        setMode('reply');
        setNotice('Loaded into the composer as a draft — review it, then send it yourself.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Composer failed');
    } finally {
      setBusy(false);
    }
  };

  const runMacro = async () => {
    if (!macroId) return;
    setBusy(true);
    setNotice(null);
    try {
      const j = await composerPost({ kind: 'macro', macroId });
      if (!j) return;
      const parts = [
        `${j.applied?.length || 0} action${j.applied?.length === 1 ? '' : 's'} applied`,
        `${j.drafts?.length || 0} draft${j.drafts?.length === 1 ? '' : 's'}`,
        j.skipped?.length ? `${j.skipped.length} skipped` : null,
      ].filter(Boolean);
      setNotice(`Macro “${j.macro?.name}” ran: ${parts.join(' · ')}.`);
      if (Array.isArray(j.drafts) && j.drafts[0]?.body) setDraftText(j.drafts[0].body);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Macro failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1100px] bg-background p-6 md:p-8">
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading the ticket…
        </div>
      </div>
    );
  }

  if (notAssigned) {
    return (
      <div className="mx-auto w-full max-w-[1100px] bg-background p-6 md:p-8">
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <LifeBuoy className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Support isn’t part of your role. Management sets the areas in each person’s role.
          </p>
        </div>
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="mx-auto w-full max-w-[1100px] bg-background p-6 md:p-8 space-y-4">
        <Link href="/employee/modules/support" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary">
          <ArrowLeft className="size-3.5" /> Back to the queue
        </Link>
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-muted-foreground">{error || 'Ticket not found.'}</p>
        </div>
      </div>
    );
  }

  const notesInTimeline = events.filter((e) => e.type === 'internal_note');

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-6 bg-background p-6 md:p-8">
      <Link href="/employee/modules/support" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary">
        <ArrowLeft className="size-3.5" /> Back to the queue
      </Link>

      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">
          {ticket.subject}
          <span className="ml-2 text-sm font-medium text-muted-foreground">{ticket.ticketRef}</span>
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          {[ticket.requesterName || ticket.requesterEmail || title(ticket.requesterType), `opened ${fmtWhen(ticket.createdAt)}`].filter(Boolean).join(' · ')}
          {ticket.firstResponseDueAt ? ` · First response due ${fmtWhen(ticket.firstResponseDueAt)}` : ''}
          {ticket.resolutionDueAt ? ` · Resolution due ${fmtWhen(ticket.resolutionDueAt)}` : ''}
          {ticket.resolutionBreachedAt ? ` · Resolution breached ${fmtWhen(ticket.resolutionBreachedAt)}` : ''}
        </p>
        {escalation && (escalation.warnings > 0 || escalation.breaches > 0 || escalation.escalations > 0) && (
          <p className="text-[12px] text-warning mt-1">
            Escalation state: {escalation.warnings} SLA warning{escalation.warnings === 1 ? '' : 's'} · {escalation.breaches} breach{escalation.breaches === 1 ? '' : 'es'} · {escalation.escalations} escalation{escalation.escalations === 1 ? '' : 's'} on record.
          </p>
        )}
      </div>

      {notice && (
        <p className="text-[13px] text-success bg-success/10 border border-success/20 rounded-lg px-3 py-2">{notice}</p>
      )}
      {error && (
        <p className="text-[13px] text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2">{error}</p>
      )}

      {canWrite && (
        <div className="bg-card border border-border rounded-xl shadow-card p-4 flex items-end gap-3 flex-wrap">
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Status</span>
            <select value={ticket.status} disabled={busy} onChange={(e) => patch({ status: e.target.value }, `Status set to ${e.target.value}.`)} className={cn(selectCls, 'mt-1 block')}>
              {STATUSES.map((s) => <option key={s} value={s}>{title(s)}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Priority</span>
            <select value={ticket.priority} disabled={busy} onChange={(e) => patch({ priority: e.target.value }, `Priority set to ${e.target.value}.`)} className={cn(selectCls, 'mt-1 block')}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{title(p)}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Category</span>
            <select value={ticket.category} disabled={busy} onChange={(e) => patch({ category: e.target.value }, `Category set to ${title(e.target.value)}.`)} className={cn(selectCls, 'mt-1 block')}>
              {CATEGORIES.map((ct) => <option key={ct} value={ct}>{title(ct)}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Assigned to</span>
            <select
              value={ticket.assignedStaffId || ''}
              disabled={busy}
              onChange={(e) => patch({ assignedStaffId: e.target.value || null }, 'Assignment updated.')}
              className={cn(selectCls, 'mt-1 block')}
            >
              <option value="">Unassigned</option>
              {assignees.map((a) => <option key={a.id} value={a.id}>{a.display_name || a.id}</option>)}
            </select>
          </label>
        </div>
      )}

      {regulatedRestricted && (
        <div className="bg-card border border-border rounded-xl shadow-card p-4 flex items-start gap-3">
          <Lock className="size-4 text-muted-foreground mt-0.5 shrink-0" />
          <p className="text-[13px] text-muted-foreground">
            This ticket’s case file is <span className="font-semibold text-foreground">restricted</span> — it holds regulated
            detail that needs the <span className="font-mono text-[12px]">{regulatedRestricted.code}</span> permission.
            The ticket itself is fully workable here; the case file opens for staff holding that permission.
          </p>
        </div>
      )}
      {regulated && (
        <div className="bg-card border border-border rounded-xl shadow-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">Case file</p>
          <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
            {Object.entries(regulated)
              .filter(([, v]) => v !== null && v !== '' && typeof v !== 'object')
              .slice(0, 16)
              .map(([k, v]) => (
                <div key={k} className="flex gap-2 text-[12px]">
                  <dt className="text-muted-foreground shrink-0">{title(k)}</dt>
                  <dd className="text-foreground font-medium truncate">{String(v)}</dd>
                </div>
              ))}
          </dl>
        </div>
      )}

      {drafts.length > 0 && (
        <div className="bg-card border border-primary/20 rounded-xl shadow-card p-4 space-y-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Sparkles className="size-3.5" /> Drafts waiting on this ticket
          </p>
          {drafts.map((d) => (
            <div key={d.id} className="border border-border rounded-lg p-3">
              <p className="text-[13px] text-foreground whitespace-pre-wrap">{d.body}</p>
              <div className="mt-2 flex gap-2">
                <button
                  onClick={() => { setDraftText(d.body); setMode('reply'); }}
                  className="px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
                >
                  Use as reply
                </button>
                {canWrite && (
                  <button
                    onClick={async () => { await composerPost({ kind: 'delete_draft', draftId: d.id }); load(); }}
                    className="px-2.5 py-1.5 rounded-lg border border-border text-[12px] font-semibold cursor-pointer"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <p className="text-[13px] font-semibold text-foreground">Conversation</p>
        </div>
        <div className="divide-y divide-border">
          {messages.length === 0 && (
            <p className="px-4 py-6 text-[13px] text-muted-foreground">No messages on this ticket yet.</p>
          )}
          {messages.map((m) => (
            <div key={m.id} className="px-4 py-3">
              <p className="text-[11px] text-muted-foreground">
                {m.from === 'requester' ? 'Requester' : 'Support'} · {fmtWhen(m.at)}
                {m.internal && (
                  <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase bg-warning/10 text-warning border-warning/20">
                    <Lock className="size-3" /> Internal note
                  </span>
                )}
              </p>
              <p className="text-[13px] text-foreground whitespace-pre-wrap mt-1">{m.text}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <p className="text-[13px] font-semibold text-foreground flex items-center gap-1.5">
            <Paperclip className="size-3.5" /> Attachments
            {attachments.length > 0 && <span className="text-muted-foreground font-normal">· {attachments.length}</span>}
          </p>
        </div>
        <div className="divide-y divide-border">
          {attachments.length === 0 && (
            <p className="px-4 py-6 text-[13px] text-muted-foreground">No files attached to this ticket yet.</p>
          )}
          {attachments.map((a) => (
            <div key={a.id} className="px-4 py-3 flex items-center gap-3 flex-wrap">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-foreground truncate">{a.filename || 'Untitled file'}</p>
                <p className="text-[11px] text-muted-foreground">
                  {[fmtSize(a.sizeBytes), a.visibility === 'public' ? 'Shared with the requester' : 'Internal — staff only', fmtWhen(a.createdAt)].filter(Boolean).join(' · ')}
                </p>
              </div>
              <span
                className={cn(
                  'inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase',
                  a.scanStatus === 'clean'
                    ? 'bg-success/10 text-success border-success/20'
                    : a.scanStatus === 'pending'
                      ? 'bg-warning/10 text-warning border-warning/20'
                      : 'bg-destructive/10 text-destructive border-destructive/20',
                )}
              >
                {scanLabel(a.scanStatus)}
              </span>
              {a.scanStatus === 'clean' && (
                <button
                  onClick={() => downloadAttachment(a)}
                  className="px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
                >
                  Download
                </button>
              )}
              {a.scanStatus !== 'clean' && a.scanStatus !== 'failed' && (
                <span className="text-[11px] text-muted-foreground">Downloads open once the scan is clean.</span>
              )}
              {a.scanStatus === 'failed' && canWrite && (
                <button
                  onClick={() => rescanAttachment(a)}
                  disabled={attachBusy}
                  className="px-2.5 py-1.5 rounded-lg border border-border text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Re-run scan
                </button>
              )}
            </div>
          ))}
        </div>
        {canWrite && (
          <div className="px-4 py-3 border-t border-border flex items-end gap-3 flex-wrap">
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Attach a file</span>
              <input
                type="file"
                key={attachFile ? 'picked' : 'empty'}
                onChange={(e) => setAttachFile(e.target.files?.[0] ?? null)}
                className="mt-1 block text-[12px] text-muted-foreground file:mr-2 file:rounded-lg file:border file:border-border file:bg-background file:px-2.5 file:py-1.5 file:text-[12px] file:font-semibold file:text-foreground"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Visible to</span>
              <select value={attachVisibility} onChange={(e) => setAttachVisibility(e.target.value === 'public' ? 'public' : 'internal')} className={cn(selectCls, 'mt-1 block')}>
                <option value="internal">Staff only</option>
                <option value="public">The requester too</option>
              </select>
            </label>
            <button
              onClick={uploadAttachment}
              disabled={!attachFile || attachBusy}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer disabled:opacity-60"
            >
              <Paperclip className="size-3.5" /> {attachBusy ? 'Attaching…' : 'Attach file'}
            </button>
            <p className="text-[11px] text-muted-foreground w-full">
              Up to 10 MB per file, 50 MB per ticket. Executables and scripts are blocked. Files download only after a clean security scan.
            </p>
          </div>
        )}
      </div>

      <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <p className="text-[13px] font-semibold text-foreground">Timeline</p>
        </div>
        <div className="divide-y divide-border">
          {events.length === 0 && (
            <p className="px-4 py-6 text-[13px] text-muted-foreground">No events recorded yet.</p>
          )}
          {events.map((e) => (
            <div key={e.id} className="px-4 py-2.5 flex items-start gap-3">
              <span className="text-[11px] text-muted-foreground shrink-0 w-36">{fmtWhen(e.at)}</span>
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-foreground">
                  {title(e.type)}
                  {e.actorLabel ? <span className="text-muted-foreground font-normal"> · {e.actorLabel}</span> : ''}
                </p>
                {e.type === 'internal_note' && typeof e.detail?.body === 'string' && (
                  <p className="text-[12px] text-foreground/80 whitespace-pre-wrap mt-0.5 flex gap-1.5">
                    <NotebookPen className="size-3.5 shrink-0 mt-0.5 text-warning" /> {e.detail.body as string}
                  </p>
                )}
                {e.type !== 'internal_note' && e.detail && Object.keys(e.detail).length > 0 && (
                  <p className="text-[11px] text-muted-foreground truncate">
                    {Object.entries(e.detail).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ')}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
        {notesInTimeline.length > 0 && (
          <p className="px-4 py-2 border-t border-border text-[11px] text-muted-foreground">
            Internal notes live in this timeline only — the requester never sees them.
          </p>
        )}
      </div>

      {canWrite && (
        <div className="bg-card border border-border rounded-xl shadow-card p-4 space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setMode('reply')}
              className={cn('px-3 py-1.5 rounded-full text-[12px] font-semibold border cursor-pointer', mode === 'reply' ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-muted-foreground border-border')}
            >
              Reply
            </button>
            <button
              onClick={() => setMode('note')}
              className={cn('px-3 py-1.5 rounded-full text-[12px] font-semibold border cursor-pointer', mode === 'note' ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-muted-foreground border-border')}
            >
              Internal note
            </button>
            {shelf && shelf.cannedReplies.length > 0 && (
              <select
                defaultValue=""
                onChange={(e) => { if (e.target.value) applyShelf('canned', { cannedReplyId: e.target.value }); e.target.value = ''; }}
                className={selectCls}
              >
                <option value="">Canned reply…</option>
                {shelf.cannedReplies.map((r: any) => <option key={r.id} value={r.id}>{r.title}</option>)}
              </select>
            )}
            {shelf && shelf.templates.length > 0 && (
              <select
                defaultValue=""
                onChange={(e) => { if (e.target.value) applyShelf('template', { code: e.target.value }); e.target.value = ''; }}
                className={selectCls}
              >
                <option value="">Template…</option>
                {shelf.templates.map((t: any) => <option key={t.code} value={t.code}>{t.name} ({t.code})</option>)}
              </select>
            )}
            {shelf && shelf.macros.length > 0 && (
              <span className="inline-flex items-center gap-2">
                <select value={macroId} onChange={(e) => setMacroId(e.target.value)} className={selectCls}>
                  <option value="">Macro…</option>
                  {shelf.macros.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <button
                  onClick={runMacro}
                  disabled={!macroId || busy}
                  className="px-3 py-2 rounded-lg border border-border text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Run macro
                </button>
              </span>
            )}
          </div>
          <textarea
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            rows={5}
            placeholder={mode === 'note' ? 'Write an internal note — staff only, recorded in the timeline…' : 'Write a reply to the requester…'}
            className={inputCls}
          />
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-muted-foreground">
              {mode === 'note'
                ? 'Notes are events on the ticket timeline. They never enter the conversation and the requester never sees them.'
                : 'Macros, canned replies, and templates only draft — sending is always yours.'}
            </p>
            <button
              onClick={send}
              disabled={sending || !draftText.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer disabled:opacity-60"
            >
              <Send className="size-3.5" /> {sending ? 'Sending…' : mode === 'note' ? 'Add note' : 'Send reply'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
