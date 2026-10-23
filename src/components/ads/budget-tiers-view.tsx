"use client";

import { useEffect, useState } from "react";
import { DataTable, EmptyState, FormField } from "@/components/ads/ui";
import { money } from "@/components/ads/ads-data";

// Budget Tier Recommendations (Y10) — the platform's tier reference
// data (ad_budget_tiers via /api/ads/budget-tiers), with the tier that
// matches a given daily budget picked out by the API itself. The
// matrix variant lays the same tiers out as a comparison grid.

interface Tier {
  id: string;
  name: string;
  min_daily_budget: number;
  max_daily_budget: number | null;
  recommendation: string;
  features: string[];
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function BudgetTiersView({ matrix = false }: { matrix?: boolean }) {
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [daily, setDaily] = useState(50);
  const [recommended, setRecommended] = useState<Tier | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/ads/budget-tiers?daily_budget=${daily}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        setTiers(d.tiers ?? []);
        setRecommended(d.recommended ?? null);
      })
      .catch(() => setError("We couldn't load the budget tiers."));
  }, [daily]);

  if (error) return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (tiers.length === 0)
    return <EmptyState title="No budget tiers published" description="The platform has not published budget tiers yet." />;

  if (matrix) {
    return (
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {tiers.map((t) => (
          <div key={t.id} className="rounded-xl border border-neutral-200 bg-white p-5">
            <h3 className="text-base font-semibold text-neutral-900">{t.name}</h3>
            <p className="mt-1 text-sm text-neutral-500">
              {money(t.min_daily_budget)} – {t.max_daily_budget ? money(t.max_daily_budget) : "no cap"} / day
            </p>
            <ul className="mt-3 space-y-1.5 text-sm text-neutral-700">
              {(t.features ?? []).map((f) => (
                <li key={f} className="flex gap-2"><span className="text-emerald-500">✓</span>{f}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6 max-w-xs">
        <FormField label="Your daily budget ($) — see the recommended tier">
          <input className={inputCls} type="number" min={1} value={daily} onChange={(e) => setDaily(Number(e.target.value))} />
        </FormField>
      </div>
      {recommended && (
        <p className="mb-4 rounded-lg bg-orange-50 px-4 py-3 text-sm text-orange-800">
          At {money(daily)}/day the recommended tier is <strong>{recommended.name}</strong> —{" "}
          {recommended.recommendation}
        </p>
      )}
      <DataTable
        columns={[
          { key: "name", label: "Tier", render: (v: string, row: Tier) => (
            <span className="font-medium text-neutral-900">
              {v}
              {recommended?.id === row.id && <span className="ml-2 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-700">Recommended for you</span>}
            </span>
          ) },
          { key: "range", label: "Daily budget", render: (_: unknown, row: Tier) => `${money(row.min_daily_budget)} – ${row.max_daily_budget ? money(row.max_daily_budget) : "no cap"}` },
          { key: "recommendation", label: "Recommendation" },
          { key: "features", label: "Includes", render: (v: string[]) => (v ?? []).join(" · ") },
        ]}
        data={tiers}
      />
    </div>
  );
}
