"use client";

import { useCallback, useEffect, useState } from "react";
import { MetricCard, DataTable, EmptyState, Button, FormField } from "@/components/ads/ui";
import { fetchCampaigns, count, type CampaignRow } from "@/components/ads/ads-data";

// Split Testing (Y4) — real variant management over ad_campaign_splits.
// The advertiser picks a campaign, assigns its creatives to variants
// with weights, and saves; serve then assigns each viewer a variant
// deterministically by weight and per-creative analytics measure the
// test. Before this surface existed the wizard's split toggle set a
// flag nothing read.

interface Creative {
  id: string;
  headline: string | null;
  status: string;
}
interface Split {
  id: string;
  variant: string;
  weight: number;
  creative_id: string;
  creative_headline: string | null;
  impressions: number;
  clicks: number;
  conversions: number;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function SplitTestManager() {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [campaignId, setCampaignId] = useState("");
  const [creatives, setCreatives] = useState<Creative[]>([]);
  const [splits, setSplits] = useState<Split[]>([]);
  const [draft, setDraft] = useState<Array<{ variant: string; weight: number; creative_id: string }>>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchCampaigns()
      .then((rows) => {
        setCampaigns(rows);
        if (rows[0]) setCampaignId(rows[0].id);
      })
      .catch(() => setError("We couldn't load your campaigns."));
  }, []);

  const loadSplits = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const [sRes, dRes] = await Promise.all([
        fetch(`/api/ads/splits?campaign_id=${id}`),
        fetch(`/api/ads/campaigns/${id}`),
      ]);
      const sData = await sRes.json();
      const dData = await dRes.json();
      const loaded: Split[] = sData.splits ?? [];
      setSplits(loaded);
      setCreatives((dData.creatives ?? []) as Creative[]);
      setDraft(
        loaded.length
          ? loaded.map((s) => ({ variant: s.variant, weight: s.weight, creative_id: s.creative_id }))
          : [
              { variant: "A", weight: 50, creative_id: "" },
              { variant: "B", weight: 50, creative_id: "" },
            ],
      );
    } catch {
      setError("We couldn't load this campaign's split test.");
    }
  }, []);

  useEffect(() => {
    if (campaignId) loadSplits(campaignId);
  }, [campaignId, loadSplits]);

  const save = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/splits", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ campaign_id: campaignId, variants: draft.filter((v) => v.creative_id) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "save_failed");
      setNotice(`Split test saved — ${data.saved} variants are now being served by weight.`);
      loadSplits(campaignId);
    } catch {
      setError("The split test couldn't be saved. Each variant needs one of this campaign's creatives.");
    } finally {
      setSaving(false);
    }
  };

  const totalWeight = draft.reduce((a, v) => a + (Number(v.weight) || 0), 0);

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="mb-6 max-w-md">
        <FormField label="Campaign">
          <select className={inputCls} value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </FormField>
      </div>

      {splits.length > 0 && (
        <div className="mb-6">
          <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MetricCard label="Variants" value={splits.length} />
            <MetricCard label="Impressions" value={count(splits.reduce((a, s) => a + s.impressions, 0))} />
            <MetricCard label="Clicks" value={count(splits.reduce((a, s) => a + s.clicks, 0))} />
            <MetricCard label="Conversions" value={count(splits.reduce((a, s) => a + s.conversions, 0))} />
          </div>
          <DataTable
            columns={[
              { key: "variant", label: "Variant", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
              { key: "creative_headline", label: "Creative", render: (v: string | null) => v ?? "—" },
              { key: "weight", label: "Weight", render: (v: number) => `${v}` },
              { key: "impressions", label: "Impressions", render: (v: number) => count(v) },
              { key: "clicks", label: "Clicks", render: (v: number) => count(v) },
              {
                key: "ctr",
                label: "CTR",
                render: (_: unknown, row: Split) =>
                  row.impressions > 0 ? `${((row.clicks / row.impressions) * 100).toFixed(2)}%` : "—",
              },
            ]}
            data={splits}
          />
        </div>
      )}

      <div className="rounded-xl border border-neutral-200 bg-white p-5">
        <h2 className="mb-1 text-base font-semibold text-neutral-900">Configure variants</h2>
        <p className="mb-4 text-sm text-neutral-500">
          Each variant serves one of this campaign's creatives. Weights are relative — 50/50 is an even
          split. Viewers keep the variant they were assigned.
        </p>
        {creatives.length < 2 ? (
          <EmptyState
            title="This campaign needs at least two creatives"
            description="Add another creative to the campaign first, then come back to split-test them."
          />
        ) : (
          <div className="space-y-3">
            {draft.map((v, i) => (
              <div key={i} className="grid grid-cols-[80px_1fr_110px_40px] items-end gap-3">
                <FormField label="Variant">
                  <input
                    className={inputCls}
                    value={v.variant}
                    onChange={(e) => {
                      const next = [...draft];
                      next[i] = { ...v, variant: e.target.value };
                      setDraft(next);
                    }}
                  />
                </FormField>
                <FormField label="Creative">
                  <select
                    className={inputCls}
                    value={v.creative_id}
                    onChange={(e) => {
                      const next = [...draft];
                      next[i] = { ...v, creative_id: e.target.value };
                      setDraft(next);
                    }}
                  >
                    <option value="">Choose a creative…</option>
                    {creatives.map((c) => (
                      <option key={c.id} value={c.id}>{c.headline ?? c.id.slice(0, 8)}</option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Weight">
                  <input
                    className={inputCls}
                    type="number"
                    min={1}
                    max={100}
                    value={v.weight}
                    onChange={(e) => {
                      const next = [...draft];
                      next[i] = { ...v, weight: Number(e.target.value) };
                      setDraft(next);
                    }}
                  />
                </FormField>
                <button
                  className="pb-2 text-sm text-neutral-400 hover:text-red-500"
                  onClick={() => setDraft(draft.filter((_, j) => j !== i))}
                  aria-label="Remove variant"
                >
                  ✕
                </button>
              </div>
            ))}
            <div className="flex items-center gap-3 pt-2">
              <Button
                variant="secondary"
                onClick={() =>
                  setDraft([...draft, { variant: String.fromCharCode(65 + draft.length), weight: 50, creative_id: "" }])
                }
              >
                Add variant
              </Button>
              <Button onClick={save} disabled={saving || draft.filter((v) => v.creative_id).length < 2}>
                {saving ? "Saving…" : "Save split test"}
              </Button>
              <span className="text-xs text-neutral-400">Total weight {totalWeight}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
