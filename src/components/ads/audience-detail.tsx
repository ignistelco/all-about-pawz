"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, FormField, MetricCard, EmptyState } from "@/components/ads/ui";
import { count } from "@/components/ads/ads-data";

// Audience detail / edit (Z1) — one saved audience from
// /api/ads/audiences/[id]: its targeting document, size, and reach,
// with rename/re-target/delete through the same route.

interface Audience {
  id: string;
  name: string;
  targeting: Record<string, unknown> | null;
  criteria: Record<string, unknown> | null;
  size: number | null;
  reach: number | null;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";
const DEVICES = ["mobile", "tablet", "desktop"] as const;

export function AudienceDetail({ audienceId, editable }: { audienceId: string; editable: boolean }) {
  const router = useRouter();
  const [audience, setAudience] = useState<Audience | null>(null);
  const [form, setForm] = useState({ name: "", locations: "", languages: "", devices: [] as string[], age_range: "", gender: "All" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/ads/audiences/${audienceId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      const a: Audience = data.audience;
      setAudience(a);
      const t = (a.targeting ?? a.criteria ?? {}) as Record<string, unknown>;
      setForm({
        name: a.name,
        locations: ((t.locations as string[]) ?? []).join(", "),
        languages: ((t.languages as string[]) ?? []).join(", "),
        devices: (t.devices as string[]) ?? [],
        age_range: String(t.age_range ?? ""),
        gender: String(t.gender ?? "All"),
      });
    } catch {
      setError("We couldn't load this audience.");
    }
  }, [audienceId]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/ads/audiences/${audienceId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          targeting: {
            locations: form.locations.split(",").map((s) => s.trim()).filter(Boolean),
            languages: form.languages.split(",").map((s) => s.trim()).filter(Boolean),
            devices: form.devices,
            age_range: form.age_range,
            gender: form.gender,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "save_failed");
      setNotice("Audience saved. Campaigns created from it from now on use the new targeting; running campaigns keep the targeting they merged.");
      load();
    } catch {
      setError("The audience couldn't be saved.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      const res = await fetch(`/api/ads/audiences/${audienceId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("delete_failed");
      router.push("/ads/audiences");
    } catch {
      setError("The audience couldn't be deleted.");
    }
  };

  if (error && !audience)
    return <EmptyState title="Audience not found" description={error} action={{ label: "Back to audiences", href: "/ads/audiences" }} />;
  if (!audience) return <p className="text-sm text-neutral-400">Loading audience…</p>;

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <MetricCard label="Audience size" value={count(audience.size ?? 0)} />
        <MetricCard label="Measured reach" value={count(audience.reach ?? 0)} />
        <MetricCard label="Locations" value={((audience.targeting?.locations as string[]) ?? []).length || "All"} />
      </div>
      <div className="max-w-xl rounded-xl border border-neutral-200 bg-white p-5">
        <div className="space-y-4">
          <FormField label="Name">
            <input className={inputCls} value={form.name} disabled={!editable} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </FormField>
          <FormField label="Locations (comma separated)">
            <input className={inputCls} value={form.locations} disabled={!editable} onChange={(e) => setForm({ ...form, locations: e.target.value })} />
          </FormField>
          <FormField label="Languages (comma separated)">
            <input className={inputCls} value={form.languages} disabled={!editable} onChange={(e) => setForm({ ...form, languages: e.target.value })} />
          </FormField>
          <FormField label="Devices">
            <div className="flex gap-4">
              {DEVICES.map((d) => (
                <label key={d} className="flex items-center gap-2 text-sm text-neutral-700">
                  <input
                    type="checkbox"
                    disabled={!editable}
                    checked={form.devices.includes(d)}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        devices: e.target.checked ? [...form.devices, d] : form.devices.filter((x) => x !== d),
                      })
                    }
                  />
                  {d}
                </label>
              ))}
            </div>
          </FormField>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Age range">
              <input className={inputCls} value={form.age_range} disabled={!editable} onChange={(e) => setForm({ ...form, age_range: e.target.value })} placeholder="25-54" />
            </FormField>
            <FormField label="Gender">
              <select className={inputCls} value={form.gender} disabled={!editable} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                <option>All</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </FormField>
          </div>
          {editable ? (
            <div className="flex gap-2">
              <Button onClick={save} disabled={saving}>
                {saving ? "Saving…" : "Save audience"}
              </Button>
              <Button variant="secondary" onClick={remove}>
                Delete audience
              </Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => router.push(`/ads/audiences/${audienceId}/edit`)}>
              Edit audience
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
