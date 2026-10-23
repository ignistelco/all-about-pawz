"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, EmptyState } from "@/components/ads/ui";
import { count } from "@/components/ads/ads-data";

// Creative library tools (Z6) — search the real library and act in
// bulk. Search filters the library the API returns; bulk delete goes
// through DELETE /api/ads/creatives/[id] per selected creative.

interface Creative {
  id: string;
  headline: string | null;
  status: string;
  impressions: number;
  clicks: number;
  audio_url: string | null;
  image_url: string | null;
  created_at: string;
}

export function LibraryTools() {
  const [creatives, setCreatives] = useState<Creative[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const res = await fetch("/api/ads/creatives");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      setCreatives(data.creatives ?? []);
    } catch {
      setError("We couldn't load the library.");
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = creatives.filter((c) =>
    (c.headline ?? "").toLowerCase().includes(query.toLowerCase()),
  );

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const bulkDelete = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      for (const id of selected) {
        const res = await fetch(`/api/ads/creatives/${id}`, { method: "DELETE" });
        if (!res.ok) throw new Error("delete_failed");
      }
      setNotice(`${selected.size} creative${selected.size === 1 ? "" : "s"} deleted.`);
      setSelected(new Set());
      load();
    } catch {
      setError("Some creatives couldn't be deleted.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          className="w-72 rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none"
          placeholder="Search by headline…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="text-sm text-neutral-400">
          {count(filtered.length)} of {count(creatives.length)} creatives
        </span>
        {selected.size > 0 && (
          <Button onClick={bulkDelete} disabled={busy}>
            {busy ? "Deleting…" : `Delete ${selected.size} selected`}
          </Button>
        )}
      </div>
      {filtered.length === 0 ? (
        <EmptyState
          title="Nothing matches"
          description="No creatives in your library match that search."
          action={{ label: "Open the library", href: "/ads/creatives/library" }}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-neutral-100 bg-white">
          <table className="w-full">
            <thead>
              <tr className="border-b border-neutral-100 text-left text-xs font-medium uppercase tracking-wider text-neutral-400">
                <th className="w-10 px-4 py-3" />
                <th className="px-4 py-3">Creative</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Impressions</th>
                <th className="px-4 py-3">Clicks</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id} className="border-b border-neutral-50 text-sm last:border-0 hover:bg-neutral-50/50">
                  <td className="px-4 py-3">
                    <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} className="h-4 w-4" />
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/ads/creatives/library/${c.id}`} className="font-medium text-neutral-900 hover:underline">
                      {c.headline ?? "Untitled creative"}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-neutral-600">{c.audio_url ? "Audio" : "Image"}</td>
                  <td className="px-4 py-3 text-neutral-600">{count(c.impressions ?? 0)}</td>
                  <td className="px-4 py-3 text-neutral-600">{count(c.clicks ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
