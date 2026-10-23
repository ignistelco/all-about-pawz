"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MetricCard, Button, EmptyState } from "@/components/ads/ui";
import { count } from "@/components/ads/ads-data";

// Ad Creative Studio (Z4) — the studio home over the real creative
// library: counts and the latest creatives from GET /api/ads/creatives,
// with the studio's working surfaces one click away (create, AI
// generation, library, companion sync). Before this, /ads/creatives
// listed six invented creatives.

interface Creative {
  id: string;
  headline: string | null;
  image_url: string | null;
  audio_url: string | null;
  companion_image: string | null;
  status: string;
  impressions: number;
  clicks: number;
  created_at: string;
}

export function StudioHub() {
  const [creatives, setCreatives] = useState<Creative[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/ads/creatives")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        setCreatives(d.creatives ?? []);
      })
      .catch(() => setError("We couldn't load your creative library."));
  }, []);

  if (error) return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (!creatives) return <p className="text-sm text-neutral-400">Loading studio…</p>;

  const audio = creatives.filter((c) => c.audio_url).length;

  return (
    <div>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard label="Creatives" value={count(creatives.length)} />
        <MetricCard label="Audio creatives" value={count(audio)} />
        <MetricCard label="Impressions" value={count(creatives.reduce((a, c) => a + (c.impressions ?? 0), 0))} />
        <MetricCard label="Clicks" value={count(creatives.reduce((a, c) => a + (c.clicks ?? 0), 0))} />
      </div>
      <div className="mb-6 flex flex-wrap gap-2">
        <Link href="/ads/creatives/create"><Button>Create a creative</Button></Link>
        <Link href="/ads/creatives/ai"><Button variant="secondary">Generate with AI</Button></Link>
        <Link href="/ads/creatives/library"><Button variant="secondary">Open the library</Button></Link>
        <Link href="/ads/creatives/companion"><Button variant="secondary">Companion sync</Button></Link>
      </div>
      {creatives.length === 0 ? (
        <EmptyState
          title="Your studio is empty"
          description="Create the first creative — an image, an audio spot, or an audio spot with a companion visual."
          action={{ label: "Create a creative", href: "/ads/creatives/create" }}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {creatives.slice(0, 9).map((c) => (
            <Link
              key={c.id}
              href={`/ads/creatives/library/${c.id}`}
              className="rounded-xl border border-neutral-200 bg-white p-5 transition-colors hover:border-neutral-300"
            >
              {c.image_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.image_url} alt="" className="mb-3 h-32 w-full rounded-lg object-cover" />
              )}
              <h3 className="text-sm font-semibold text-neutral-900">{c.headline ?? "Untitled creative"}</h3>
              <p className="mt-1 text-xs text-neutral-400">
                {c.audio_url ? "Audio" : "Image"} · {count(c.impressions ?? 0)} impressions · {count(c.clicks ?? 0)} clicks
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
