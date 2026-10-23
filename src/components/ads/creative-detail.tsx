"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, FormField, MetricCard, EmptyState } from "@/components/ads/ui";
import { count } from "@/components/ads/ads-data";

// Creative detail (Z6/Z7) — one creative from the library with its
// delivery numbers and its fields editable through
// PATCH /api/ads/creatives/[id]; delete removes it.

interface Creative {
  id: string;
  campaign_id: string;
  headline: string | null;
  body: string | null;
  cta: string | null;
  link_url: string | null;
  image_url: string | null;
  audio_url: string | null;
  companion_image: string | null;
  av_sync: boolean;
  status: string;
  impressions: number;
  clicks: number;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function CreativeDetail({ creativeId }: { creativeId: string }) {
  const router = useRouter();
  const [creative, setCreative] = useState<Creative | null>(null);
  const [form, setForm] = useState({ headline: "", body: "", cta: "", image_url: "", audio_url: "", companion_image: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/creatives");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      const found: Creative | undefined = (data.creatives ?? []).find((c: Creative) => c.id === creativeId);
      if (!found) {
        setError("This creative isn't in your library.");
        return;
      }
      setCreative(found);
      setForm({
        headline: found.headline ?? "",
        body: found.body ?? "",
        cta: found.cta ?? "",
        image_url: found.image_url ?? "",
        audio_url: found.audio_url ?? "",
        companion_image: found.companion_image ?? "",
      });
    } catch {
      setError("We couldn't load this creative.");
    }
  }, [creativeId]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/ads/creatives/${creativeId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          headline: form.headline || null,
          body: form.body || null,
          cta: form.cta || null,
          image_url: form.image_url || null,
          audio_url: form.audio_url || null,
          companion_image: form.companion_image || null,
        }),
      });
      if (!res.ok) throw new Error("save_failed");
      setNotice("Creative saved.");
      load();
    } catch {
      setError("The creative couldn't be saved.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      const res = await fetch(`/api/ads/creatives/${creativeId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("delete_failed");
      router.push("/ads/creatives/library");
    } catch {
      setError("The creative couldn't be deleted.");
    }
  };

  if (error && !creative) return <EmptyState title="Creative not found" description={error} action={{ label: "Back to the library", href: "/ads/creatives/library" }} />;
  if (!creative) return <p className="text-sm text-neutral-400">Loading creative…</p>;

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <MetricCard label="Impressions" value={count(creative.impressions ?? 0)} />
        <MetricCard label="Clicks" value={count(creative.clicks ?? 0)} />
        <MetricCard
          label="CTR"
          value={creative.impressions > 0 ? `${(((creative.clicks ?? 0) / creative.impressions) * 100).toFixed(2)}%` : "—"}
        />
      </div>
      <div className="max-w-xl rounded-xl border border-neutral-200 bg-white p-5">
        <div className="space-y-4">
          <FormField label="Headline">
            <input className={inputCls} value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} />
          </FormField>
          <FormField label="Body">
            <textarea className={inputCls} rows={3} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          </FormField>
          <FormField label="Call to action">
            <input className={inputCls} value={form.cta} onChange={(e) => setForm({ ...form, cta: e.target.value })} />
          </FormField>
          <FormField label="Image URL">
            <input className={inputCls} value={form.image_url} onChange={(e) => setForm({ ...form, image_url: e.target.value })} />
          </FormField>
          <FormField label="Audio URL">
            <input className={inputCls} value={form.audio_url} onChange={(e) => setForm({ ...form, audio_url: e.target.value })} />
          </FormField>
          <FormField label="Companion image URL">
            <input className={inputCls} value={form.companion_image} onChange={(e) => setForm({ ...form, companion_image: e.target.value })} />
          </FormField>
          <div className="flex gap-2">
            <Button onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save creative"}
            </Button>
            <Button variant="secondary" onClick={remove}>
              Delete creative
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
