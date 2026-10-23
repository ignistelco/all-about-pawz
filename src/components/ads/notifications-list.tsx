"use client";

import { useCallback, useEffect, useState } from "react";
import { EmptyState, Button, ActivityTimeline } from "@/components/ads/ui";

// Notification System (AC4) — the account's real inbox over
// ad_notifications. Platform events (billing runs, verification,
// campaign lifecycle) write these rows; here they are read and marked
// read. An empty inbox is an honest empty state — before this surface
// the notifications pages rendered fabricated items.

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  read_at: string | null;
  created_at: string;
}

export function NotificationsList() {
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/notifications");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      setItems(data.notifications ?? []);
      setUnread(data.unread ?? 0);
    } catch {
      setError("We couldn't load your notifications.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const markRead = async (id: string) => {
    await fetch("/api/ads/notifications", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => undefined);
    load();
  };

  const markAll = async () => {
    await fetch("/api/ads/notifications", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ all: true }),
    }).catch(() => undefined);
    load();
  };

  if (error) return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (items.length === 0)
    return (
      <EmptyState
        title="No notifications yet"
        description="Billing runs, verification decisions, and campaign lifecycle events land here as they happen."
      />
    );

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-neutral-500">
          {unread} unread of {items.length}
        </p>
        {unread > 0 && (
          <Button variant="secondary" onClick={markAll}>
            Mark all read
          </Button>
        )}
      </div>
      <div className="space-y-2">
        {items.map((n) => (
          <button
            key={n.id}
            onClick={() => !n.read_at && markRead(n.id)}
            className={`block w-full rounded-xl border p-4 text-left transition-colors ${
              n.read_at ? "border-neutral-100 bg-white" : "border-orange-200 bg-orange-50/40 hover:bg-orange-50"
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-neutral-900">{n.title}</span>
              <span className="shrink-0 text-xs text-neutral-400">
                {new Date(n.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              </span>
            </div>
            {n.body && <p className="mt-1 text-sm text-neutral-600">{n.body}</p>}
            <p className="mt-1 text-xs capitalize text-neutral-400">{n.type.replace(/_/g, " ")}{n.read_at ? "" : " · unread"}</p>
          </button>
        ))}
      </div>
      <div className="mt-6">
        <ActivityTimeline
          items={items.slice(0, 5).map((n) => ({
            id: n.id,
            action: n.title,
            user: n.type.replace(/_/g, " "),
            time: new Date(n.created_at).toLocaleDateString("en-US"),
          }))}
        />
      </div>
    </div>
  );
}
