"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader, EmptyState } from "@/components/ads/ui";
import { count } from "@/components/ads/ads-data";

// Audio creatives (Z7) — the library filtered to creatives carrying an
// audio URL, where companion sync starts.
export default function AudioCreativesPage() {
  const [items, setItems] = useState<Array<{ id: string; headline: string | null; companion_image: string | null; impressions: number }>>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/ads/creatives")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        setItems((d.creatives ?? []).filter((c: { audio_url: string | null }) => c.audio_url));
      })
      .catch(() => setError("We couldn't load your audio creatives."));
  }, []);

  return (
    <div>
      <PageHeader
        title="Audio Creatives"
        description="Creatives with an audio spot — manage their companion visuals in Companion Sync."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Creatives", href: "/ads/creatives" },
          { label: "Audio" },
        ]}
      />
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {items.length === 0 ? (
        <EmptyState
          title="No audio creatives yet"
          description="Add an audio URL to a creative and it appears here, ready for a companion image."
          action={<Link href="/ads/creatives/create" className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-medium text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5">Create a creative</Link>}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((c) => (
            <Link key={c.id} href={`/ads/creatives/library/${c.id}`} className="rounded-xl border border-neutral-200 bg-white p-5 hover:border-neutral-300">
              <h3 className="text-sm font-semibold text-neutral-900">{c.headline ?? "Untitled creative"}</h3>
              <p className="mt-1 text-xs text-neutral-400">
                {c.companion_image ? "Companion set" : "No companion yet"} · {count(c.impressions ?? 0)} impressions
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
