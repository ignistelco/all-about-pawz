'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Bell, LifeBuoy, Loader2 } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Support notifications — the staffer's own support notifications:
// mentions, assignments, SLA warnings, escalations addressed to them.
// Read + mark-read; rows belong to the signed-in person only (the API
// predicates on their staff record).
// ============================================================================

interface Notif {
  id: string;
  kind: string;
  channel: string;
  ticketId: string | null;
  ticketRef: string | null;
  ref: string | null;
  readAt: string | null;
  createdAt: string;
}

const TZ = 'America/Chicago';
const fmtWhen = (iso: string | null) =>
  iso
    ? `${new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' })} · ${new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}`
    : null;
const title = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());

export default function EmployeeSupportNotificationsPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [items, setItems] = useState<Notif[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/employee/modules/support/notifications?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (res.status === 403) { setNotAssigned(true); setItems([]); return; }
      if (!res.ok) throw new Error(j.error || 'Failed to load notifications');
      setItems(Array.isArray(j.notifications) ? j.notifications : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const mark = async (body: Record<string, unknown>) => {
    if (!userId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/employee/modules/support/notifications?user_id=${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error('Failed to mark read');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to mark read');
    } finally {
      setBusy(false);
    }
  };

  const unread = items.filter((n) => !n.readAt).length;

  return (
    <div className="mx-auto w-full max-w-[900px] space-y-6 bg-background p-6 md:p-8">
      <Link href="/employee/modules/support" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary">
        <ArrowLeft className="size-3.5" /> Back to the queue
      </Link>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Support notifications</h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Mentions, assignments, SLA warnings, and escalations addressed to you.
          </p>
        </div>
        {unread > 0 && (
          <button
            onClick={() => mark({ all: true })}
            disabled={busy}
            className="px-3 py-2 rounded-lg border border-border bg-card text-[12px] font-semibold cursor-pointer disabled:opacity-60"
          >
            Mark all read
          </button>
        )}
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading notifications…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <LifeBuoy className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Support isn’t part of your role. Management sets the areas in each person’s role.
          </p>
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
        </div>
      ) : items.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <Bell className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Nothing addressed to you yet. When a ticket is assigned to you, mentions you, or raises an SLA warning on your work, it lands here.
          </p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
          <div className="divide-y divide-border">
            {items.map((n) => (
              <div key={n.id} className={cn('px-4 py-3 flex items-start gap-3', !n.readAt && 'bg-primary/5')}>
                <Bell className={cn('size-4 mt-0.5 shrink-0', n.readAt ? 'text-muted-foreground' : 'text-primary')} />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-foreground">
                    {title(n.kind)}
                    {n.ticketRef && (
                      <>
                        {' · '}
                        {n.ticketId ? (
                          <Link href={`/employee/modules/support/${n.ticketId}`} className="text-primary font-semibold">{n.ticketRef}</Link>
                        ) : (
                          n.ticketRef
                        )}
                      </>
                    )}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{fmtWhen(n.createdAt)}{n.readAt ? ` · read ${fmtWhen(n.readAt)}` : ' · unread'}</p>
                </div>
                {!n.readAt && (
                  <button
                    onClick={() => mark({ id: n.id })}
                    disabled={busy}
                    className="px-2.5 py-1.5 rounded-lg border border-border text-[12px] font-semibold cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    Mark read
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
