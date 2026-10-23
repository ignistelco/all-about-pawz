"use client";

import { useCallback, useEffect, useState } from "react";
import { MetricCard, EmptyState } from "@/components/ads/ui";
import { count } from "@/components/ads/ads-data";

// Audience Insights (Z3) — computed from the org's real saved
// audiences (targeting documents + stored size/reach) and its delivery
// totals, via GET /api/ads/insights. Facet counts describe the
// audiences the advertiser built; they are not panel estimates.

interface Audience {
  id: string;
  name: string;
  size: number | null;
  reach: number | null;
  targeting: Record<string, unknown> | null;
  criteria: Record<string, unknown> | null;
}
interface Insights {
  audiences: Audience[];
  delivery: { impressions: number; clicks: number; reach: number; conversions: number } | null;
  facets: Record<string, Record<string, number>>;
}

function FacetBlock({ title, bucket }: { title: string; bucket: Record<string, number> }) {
  const entries = Object.entries(bucket).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return null;
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-5">
      <h3 className="mb-3 text-sm font-semibold text-neutral-900">{title}</h3>
      <div className="space-y-2">
        {entries.map(([key, n]) => (
          <div key={key} className="flex items-center justify-between text-sm">
            <span className="text-neutral-700">{key}</span>
            <span className="text-neutral-400">{n} audience{n === 1 ? "" : "s"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AudienceInsightsView() {
  const [data, setData] = useState<Insights | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/insights");
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? "load_failed");
      setData(d);
    } catch {
      setError("We couldn't load audience insights.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (!data) return <p className="text-sm text-neutral-400">Loading insights…</p>;

  const totalSize = data.audiences.reduce((a, x) => a + (x.size ?? 0), 0);
  const totalReach = data.audiences.reduce((a, x) => a + (x.reach ?? 0), 0);

  return (
    <div>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard label="Saved audiences" value={data.audiences.length} />
        <MetricCard label="Combined audience size" value={count(totalSize)} />
        <MetricCard label="Measured reach" value={count(data.delivery?.reach ?? totalReach)} />
        <MetricCard label="Delivered impressions" value={count(data.delivery?.impressions ?? 0)} />
      </div>
      {data.audiences.length === 0 ? (
        <EmptyState
          title="No audiences to analyze yet"
          description="Insights build from the audiences you save — their targeting facets, sizes, and the delivery they receive."
          action={{ label: "Create an audience", href: "/ads/audiences/create" }}
        />
      ) : (
        <>
          <div className="mb-6 grid gap-4 md:grid-cols-2">
            {data.audiences.map((a) => {
              const t = (a.targeting ?? a.criteria ?? {}) as Record<string, unknown>;
              const locs = ((t.locations as string[]) ?? []).join(", ");
              const devices = ((t.devices as string[]) ?? []).join(", ");
              return (
                <div key={a.id} className="rounded-xl border border-neutral-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-neutral-900">{a.name}</h3>
                  <p className="mt-1 text-sm text-neutral-500">
                    {locs || "Everywhere"}{devices ? ` · ${devices}` : ""}
                  </p>
                  <div className="mt-3 flex gap-6 text-sm">
                    <span className="text-neutral-500">Size <span className="font-medium text-neutral-900">{count(a.size ?? 0)}</span></span>
                    <span className="text-neutral-500">Reach <span className="font-medium text-neutral-900">{count(a.reach ?? 0)}</span></span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <FacetBlock title="Locations targeted" bucket={data.facets.locations ?? {}} />
            <FacetBlock title="Languages targeted" bucket={data.facets.languages ?? {}} />
            <FacetBlock title="Devices targeted" bucket={data.facets.devices ?? {}} />
            <FacetBlock title="Gender targeting" bucket={data.facets.genders ?? {}} />
          </div>
        </>
      )}
    </div>
  );
}
