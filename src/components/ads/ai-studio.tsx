"use client";

import { useEffect, useState } from "react";
import { Button, FormField, EmptyState } from "@/components/ads/ui";
import { fetchCampaigns, type CampaignRow } from "@/components/ads/ads-data";

// AI-Powered Creative Generation (Z5) — brief → draft variants from
// POST /api/ads/creatives/generate (the platform AI gateway), then the
// chosen variant is saved as a real creative through
// POST /api/ads/creatives. When the gateway is unavailable the API
// says so and this surface shows it — no copy is ever fabricated here.

interface Variant {
  headline: string;
  body: string;
  cta: string;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function AiStudio() {
  const [brief, setBrief] = useState("");
  const [objective, setObjective] = useState("traffic");
  const [variants, setVariants] = useState<Variant[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [campaignId, setCampaignId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    fetchCampaigns()
      .then((rows) => {
        setCampaigns(rows);
        if (rows[0]) setCampaignId(rows[0].id);
      })
      .catch(() => undefined);
  }, []);

  const generate = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    setVariants([]);
    try {
      const res = await fetch("/api/ads/creatives/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ brief, objective }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "generation_failed");
      setVariants(data.variants ?? []);
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : "Generation failed. Nothing was saved.",
      );
    } finally {
      setBusy(false);
    }
  };

  const save = async (v: Variant) => {
    if (!campaignId) {
      setError("Choose a campaign to save the variant into first.");
      return;
    }
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/creatives", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          campaign_id: campaignId,
          headline: v.headline,
          body: v.body,
          cta: v.cta,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "save_failed");
      setNotice(`Saved “${v.headline}” to the creative library.`);
    } catch {
      setError("The variant couldn't be saved as a creative.");
    }
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <div className="space-y-4">
            <FormField label="Brief" description="What the ad is for — the offer, the audience, the tone. The model writes only from this.">
              <textarea
                className={inputCls}
                rows={5}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder="Spring grooming special for Memphis dog owners — friendly, book ahead for weekends."
              />
            </FormField>
            <FormField label="Objective">
              <select className={inputCls} value={objective} onChange={(e) => setObjective(e.target.value)}>
                {["brand_awareness", "traffic", "engagement", "lead_generation", "app_installs", "sales"].map((o) => (
                  <option key={o} value={o}>{o.replace(/_/g, " ")}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Save variants into campaign">
              <select className={inputCls} value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </FormField>
            <Button onClick={generate} disabled={busy || !brief}>
              {busy ? "Generating…" : "Generate variants"}
            </Button>
          </div>
        </div>
        <div>
          {variants.length === 0 ? (
            <EmptyState
              title="No drafts yet"
              description="Write a brief and generate. Drafts are suggestions — nothing reaches your library until you save a variant."
            />
          ) : (
            <div className="space-y-4">
              {variants.map((v, i) => (
                <div key={i} className="rounded-xl border border-neutral-200 bg-white p-5">
                  <h3 className="text-base font-semibold text-neutral-900">{v.headline}</h3>
                  <p className="mt-1 text-sm text-neutral-600">{v.body}</p>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-700">{v.cta}</span>
                    <Button variant="secondary" onClick={() => save(v)} disabled={!campaignId}>
                      Save as creative
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
