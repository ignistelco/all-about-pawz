'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, LifeBuoy, Loader2, Search } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Support — the support WORK queue as a scoped surface inside the
// employee portal (Sunny, 2026-10-14). Assigned staff work this
// location's tickets here: the same queue the admin desk oversees,
// franchise-scoped, with the desk's facets. SLA clocks come from each
// ticket's own stamped due fields — an unstamped ticket shows no clock.
// A person without the assignment gets the plain not-part-of-your-role
// state (the API 403s).
// ============================================================================

interface TicketRow {
  id: string;
  ticketRef: string;
  requesterType: string;
  requesterName: string | null;
  requesterEmail: string | null;
  subject: string;
  category: string;
  status: string;
  priority: string;
  assigneeName: string | null;
  visibilityLevel: string;
  firstResponseDueAt: string | null;
  nextReplyDueAt: string | null;
  resolutionDueAt: string | null;
  firstResponseBreachedAt: string | null;
  resolutionBreachedAt: string | null;
  messageCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  createdAt: string;
}

const TZ = 'America/Chicago';
const fmtWhen = (iso: string | null) =>
  iso
    ? `${new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' })} · ${new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}`
    : null;

const STATUS_TABS = [
  { value: '', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'pending', label: 'Pending' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
] as const;

const CATEGORIES = ['', 'general', 'billing', 'technical', 'seller_support', 'payments', 'dmca', 'privacy_request', 'trust_safety', 'legal', 'law_enforcement', 'chargeback'];
const PRIORITIES = ['', 'low', 'normal', 'high', 'urgent'];
const ASSIGNEES = [
  { value: '', label: 'Anyone' },
  { value: 'me', label: 'Mine' },
  { value: 'unassigned', label: 'Unassigned' },
] as const;

const title = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());

function SlaClock({ t }: { t: TicketRow }) {
  if (t.resolutionBreachedAt) {
    return <span className="text-destructive font-medium">Resolution breached {fmtWhen(t.resolutionBreachedAt)}</span>;
  }
  if (t.firstResponseBreachedAt) {
    return <span className="text-destructive font-medium">First response breached {fmtWhen(t.firstResponseBreachedAt)}</span>;
  }
  if (t.status === 'resolved' || t.status === 'closed') return null;
  const due = t.resolutionDueAt || t.nextReplyDueAt || t.firstResponseDueAt;
  if (!due) return null;
  const overdue = new Date(due).getTime() < Date.now();
  return (
    <span className={overdue ? 'text-destructive font-medium' : undefined}>
      Due {fmtWhen(due)}{overdue ? ' — overdue' : ''}
    </span>
  );
}

