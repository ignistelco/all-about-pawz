"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button, FormField, StatusBadge } from "@/components/ads/ui";

// Ad group detail (Y12) — one group from GET /api/ads/groups.
// Ads v2: a group is a creative organizer inside one campaign.
// Its own editable facts are its name and status (a paused group's
// creatives never serve). Placements, targeting, and budget are the
// CAMPAIGN's — shown here as read-only context with the way over to
// the campaign that owns them.

interface Group {
  id: string;
  campaign_id: string;
  campaign_name: string;
  name: string;
  placements: string[] | null;
  targeting: Record<string, unknown> | null;
  creative_count?: number;
  status: string;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function GroupDetail({ groupId }: { groupId: string }) {
  const [group, setGroup] = useState<Group | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/groups");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      const found: Group | undefined = (data.groups ?? []).find((g: Group) => g.id === groupId);
      if (!found) {
        setError("This ad group doesn't exist on your account.");
        return;
      }
      setGroup(found);
      setName(found.name);
    } catch {
      setError("We couldn't load this ad group.");
    }
  }, [groupId]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/groups", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: groupId, name: name.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "save_failed");
      setNotice("Ad group saved.");
      load();
    } catch {
      setError("The ad group couldn't be saved.");
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async () => {
    if (!group) return;
    await fetch("/api/ads/groups", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: groupId, status: group.status === "active" ? "paused" : "active" }),
    }).catch(() => undefined);
    load();
  };

  if (error && !group) return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (!group) return <p className="text-sm text-neutral-400">Loading ad group…</p>;

  const targeting = (group.targeting ?? {}) as Record<string, unknown>;
  const locations = ((targeting.locations as string[]) ?? []).join(", ");
  const devices = ((targeting.devices as string[]) ?? []).join(", ");

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-neutral-900">{group.name}</h2>
              <p className="text-sm text-neutral-500">
                In{" "}
                <Link href={`/ads/campaigns/${group.campaign_id}`} className="font-medium text-neutral-900 underline">
                  {group.campaign_name}
                </Link>
              </p>
            </div>
            <StatusBadge status={group.status as never} label={group.status} />
          </div>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-neutral-500">Creatives in this group</dt><dd className="text-neutral-900">{group.creative_count ?? 0}</dd></div>
            <div className="flex justify-between"><dt className="text-neutral-500">Placements (campaign)</dt><dd className="text-neutral-900">{group.placements?.length ? group.placements.join(", ") : "All"}</dd></div>
            <div className="flex justify-between"><dt className="text-neutral-500">States (campaign)</dt><dd className="text-neutral-900">{locations || "Everywhere"}</dd></div>
            <div className="flex justify-between"><dt className="text-neutral-500">Devices (campaign)</dt><dd className="text-neutral-900">{devices || "All devices"}</dd></div>
            <div className="flex justify-between"><dt className="text-neutral-500">Budget</dt><dd className="text-neutral-900">Set on the campaign</dd></div>
          </dl>
          <div className="mt-5">
            <Button variant="secondary" onClick={toggleStatus}>
              {group.status === "active" ? "Pause group" : "Activate group"}
            </Button>
          </div>
        </div>
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h3 className="mb-4 text-sm font-semibold text-neutral-900">Group settings</h3>
          <div className="space-y-4">
            <FormField label="Group name">
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <p className="text-xs leading-relaxed text-neutral-500">
              Placements, categories, targeting, budgets, and frequency are set on the campaign and
              apply to every group in it. Edit them from the{" "}
              <Link href={`/ads/campaigns/${group.campaign_id}/edit`} className="font-medium text-neutral-900 underline">
                campaign&rsquo;s edit page
              </Link>
              .
            </p>
            <Button onClick={save} disabled={saving || !name.trim()}>
              {saving ? "Saving…" : "Save group"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
