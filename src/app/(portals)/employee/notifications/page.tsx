'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, Loader2 } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Employee · Notifications (K3, employee leg) — the staff member's own
// notifications from public.employee_notifications: broadcasts and
// notices addressed to them, with read state they control. The admin
// broadcast writer is a separate surface; until management sends one,
// this list is honestly empty and says why.
// ============================================================================

interface StaffNotification {
  id: string;
  type: string;
  title: string | null;
  body: string | null;
  isRead: boolean;
  link: string | null;
  createdAt: string;
}

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

export default function EmployeeNotificationsPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [notifications, setNotifications] = useState<StaffNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);

  const unread = notifications.filter((n) => !n.isRead).length;

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/employee/notifications?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load notifications');
      setNotifications(Array.isArray(j.notifications) ? j.notifications : []);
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

  const patch = useCallback(
    async (payload: { id?: string; all?: boolean }) => {
      if (!userId) return;
      setMarking(true);
      try {
        await fetch('/api/employee/notifications', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_id: userId, ...payload }),
        });
        await load();
      } finally {
        setMarking(false);
      }
    },
    [userId, load],
  );

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Notifications</h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Broadcasts and notices from management, addressed to you.
            {unread > 0 && (
              <>
                {' '}
                <span className="font-semibold text-foreground">{unread} unread</span>
              </>
            )}
          </p>
        </div>
        {unread > 0 && (
          <button
            onClick={() => patch({ all: true })}
            disabled={marking}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
          >
            {marking ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCheck className="size-3.5" />}
            Mark all read
          </button>
        )}
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-[13px] text-muted-foreground flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" /> Loading notifications…
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-[13px] text-destructive">{error}</div>
      ) : notifications.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-center">
          <Bell className="size-8 mx-auto text-muted-foreground/50" />
          <p className="text-[14px] font-medium text-foreground mt-3">No notifications yet</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            When management sends a broadcast or a notice to staff, it lands here.
          </p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden divide-y divide-border">
          {notifications.map((n) => (
            <div key={n.id} className={cn('px-4 py-3 flex gap-3', !n.isRead && 'bg-primary/[0.03]')}>
              <div
                className={cn(
                  'size-9 rounded-lg border flex items-center justify-center shrink-0',
                  n.isRead
                    ? 'bg-muted text-muted-foreground border-border'
                    : 'bg-primary/10 text-primary border-primary/20',
                )}
              >
                <Bell className="size-4" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-medium text-foreground">
                  {n.title || n.type.replace(/_/g, ' ')}
                  {!n.isRead && <span className="ml-2 align-middle size-2 inline-block rounded-full bg-primary" />}
                </p>
                {n.body && <p className="text-[13px] text-muted-foreground whitespace-pre-wrap mt-0.5">{n.body}</p>}
                <p className="text-[11px] text-muted-foreground mt-1">{fmtWhen(n.createdAt)}</p>
              </div>
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                {n.link && (
                  <a href={n.link} className="text-[12px] font-semibold text-primary hover:text-primary/80">
                    Open →
                  </a>
                )}
                {!n.isRead && (
                  <button
                    onClick={() => patch({ id: n.id })}
                    disabled={marking}
                    className="text-[12px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-60 cursor-pointer"
                  >
                    Mark read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
