"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button, FormField, StatusBadge, EmptyState } from "@/components/ads/ui";
import { money } from "@/components/ads/ads-data";

// Ad group detail (Y12) — one group from GET /api/ads/groups with its
// budget, delivery type, placements, targeting, and frequency-capping
// document editable through PATCH /api/ads/groups. Serve reads the
// same row, so edits change delivery.

interface Group {
  id: string;
  campaign_id: string;
  campaign_name: string;
  name: string;
  budget: number | null;
  placements: string[] | null;
  targeting: Record<string, unknown> | null;
  delivery_type: string | null;
  frequency_capping: Record<string, unknown> | null;
  status: string;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function GroupDetail({ groupId }: { groupId: string }) {
  const [group, setGroup] = useState<Group | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [budget, setBudget] = useState("");
  const [deliveryType, setDeliveryType] = useState("standard");
  const [capMax, setCapMax] = useState("");
  const [capWindow, setCapWindow] = useState("");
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
      setBudget(found.budget != null ? String(found.budget) : "");
      setDeliveryType(found.delivery_type ?? "standard");
      const cap = (found.frequency_capping ?? {}) as Record<string, unknown>;
      setCapMax(cap.max_impressions != null ? String(cap.max_impressions) : "");
      setCapWindow(cap.window_hours != null ? String(cap.window_hours) : "");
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
        body: JSON.stringify({
          id: groupId,
          budget: budget === "" ? null : Number(budget),
          delivery_type: deliveryType,
          frequency_capping:
            capMax === ""
              ? null
              : { max_impressions: Number(capMax), window_hours: Number(capWindow || 24) },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "save_failed");
      setNotice("Ad group saved — serve reads the updated group on the next request.");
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
            <div className="flex justify-between"><dt className="text-neutral-500">Placements</dt><dd className="text-neutral-900">{group.placements?.length ? group.placements.join(", ") : "All"}</dd></div>
            <div className="flex justify-between"><dt className="text-neutral-500">Locations</dt><dd className="text-neutral-900">{locations || "Everywhere"}</dd></div>
            <div className="flex justify-between"><dt className="text-neutral-500">Budget</dt><dd className="text-neutral-900">{group.budget != null ? money(group.budget) : "Campaign budget"}</dd></div>
          </dl>
          <div className="mt-5">
            <Button variant="secondary" onClick={toggleStatus}>
              {group.status === "active" ? "Pause group" : "Activate group"}
            </Button>
          </div>
        </div>
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h3 className="mb-4 text-sm font-semibold text-neutral-900">Budget, delivery & frequency</h3>
          <div className="space-y-4">
            <FormField label="Group budget ($)">
              <input className={inputCls} type="number" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="Campaign budget" />
            </FormField>
            <FormField label="Delivery type">
              <select className={inputCls} value={deliveryType} onChange={(e) => setDeliveryType(e.target.value)}>
                <option value="standard">Standard</option>
                <option value="accelerated">Accelerated</option>
              </select>
            </FormField>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Frequency cap — max impressions">
                <input className={inputCls} type="number" min={1} value={capMax} onChange={(e) => setCapMax(e.target.value)} placeholder="No cap" />
              </FormField>
              <FormField label="Cap window (hours)">
                <input className={inputCls} type="number" min={1} value={capWindow} onChange={(e) => setCapWindow(e.target.value)} placeholder="24" />
              </FormField>
            </div>
            <Button onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save group"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
