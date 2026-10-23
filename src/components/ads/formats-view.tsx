"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MetricCard, Button } from "@/components/ads/ui";
import { count } from "@/components/ads/ads-data";

// Commerce Ad Formats (AC3) — the formats the platform can actually
// run today, counted from the account's real creative library: the
// creative shapes serve renders (image, audio, audio with companion).
// Each format card links to creating that shape. Formats the library
// cannot express yet (a multi-card carousel, a shoppable video) are
// named as not yet available rather than faked.

interface Creative {
  id: string;
  audio_url: string | null;
  companion_image: string | null;
  image_url: string | null;
}

export function FormatsView() {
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
  if (!creatives) return <p className="text-sm text-neutral-400">Loading formats…</p>;

  const image = creatives.filter((c) => c.image_url && !c.audio_url).length;
  const audio = creatives.filter((c) => c.audio_url && !c.companion_image).length;
  const companion = creatives.filter((c) => c.audio_url && c.companion_image).length;

  const formats = [
    {
      name: "Image ad",
      count: image,
      body: "One image, headline, body, and a call to action. Runs on every placement.",
    },
    {
      name: "Audio ad",
      count: audio,
      body: "An audio spot with headline and CTA. Add a companion image to give it a visual.",
    },
    {
      name: "Audio + companion",
      count: companion,
      body: "An audio spot with a synced companion image — the visual can change at markers you set in Companion Sync.",
    },
  ];

  return (
    <div>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <MetricCard label="Creatives in library" value={count(creatives.length)} />
        <MetricCard label="Formats live" value={formats.filter((f) => f.count > 0).length} delta="of 3 supported shapes" />
        <MetricCard label="Audio creatives" value={count(audio + companion)} />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {formats.map((f) => (
          <div key={f.name} className="rounded-xl border border-neutral-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-neutral-900">{f.name}</h3>
            <p className="mt-1 text-sm text-neutral-500">{f.body}</p>
            <p className="mt-3 text-sm text-neutral-700">
              <span className="font-medium text-neutral-900">{f.count}</span> in your library
            </p>
            <div className="mt-4">
              <Link href="/ads/creatives/create">
                <Button variant="secondary">Create this format</Button>
              </Link>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-6 rounded-xl border border-neutral-200 bg-white p-5 text-sm text-neutral-600">
        Not yet available: multi-card carousel and shoppable video formats. Serve renders the three
        shapes above; a carousel or shoppable format needs a multi-item creative the library does
        not store yet, so it is not offered here rather than simulated.
      </p>
    </div>
  );
}
