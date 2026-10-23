"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeader, DataTable, EmptyState, Button } from "@/components/ads/ui";
import { count } from "@/components/ads/ads-data";

// Creative Library (Z6) — the account's real creatives from
// ad_creatives (with delivery counters written by serve/click).
// Before BL-5 this page rendered four invented assets ("Summer Vibes
// Banner", "Podcast Spot 30s") with fabricated play counts.

interface Creative {
  id: string;
  headline: string | null;
  audio_url: string | null;
  status: string;
  campaign_name: string | null;
  impressions: number;
  clicks: number;
  created_at: string;
}

export default function CreativeLibraryPage() {
  const [creatives, setCreatives] = useState<Creative[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/ads/creatives");
        if (!res.ok) throw new Error("load_failed");
        const data = await res.json();
        setCreatives(data.creatives ?? []);
      } catch {
        setError("We couldn't load your creative library — check your connection and refresh.");
      }
    })();
  }, []);

  return (
    <div>
      <PageHeader
        title="Creative Library"
        description="Every creative on your account, with the delivery serve and click have recorded."
        actions={<Link href="/ads/creatives/create"><Button>Create Ad</Button></Link>}
      />

      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {creatives.length === 0 ? (
        <EmptyState
          title="No creatives yet"
          description="Creatives you add to campaigns are stored here. A campaign with no creative can't serve."
          action={<Link href="/ads/creatives/create" className="text-sm font-medium text-neutral-900 underline">Create your first ad</Link>}
        />
      ) : (
        <DataTable
          columns={[
            { key: "displayName", label: "Creative", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
            { key: "formatLabel", label: "Format" },
            { key: "campaign_name", label: "Campaign", render: (v: string | null) => v ?? "—" },
            { key: "status", label: "Status", render: (v: string) => <span className="capitalize">{v}</span> },
            { key: "impressions", label: "Impressions", render: (v: number) => count(v) },
            { key: "clicks", label: "Clicks", render: (v: number) => count(v) },
            {
              key: "created_at", label: "Created",
              render: (v: string) =>
                new Date(v).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
            },
          ]}
          data={creatives.map((c) => ({
            ...c,
            displayName: c.headline ?? "Untitled creative",
            formatLabel: c.audio_url ? "Audio" : "Display",
          }))}
        />
      )}
    </div>
  );
}
