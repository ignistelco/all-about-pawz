"use client";

import { useCallback, useEffect, useState } from "react";
import { MetricCard, Button, FormField, EmptyState } from "@/components/ads/ui";
import { count, money } from "@/components/ads/ads-data";

// Estimated Results + Delivery Likelihood (Y8/Y9) — the standalone
// calculator over POST /api/ads/estimates: rate-card CPMs for the
// chosen placements, forecast booked-vs-projected where the engine
// has projections, and the org's own click/conversion history. The
// create wizard's estimate panel uses the same rate card inline; this
// is the full tool with the likelihood basis stated on the surface.

interface Placement {
  key: string;
  name?: string;
  label?: string;
  cpm_cents: number;
  active: boolean;
}
interface Estimate {
  impressions: { low: number; mid: number; high: number };
  clicks: number;
  conversions: number;
  avg_cpm_cents: number;
  ctr_used: number;
  delivery_likelihood: number;
  basis: string;
  rates_basis: string;
  competing_campaigns: number;
  forecast: { projected: number; booked: number } | null;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function EstimatesTool({ likelihoodOnly = false }: { likelihoodOnly?: boolean }) {
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [budget, setBudget] = useState(350);
  const [days, setDays] = useState(7);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);

  useEffect(() => {
    fetch("/api/ads/placements")
      .then((r) => r.json())
      .then((d) => {
        const rows: Placement[] = (d.placements ?? []).filter((p: Placement) => p.active);
        setPlacements(rows);
        if (rows[0]) setSelected(new Set([rows[0].key]));
      })
      .catch(() => setError("We couldn't load the placement inventory."));
  }, []);

  const run = useCallback(async () => {
    if (selected.size === 0) return;
    setRunning(true);
    setError("");
    try {
      const res = await fetch("/api/ads/estimates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ budget, days, placement_keys: [...selected] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "estimate_failed");
      setEstimate(data.estimate);
    } catch {
      setError("The estimate couldn't be computed right now.");
    } finally {
      setRunning(false);
    }
  }, [budget, days, selected]);

  useEffect(() => {
    if (selected.size) run();
  }, [selected, run]);

  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelected(next);
  };

  const likelihood = estimate?.delivery_likelihood ?? 0;

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <div className="space-y-4">
            <FormField label="Total budget">
              <input
                className={inputCls}
                type="number"
                min={5}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
              />
            </FormField>
            <FormField label="Flight length (days)">
              <input
                className={inputCls}
                type="number"
                min={1}
                max={92}
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
              />
            </FormField>
            <FormField label="Placements">
              <div className="space-y-2">
                {placements.map((p) => (
                  <label key={p.key} className="flex items-center justify-between gap-2 text-sm text-neutral-700">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selected.has(p.key)}
                        onChange={() => toggle(p.key)}
                      />
                      {p.name ?? p.label ?? p.key}
                    </span>
                    <span className="text-xs text-neutral-400">{money(p.cpm_cents / 100)} CPM</span>
                  </label>
                ))}
                {placements.length === 0 && (
                  <p className="text-sm text-neutral-400">No active placements.</p>
                )}
              </div>
            </FormField>
            <Button onClick={run} disabled={running || selected.size === 0}>
              {running ? "Calculating…" : "Recalculate"}
            </Button>
          </div>
        </div>
        <div>
          {!estimate ? (
            <EmptyState
              title="Choose placements to see the estimate"
              description="Estimates price from the live rate card — the same prices serve bills impressions at."
            />
          ) : likelihoodOnly ? (
            <div className="space-y-4">
              <MetricCard
                label="Delivery likelihood"
                value={`${likelihood}%`}
                delta={
                  estimate.basis === "inventory_forecasts"
                    ? "Based on booked vs projected inventory for these placements"
                    : `Based on open inventory — ${estimate.competing_campaigns} campaigns currently competing`
                }
                deltaType={likelihood >= 70 ? "positive" : likelihood >= 45 ? "neutral" : "negative"}
              />
              {estimate.forecast && (
                <div className="grid grid-cols-2 gap-4">
                  <MetricCard label="Projected impressions" value={count(estimate.forecast.projected)} />
                  <MetricCard label="Already booked" value={count(estimate.forecast.booked)} />
                </div>
              )}
              <p className="rounded-xl border border-neutral-200 bg-white p-5 text-sm text-neutral-600">
                Likelihood compares your requested delivery against the inventory the forecasting
                engine has projected for the selected placements over the next {days} days. A low
                score means the placements are heavily booked — widen the flight or add placements
                to raise it.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <MetricCard label="Est. impressions" value={count(estimate.impressions.mid)} delta={`Range ${count(estimate.impressions.low)} – ${count(estimate.impressions.high)}`} />
                <MetricCard label="Est. clicks" value={count(estimate.clicks)} delta={`At ${(estimate.ctr_used * 100).toFixed(2)}% CTR (${estimate.rates_basis === "organization_history" ? "your history" : "platform default"})`} />
                <MetricCard label="Est. conversions" value={count(estimate.conversions)} />
                <MetricCard label="Delivery likelihood" value={`${likelihood}%`} deltaType={likelihood >= 70 ? "positive" : likelihood >= 45 ? "neutral" : "negative"} />
              </div>
              <p className="rounded-xl border border-neutral-200 bg-white p-5 text-sm text-neutral-600">
                Priced at an average {money(estimate.avg_cpm_cents / 100)} CPM from the live rate card
                across {selected.size} placement{selected.size === 1 ? "" : "s"},{" "}
                {estimate.competing_campaigns} active campaign{estimate.competing_campaigns === 1 ? "" : "s"}{" "}
                currently competing for the same inventory. Estimates are planning figures, not a
                delivery guarantee.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
