'use client';

import { useEffect, useState } from 'react';
import { Bell, MailCheck, MailWarning, MailX } from 'lucide-react';

// ============================================================================
// Telemedicine §20.1 — the veterinarian's Notifications page.
//
// Reads GET /api/telemed/notifications, which for a vet returns the
// telemedicine sends recorded for them in email_messages (every
// sendEmail leg is recorded there) — consults routed/assigned to them
// by the §2.3 router. Real rows, or the honest states the API reports:
//   · storeExists false → no contact email is on file for this vet, so
//     no notifications could have been sent to them — stated plainly.
//   · notifications []  → wired and empty: nothing has been routed to
//     them yet (0 consults have ever been booked on the platform).
// ============================================================================

interface TelemedNotificationRow {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  relatedId: string | null;
  readAt: string | null;
  createdAt: string | null;
  deliveryStatus?: string | null;
  channel?: 'email' | 'in-app';
}

interface NotificationsPayload {
  party?: { type: string; name?: string };
  storeExists: boolean;
  notifications: TelemedNotificationRow[];
  unreadCount: number;
}

function fmtWhen(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('en-US', {
        timeZone: 'America/Chicago',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }) + ' CT';
}

function statusIcon(status: string | null | undefined) {
  if (status === 'SENT') return <MailCheck className="size-4 shrink-0 text-emerald-600" />;
  if (status === 'FAILED') return <MailX className="size-4 shrink-0 text-red-500" />;
  return <MailWarning className="size-4 shrink-0 text-amber-500" />;
}

export default function VetNotificationsPage() {
  const [data, setData] = useState<NotificationsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/telemed/notifications', { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!alive) return;
        if (!r.ok || !j) {
          setError(j?.error || "Your notifications couldn't be loaded. Please try again.");
        } else {
          setData(j as NotificationsPayload);
        }
      })
      .catch(() => {
        if (alive) setError("Your notifications couldn't be loaded. Please try again.");
      })
      .finally(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-lg bg-[#007C7D]/10 text-[#007C7D]">
          <Bell className="size-5" />
        </span>
        <div>
          <h1 className="text-lg font-bold leading-tight text-foreground">Notifications</h1>
          <p className="text-[13px] text-muted-foreground">
            Telemedicine notifications sent to you — consults routed to you, and referral leads
            delivered to you as a referral partner.
          </p>
        </div>
      </div>

      {!loaded && (
        <p className="mt-8 text-sm text-muted-foreground">Loading your notifications…</p>
      )}

      {loaded && error && (
        <div className="mt-8 rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted-foreground">
          {error}
        </div>
      )}

      {loaded && !error && data && !data.storeExists && (
        <div className="mt-8 rounded-xl border border-border bg-card px-4 py-6">
          <h2 className="text-sm font-semibold text-foreground">No notification address on file</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Notifications are sent to the contact email on your partner application, and none is
            recorded for your veterinarian account — so nothing could have been sent to you yet.
            Ask the platform admin to confirm the email on your application, and routing
            notifications will land here and in that inbox.
          </p>
        </div>
      )}

      {loaded && !error && data?.storeExists && data.notifications.length === 0 && (
        <div className="mt-8 rounded-xl border border-border bg-card px-4 py-6">
          <h2 className="text-sm font-semibold text-foreground">No notifications yet</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            When a telemedicine consult is routed to you, or a referral lead is delivered to
            you as a referral partner, the notification is recorded here. Nothing has been
            sent to you yet.
          </p>
        </div>
      )}

      {loaded && !error && data?.storeExists && data.notifications.length > 0 && (
        <ul className="mt-6 space-y-2">
          {data.notifications.map((n) => (
            <li
              key={n.id}
              className="flex items-start gap-3 rounded-xl border border-border bg-card px-4 py-3"
            >
              {n.channel === 'in-app' ? (
                <Bell className="size-4 shrink-0 text-[#007C7D]" />
              ) : (
                statusIcon(n.deliveryStatus)
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">
                  {n.link ? (
                    <a href={n.link} className="hover:underline">
                      {n.title}
                    </a>
                  ) : (
                    n.title
                  )}
                </p>
                {n.body ? (
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.body}</p>
                ) : null}
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {fmtWhen(n.createdAt)}
                  {n.channel === 'in-app'
                    ? ' · in your portal'
                    : `${n.deliveryStatus ? ` · ${n.deliveryStatus}` : ''} · email`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
