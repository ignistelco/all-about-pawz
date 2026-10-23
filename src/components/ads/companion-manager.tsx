"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, FormField, EmptyState } from "@/components/ads/ui";
import { AccountSettingsForm } from "@/components/ads/settings-form";

// Audio-Visual Companion Sync (Z7) — the real companion store on
// ad_creatives (audio_url / companion_image / av_sync /
// companion_creative_id) plus sync markers in ad_markers. The manager
// lists the account's audio creatives, edits each one's companion and
// sync flag through PATCH /api/ads/creatives/[id], and manages the
// markers where the companion changes. Fallback behavior is the
// account's companion settings document (below).

interface Creative {
  id: string;
  campaign_id: string;
  headline: string | null;
  audio_url: string | null;
  companion_image: string | null;
  av_sync: boolean;
  status: string;
}
interface Marker {
  id: string;
  position: number;
  type: string;
  duration: number | null;
  enabled: boolean;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function CompanionManager() {
  const [creatives, setCreatives] = useState<Creative[]>([]);
  const [selected, setSelected] = useState("");
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [companionUrl, setCompanionUrl] = useState("");
  const [avSync, setAvSync] = useState(false);
  const [newMarker, setNewMarker] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadCreatives = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/creatives");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      const all: Creative[] = data.creatives ?? [];
      setCreatives(all);
      if (all[0] && !selected) setSelected(all[0].id);
    } catch {
      setError("We couldn't load your creatives.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadCreatives();
  }, [loadCreatives]);

  const current = creatives.find((c) => c.id === selected);

  useEffect(() => {
    if (!current) return;
    setCompanionUrl(current.companion_image ?? "");
    setAvSync(current.av_sync === true);
    fetch(`/api/ads/markers?content_ref=${current.id}`)
      .then((r) => r.json())
      .then((d) => setMarkers(d.markers ?? []))
      .catch(() => setMarkers([]));
  }, [current]);

  const saveCompanion = async () => {
    if (!current) return;
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/ads/creatives/${current.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ companion_image: companionUrl || null, av_sync: avSync }),
      });
      if (!res.ok) throw new Error("save_failed");
      setNotice("Companion saved on the creative.");
      loadCreatives();
    } catch {
      setError("The companion couldn't be saved.");
    }
  };

  const addMarker = async () => {
    if (!current) return;
    try {
      const res = await fetch("/api/ads/markers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content_ref: current.id, position: newMarker, type: "companion_swap" }),
      });
      if (!res.ok) throw new Error("marker_failed");
      const again = await fetch(`/api/ads/markers?content_ref=${current.id}`);
      const d = await again.json();
      setMarkers(d.markers ?? []);
    } catch {
      setError("The marker couldn't be added.");
    }
  };

  const removeMarker = async (id: string) => {
    await fetch(`/api/ads/markers?id=${id}`, { method: "DELETE" }).catch(() => undefined);
    setMarkers(markers.filter((m) => m.id !== id));
  };

  const missing = creatives.filter((c) => c.audio_url && !c.companion_image);

  return (
    <div className="space-y-6">
      {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      {creatives.length === 0 ? (
        <EmptyState
          title="No creatives yet"
          description="Companion sync manages the visuals that accompany audio ads. Create a creative with an audio URL first."
          action={{ label: "Create a creative", href: "/ads/creatives/create" }}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-neutral-200 bg-white p-5">
            <div className="space-y-4">
              <FormField label="Creative">
                <select className={inputCls} value={selected} onChange={(e) => setSelected(e.target.value)}>
                  {creatives.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.headline ?? c.id.slice(0, 8)} {c.audio_url ? "(audio)" : ""}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Audio URL">
                <p className="text-sm text-neutral-600">{current?.audio_url ?? "No audio on this creative — add one from the creative editor."}</p>
              </FormField>
              <FormField label="Companion image URL" description="The visual shown while the audio plays.">
                <input className={inputCls} value={companionUrl} onChange={(e) => setCompanionUrl(e.target.value)} placeholder="https://…" />
              </FormField>
              <label className="flex items-center justify-between text-sm text-neutral-700">
                <span>AV sync on (companion follows the markers below)</span>
                <input type="checkbox" checked={avSync} onChange={(e) => setAvSync(e.target.checked)} className="h-4 w-4" />
              </label>
              <Button onClick={saveCompanion}>Save companion</Button>
            </div>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-5">
            <h3 className="mb-3 text-sm font-semibold text-neutral-900">Sync markers</h3>
            {markers.length === 0 ? (
              <p className="mb-4 text-sm text-neutral-500">
                No markers yet. A marker is the second where the companion visual changes.
              </p>
            ) : (
              <ul className="mb-4 space-y-2">
                {markers.map((m) => (
                  <li key={m.id} className="flex items-center justify-between rounded-lg bg-neutral-50 px-3 py-2 text-sm">
                    <span className="text-neutral-700">{m.position}s — {m.type.replace(/_/g, " ")}</span>
                    <button className="text-xs font-medium text-red-500 hover:underline" onClick={() => removeMarker(m.id)}>Remove</button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-end gap-3">
              <FormField label="Position (seconds)">
                <input className={inputCls} type="number" min={0} step="0.5" value={newMarker} onChange={(e) => setNewMarker(Number(e.target.value))} />
              </FormField>
              <Button variant="secondary" onClick={addMarker}>Add marker</Button>
            </div>
            <div className="mt-6 border-t border-neutral-100 pt-4">
              <h4 className="mb-1 text-sm font-semibold text-neutral-900">Fallback coverage</h4>
              <p className="text-sm text-neutral-500">
                {missing.length === 0
                  ? "Every audio creative has a companion image."
                  : `${missing.length} audio creative${missing.length === 1 ? " has" : "s have"} no companion — the account fallback below covers them.`}
              </p>
            </div>
          </div>
        </div>
      )}
      <div>
        <h3 className="mb-3 text-base font-semibold text-neutral-900">Companion behavior (account)</h3>
        <AccountSettingsForm kind="companion" />
      </div>
    </div>
  );
}