const selectCls =
  'rounded-lg border border-border bg-background px-2.5 py-2 text-[12px] text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function EmployeeSupportQueuePage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [accessLevel, setAccessLevel] = useState('read');
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [priority, setPriority] = useState('');
  const [assignee, setAssignee] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ user_id: userId, page: String(page), pageSize: String(pageSize) });
      if (status) qs.set('status', status);
      if (category) qs.set('category', category);
      if (priority) qs.set('priority', priority);
      if (assignee) qs.set('assignee', assignee);
      if (q.trim()) qs.set('q', q.trim());
      const res = await fetch(`/api/employee/modules/support?${qs.toString()}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (res.status === 403) {
        setNotAssigned(true);
        setTickets([]);
        return;
      }
      if (!res.ok) throw new Error(j.error || 'Failed to load the queue');
      setTickets(Array.isArray(j.tickets) ? j.tickets : []);
      setCounts(j.counts || {});
      setTotal(typeof j.total === 'number' ? j.total : 0);
      if (typeof j.accessLevel === 'string') setAccessLevel(j.accessLevel);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load the queue');
    } finally {
      setLoading(false);
    }
  }, [userId, status, category, priority, assignee, q, page]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch(`/api/employee/modules/support/notifications?user_id=${encodeURIComponent(userId)}&limit=1`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { unread: 0 }))
      .then((j) => { if (alive) setUnread(typeof j.unread === 'number' ? j.unread : 0); })
      .catch(() => {});
    return () => { alive = false; };
  }, [userId]);

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Support</h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            This location’s support queue — every requester’s tickets, worked here.
            {accessLevel ? ` Your level: ${title(accessLevel)}.` : ''}
          </p>
        </div>
        <Link
          href="/employee/modules/support/notifications"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-card text-[12px] font-semibold text-foreground hover:bg-muted/40"
        >
          <Bell className="size-3.5" /> Notifications
          {unread > 0 && (
            <span className="inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-primary text-primary-foreground text-[11px] font-semibold">
              {unread}
            </span>
          )}
        </Link>
      </div>

      {notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <LifeBuoy className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Support isn’t part of your role. Management sets the areas in each person’s role —
            when Support is one of yours, it appears here as a regular page.
          </p>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 flex-wrap">
            {STATUS_TABS.map((t) => (
              <button
                key={t.value}
                onClick={() => { setStatus(t.value); setPage(1); }}
                className={cn(
                  'px-3 py-1.5 rounded-full text-[12px] font-semibold border cursor-pointer',
                  status === t.value
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-card text-muted-foreground border-border hover:bg-muted/40',
                )}
              >
                {t.label}
                {t.value && typeof counts[t.value] === 'number' ? ` · ${counts[t.value]}` : ''}
                {!t.value ? ` · ${Object.values(counts).reduce((a, b) => a + b, 0)}` : ''}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative w-full max-w-xs">
              <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={q}
                onChange={(e) => { setQ(e.target.value); setPage(1); }}
                placeholder="Search subject, ref, requester…"
                className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} className={selectCls}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c ? title(c) : 'All categories'}</option>
              ))}
            </select>
            <select value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }} className={selectCls}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>{p ? title(p) : 'All priorities'}</option>
              ))}
            </select>
            <select value={assignee} onChange={(e) => { setAssignee(e.target.value); setPage(1); }} className={selectCls}>
              {ASSIGNEES.map((a) => (
                <option key={a.value} value={a.value}>{a.label}</option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
              <Loader2 className="size-4 animate-spin" /> Loading the queue…
            </div>
          ) : error ? (
            <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
              <p className="text-[13px] text-destructive">{error}</p>
              <button
                onClick={load}
                className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : tickets.length === 0 ? (
            <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
              <LifeBuoy className="size-8 text-muted-foreground mx-auto mb-3" />
              <p className="text-[13px] text-muted-foreground">
                No tickets match. When someone writes in — customer, staff, seller, or a DMCA notice — it lands in this queue.
              </p>
            </div>
          ) : (
            <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
              <div className="divide-y divide-border">
                {tickets.map((t) => (
                  <Link key={t.id} href={`/employee/modules/support/${t.id}`} className="block px-4 py-3.5 hover:bg-muted/40 transition-colors">
                    <div className="flex items-start gap-4">
                      <div className="flex-1 min-w-0">
                        <p className="text-[14px] font-semibold text-foreground truncate">
                          {t.subject}
                          <span className="ml-2 text-[11px] font-medium text-muted-foreground">{t.ticketRef}</span>
                          {t.visibilityLevel && t.visibilityLevel !== 'standard' && (
                            <span className="ml-2 inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase bg-muted text-muted-foreground border-border">
                              {t.visibilityLevel}
                            </span>
                          )}
                        </p>
                        <p className="text-[12px] text-muted-foreground truncate">
                          {[t.requesterName || t.requesterEmail || title(t.requesterType), title(t.category), t.lastMessagePreview].filter(Boolean).join(' · ')}
                        </p>
                        <p className="text-[11px] text-muted-foreground mt-1">
                          {t.messageCount} message{t.messageCount === 1 ? '' : 's'}
                          {t.assigneeName ? ` · Assigned to ${t.assigneeName}` : ' · Unassigned'}
                          {' · '}<SlaClock t={t} />
                        </p>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <span className={cn(
                          'inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase',
                          t.status === 'open' ? 'bg-primary/10 text-primary border-primary/20'
                            : t.status === 'pending' ? 'bg-warning/10 text-warning border-warning/20'
                              : 'bg-muted text-muted-foreground border-border',
                        )}>
                          {t.status}
                        </span>
                        <p className={cn(
                          'text-[11px] font-medium',
                          t.priority === 'urgent' || t.priority === 'high' ? 'text-destructive' : 'text-muted-foreground',
                        )}>
                          {title(t.priority)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">{fmtWhen(t.lastMessageAt || t.createdAt)}</p>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
              {pages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-border">
                  <p className="text-[12px] text-muted-foreground">{total} tickets · page {page} of {pages}</p>
                  <div className="flex gap-2">
                    <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1.5 rounded-lg border border-border text-[12px] font-semibold disabled:opacity-50 cursor-pointer">Previous</button>
                    <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 rounded-lg border border-border text-[12px] font-semibold disabled:opacity-50 cursor-pointer">Next</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
