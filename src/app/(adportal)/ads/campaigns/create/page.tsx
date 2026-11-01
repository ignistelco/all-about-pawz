"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { PageHeader, Button, FormField } from "@/components/ads/ui";

// Create-campaign wizard for the Ads v2 subsystem (spec §22):
// name -> tier -> placements -> targeting -> schedule -> budget
// controls -> frequency -> creative -> launch. Every field lands in
// the new tables via POST /api/ads/campaigns; "Submit for review"
// then drives POST /:id/launch into preflight. Prices come from the
// active rate card (GET /api/ads/inventory); categories come from
// the marketplace taxonomy tree (GET /api/shop/categories) and are
// stored by node id — never copied. Frequency is a property of the
// tier and is only ever displayed, never edited per campaign.

const STEPS = [
  "Campaign",
  "Tier",
  "Placements",
  "Targeting",
  "Schedule",
  "Budget Controls",
  "Frequency",
  "Creative",
  "Launch",
];

type TierInfo = {
  code: string;
  name: string;
  priority: number;
  max_ads_per_page: number;
  frequency_cap_daily: number;
};
type PlacementInfo = {
  code: string;
  name: string;
  max_per_page: number;
  rates: Record<string, number>;
};
type TaxNode = {
  id: string;
  name: string;
  slug: string;
  children?: TaxNode[];
};

const SPECIAL_CATEGORIES = ["None", "Credit", "Employment", "Housing", "Social Issues"];
const SIZE_PRESETS = [
  { label: "Landscape 1200 x 628", w: 1200, h: 628 },
  { label: "Square 1080 x 1080", w: 1080, h: 1080 },
  { label: "Medium rectangle 300 x 250", w: 300, h: 250 },
  { label: "Leaderboard 728 x 90", w: 728, h: 90 },
];
const DEVICE_BITS: Record<string, number> = { desktop: 1, tablet: 2, mobile: 4 };

function isoDay(dateStr: string, endOfDay: boolean): string {
  const d = new Date(`${dateStr}T${endOfDay ? "23:59:59" : "00:00:00"}`);
  return d.toISOString();
}
function todayPlus(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function CreateCampaignPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [specialCategory, setSpecialCategory] = useState("None");
  const [tierCode, setTierCode] = useState("silver");
  const [selectedPlacements, setSelectedPlacements] = useState<Set<string>>(new Set());
  const [categoryIds, setCategoryIds] = useState<Set<string>>(new Set());
  const [matchMode, setMatchMode] = useState<"exact" | "descendants">("descendants");
  const [tree, setTree] = useState<TaxNode[]>([]);
  const [statesText, setStatesText] = useState("");
  const [languagesText, setLanguagesText] = useState("");
  const [devices, setDevices] = useState<Set<string>>(new Set());
  const [includeLoggedIn, setIncludeLoggedIn] = useState(true);
  const [includeAnonymous, setIncludeAnonymous] = useState(true);
  const [startDate, setStartDate] = useState(todayPlus(0));
  const [endDate, setEndDate] = useState(todayPlus(30));
  const [dailyBudget, setDailyBudget] = useState("");
  const [lifetimeBudget, setLifetimeBudget] = useState("");
  const [groupName, setGroupName] = useState("Group 1");
  const [creativeName, setCreativeName] = useState("");
  const [assetUrl, setAssetUrl] = useState("");
  const [clickUrl, setClickUrl] = useState("");
  const [headline, setHeadline] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [cta, setCta] = useState("Shop Now");
  const [sizeIdx, setSizeIdx] = useState(0);
  const [companionUrl, setCompanionUrl] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [tiers, setTiers] = useState<TierInfo[]>([]);
  const [placements, setPlacements] = useState<PlacementInfo[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [reviewNote, setReviewNote] = useState("");

  useEffect(() => {
    // K1: opening the Ad Center activates the advertiser row for
    // this user (idempotent); the row IS the upgrade.
    fetch("/api/ads/account", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {});
    fetch("/api/ads/inventory")
      .then((r) => (r.ok ? r.json() : { tiers: [], placements: [] }))
      .then((d) => {
        setTiers((d.tiers ?? []).filter((t: TierInfo) => t.code !== "house"));
        setPlacements(d.placements ?? []);
      })
      .catch(() => {});
    fetch("/api/shop/categories")
      .then((r) => (r.ok ? r.json() : {}))
      .then((d: any) => setTree(d.tree ?? d.categories ?? []))
      .catch(() => setTree([]));
  }, []);

  const tier = tiers.find((t) => t.code === tierCode);
  const flatTree = useMemo(() => {
    const out: Array<{ node: TaxNode; depth: number }> = [];
    const walk = (nodes: TaxNode[], depth: number) => {
      for (const n of nodes) {
        out.push({ node: n, depth });
        if (n.children?.length) walk(n.children, depth + 1);
      }
    };
    walk(tree, 0);
    return out;
  }, [tree]);

  const selectedRates = placements
    .filter((p) => selectedPlacements.has(p.code))
    .map((p) => p.rates[tierCode])
    .filter((v): v is number => typeof v === "number");
  const avgCpm = selectedRates.length
    ? Math.round(selectedRates.reduce((a, b) => a + b, 0) / selectedRates.length)
    : 0;
  const dailyNum = dailyBudget ? Number(dailyBudget) : 0;
  const estImpressions = avgCpm > 0 && dailyNum > 0 ? Math.round((dailyNum * 100000) / avgCpm) : 0;

  const toggleIn = (set: Set<string>, v: string, apply: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    apply(next);
  };

  const submit = async (forReview: boolean) => {
    setSaveError("");
    setReviewNote("");
    if (!name.trim()) {
      setSaveError("Give the campaign a name (step 1) before saving.");
      return;
    }
    if (forReview && selectedPlacements.size === 0) {
      setSaveError("Pick at least one placement (step 3) before submitting for review.");
      return;
    }
    if (forReview && (!assetUrl.trim() || !clickUrl.trim())) {
      setSaveError("Add a creative image URL and destination URL (step 8) before submitting for review.");
      return;
    }
    setSaving(true);
    try {
      const deviceMask = [...devices].reduce((m, d) => m | (DEVICE_BITS[d] ?? 0), 0) || 7;
      const assets: Array<{ kind: string; asset_url: string }> = [];
      if (companionUrl.trim()) assets.push({ kind: "companion_image", asset_url: companionUrl.trim() });
      if (audioUrl.trim()) assets.push({ kind: "audio", asset_url: audioUrl.trim() });
      const res = await fetch("/api/ads/campaigns", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          tier_code: tierCode,
          special_category: specialCategory === "None" ? null : specialCategory,
          placements: [...selectedPlacements],
          category_ids: [...categoryIds],
          category_match_mode: matchMode,
          starts_at: isoDay(startDate, false),
          ends_at: isoDay(endDate, true),
          daily_budget_cents: dailyNum > 0 ? Math.round(dailyNum * 100) : 0,
          lifetime_budget_cents: lifetimeBudget ? Math.round(Number(lifetimeBudget) * 100) : 0,
          targeting: {
            device_mask: deviceMask,
            language_codes: languagesText.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
            state_codes: statesText.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean),
            include_logged_in: includeLoggedIn,
            include_anonymous: includeAnonymous,
          },
          group_name: groupName.trim() || "Group 1",
          creatives:
            assetUrl.trim() && clickUrl.trim()
              ? [
                  {
                    name: creativeName.trim() || name.trim(),
                    asset_url: assetUrl.trim(),
                    click_url: clickUrl.trim(),
                    headline: headline.trim() || null,
                    body: bodyText.trim() || null,
                    cta: cta,
                    width: SIZE_PRESETS[sizeIdx].w,
                    height: SIZE_PRESETS[sizeIdx].h,
                    assets,
                  },
                ]
              : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveError(data.error ?? "Could not save the campaign. Try again.");
        return;
      }
      if (!forReview) {
        router.push("/ads/campaigns");
        return;
      }
      const launchRes = await fetch(`/api/ads/campaigns/${data.campaign.id}/launch`, { method: "POST" });
      const launchData = await launchRes.json().catch(() => ({}));
      if (launchRes.ok && launchData.status === "preflight") {
        setReviewNote("Submitted. Your campaign is in preflight review; it goes live when approved.");
        setTimeout(() => router.push("/ads/campaigns"), 1200);
        return;
      }
      if (launchData.error === "preflight_failed") {
        const failed = Object.entries(launchData.checks ?? {})
          .filter(([, v]) => v === false)
          .map(([k]) => k)
          .join(", ");
        setReviewNote(`Saved as a draft. Preflight needs attention: ${failed}. Fix these on the campaign and submit again.`);
        return;
      }
      setReviewNote("Saved as a draft. It can be submitted for review from the campaign list.");
    } catch {
      setSaveError("Could not save the campaign. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    "w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none";

  return (
    <div>
      <PageHeader title="Create Campaign" description={`Step ${step + 1} of ${STEPS.length} — ${STEPS[step]}`} />
      <div className="mb-8 flex items-center gap-1">
        {STEPS.map((s, i) => (
          <div key={s} className="flex items-center gap-1">
            <div className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold ${i < step ? "bg-brand-teal text-white" : i === step ? "border-2 border-brand-teal text-brand-teal" : "border border-neutral-200 text-neutral-400"}`}>
              {i < step ? "✓" : i + 1}
            </div>
            {i < STEPS.length - 1 && <div className={`h-px w-4 ${i < step ? "bg-neutral-900" : "bg-neutral-200"}`} />}
          </div>
        ))}
      </div>

      {step === 0 && (
        <div className="max-w-xl space-y-5">
          <FormField label="Campaign name">
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Autumn Grooming Launch" className={inputCls} />
          </FormField>
          <FormField label="Special ad category" description="Declare it if the campaign is about credit, employment, housing, or social issues. Declared campaigns get a compliance review before they can go live.">
            <select value={specialCategory} onChange={(e) => setSpecialCategory(e.target.value)} className={inputCls}>
              {SPECIAL_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Ad group name" description="Groups organize a campaign's creatives. Placements, categories, and budgets stay at campaign level.">
            <input type="text" value={groupName} onChange={(e) => setGroupName(e.target.value)} className={inputCls} />
          </FormField>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-neutral-900">Choose a delivery tier</h2>
          <p className="max-w-2xl text-sm text-neutral-500">
            Tiers are considered in order for every slot: Platinum first, then Gold, then Silver. Within a tier, the
            campaign that has delivered least today is served next, so delivery rotates fairly.
          </p>
          <div className="grid grid-cols-3 gap-4">
            {tiers.map((t) => (
              <button
                key={t.code}
                onClick={() => setTierCode(t.code)}
                className={`rounded-xl border p-5 text-left transition-colors ${tierCode === t.code ? "border-neutral-900 bg-neutral-50" : "border-neutral-200 hover:border-neutral-300"}`}
              >
                <h3 className="text-sm font-semibold text-neutral-900">{t.name}</h3>
                <p className="mt-2 text-xs text-neutral-500">Up to {t.frequency_cap_daily} impressions per viewer per day</p>
                <p className="text-xs text-neutral-500">Up to {t.max_ads_per_page} ad{t.max_ads_per_page === 1 ? "" : "s"} per page</p>
              </button>
            ))}
            {tiers.length === 0 && <p className="text-sm text-neutral-400">Tier inventory unavailable right now.</p>}
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-neutral-900">Placements</h2>
          <div className="grid grid-cols-2 gap-2">
            {placements.map((p) => (
              <label key={p.code} className="flex items-center justify-between gap-2 rounded-lg border border-neutral-100 bg-white px-4 py-3 text-sm text-neutral-700">
                <span className="flex items-center gap-2">
                  <input type="checkbox" checked={selectedPlacements.has(p.code)} onChange={() => toggleIn(selectedPlacements, p.code, setSelectedPlacements)} className="h-4 w-4 rounded border-neutral-300" />
                  {p.name}
                </span>
                {p.rates[tierCode] != null && (
                  <span className="text-xs text-neutral-400">${(p.rates[tierCode] / 100).toFixed(2)} CPM</span>
                )}
              </label>
            ))}
            {placements.length === 0 && <p className="text-sm text-neutral-400">Placement inventory unavailable right now.</p>}
          </div>
          <p className="text-xs text-neutral-400">The price shown is the published rate for your tier. It is fixed onto the campaign when it launches.</p>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-6">
          <div className="rounded-xl border border-neutral-100 bg-white p-5 space-y-4">
            <h3 className="text-sm font-semibold text-neutral-900">Categories</h3>
            <p className="text-xs text-neutral-500">Your ads appear on category pages you choose. Nothing selected = all categories.</p>
            <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-neutral-100 p-3">
              {flatTree.map(({ node, depth }) => (
                <label key={node.id} className="flex items-center gap-2 text-sm text-neutral-700" style={{ paddingLeft: depth * 16 }}>
                  <input type="checkbox" checked={categoryIds.has(node.id)} onChange={() => toggleIn(categoryIds, node.id, setCategoryIds)} className="h-4 w-4 rounded border-neutral-300" />
                  {node.name}
                </label>
              ))}
              {flatTree.length === 0 && <p className="text-sm text-neutral-400">Category tree unavailable right now.</p>}
            </div>
            <FormField label="Match">
              <select value={matchMode} onChange={(e) => setMatchMode(e.target.value as "exact" | "descendants")} className={inputCls}>
                <option value="descendants">This category and everything under it</option>
                <option value="exact">This category only</option>
              </select>
            </FormField>
          </div>
          <div className="rounded-xl border border-neutral-100 bg-white p-5 space-y-5">
            <h3 className="text-sm font-semibold text-neutral-900">Viewer targeting</h3>
            <FormField label="States (comma-separated)" description="Matched only when the viewer's state is known. Leave empty for everywhere.">
              <input type="text" value={statesText} onChange={(e) => setStatesText(e.target.value)} placeholder="e.g. TN, MS, AR" className={inputCls} />
            </FormField>
            <FormField label="Languages (comma-separated)">
              <input type="text" value={languagesText} onChange={(e) => setLanguagesText(e.target.value)} placeholder="e.g. en, es" className={inputCls} />
            </FormField>
            <FormField label="Devices">
              <div className="flex gap-4">
                {Object.keys(DEVICE_BITS).map((d) => (
                  <label key={d} className="flex items-center gap-2 text-sm capitalize text-neutral-700">
                    <input type="checkbox" checked={devices.has(d)} onChange={() => toggleIn(devices, d, setDevices)} className="h-4 w-4 rounded border-neutral-300" />
                    {d}
                  </label>
                ))}
              </div>
            </FormField>
            <div className="flex gap-6">
              <label className="flex items-center gap-2 text-sm text-neutral-700">
                <input type="checkbox" checked={includeLoggedIn} onChange={(e) => setIncludeLoggedIn(e.target.checked)} className="h-4 w-4 rounded border-neutral-300" />
                Signed-in viewers
              </label>
              <label className="flex items-center gap-2 text-sm text-neutral-700">
                <input type="checkbox" checked={includeAnonymous} onChange={(e) => setIncludeAnonymous(e.target.checked)} className="h-4 w-4 rounded border-neutral-300" />
                Anonymous viewers
              </label>
            </div>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="max-w-xl space-y-5">
          <h2 className="text-lg font-semibold text-neutral-900">Schedule</h2>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Start date">
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
            </FormField>
            <FormField label="End date">
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
            </FormField>
          </div>
        </div>
      )}

      {step === 5 && (
        <div className="flex gap-6">
          <div className="max-w-xl flex-1 space-y-5">
            <h2 className="text-lg font-semibold text-neutral-900">Budget Controls</h2>
            <p className="text-sm text-neutral-500">
              Set the most this campaign may spend. Delivery stops the moment a cap is reached; caps are hard stops,
              checked before every impression.
            </p>
            <FormField label="Daily maximum (USD)" description="Blank or 0 = no daily cap.">
              <input type="number" min="0" value={dailyBudget} onChange={(e) => setDailyBudget(e.target.value)} placeholder="0.00" className={inputCls} />
            </FormField>
            <FormField label="Lifetime maximum (USD)" description="Blank or 0 = no lifetime cap.">
              <input type="number" min="0" value={lifetimeBudget} onChange={(e) => setLifetimeBudget(e.target.value)} placeholder="0.00" className={inputCls} />
            </FormField>
          </div>
          <div className="w-72 shrink-0 rounded-xl border border-neutral-100 bg-white p-5">
            <h3 className="text-sm font-semibold text-neutral-900">Estimate</h3>
            <p className="mt-2 text-sm text-neutral-700">
              {estImpressions > 0
                ? `~${estImpressions.toLocaleString("en-US")} impressions per day at the rate card`
                : "Pick placements and a daily maximum to see the rate-card estimate."}
            </p>
            <p className="mt-2 text-xs text-neutral-400">
              An estimate from the published rate card, not a delivery promise. Eligibility never guarantees an
              advertiser impressions; it guarantees every page has something to render.
            </p>
          </div>
        </div>
      )}

      {step === 6 && (
        <div className="max-w-xl space-y-4">
          <h2 className="text-lg font-semibold text-neutral-900">Frequency</h2>
          <div className="rounded-xl border border-neutral-100 bg-white p-5 space-y-2 text-sm text-neutral-700">
            <p>
              Frequency comes with your tier and is the same for every {tier?.name ?? ""} campaign:
            </p>
            <p>
              <span className="font-medium text-neutral-900">{tier?.frequency_cap_daily ?? "—"}</span> impressions per
              viewer per day, at most <span className="font-medium text-neutral-900">{tier?.max_ads_per_page ?? "—"}</span>{" "}
              ad{tier?.max_ads_per_page === 1 ? "" : "s"} from this tier on one page.
            </p>
            <p className="text-xs text-neutral-400">Frequency protects viewers from seeing the same campaign too often; it is not set per campaign.</p>
          </div>
        </div>
      )}

      {step === 7 && (
        <div className="flex gap-6">
          <div className="flex-1 space-y-5">
            <FormField label="Creative name">
              <input type="text" value={creativeName} onChange={(e) => setCreativeName(e.target.value)} placeholder="e.g. Autumn hero image" className={inputCls} />
            </FormField>
            <FormField label="Image URL" description="Creatives are stored by URL; upload to your media library and paste the link.">
              <input type="url" value={assetUrl} onChange={(e) => setAssetUrl(e.target.value)} placeholder="https://…" className={inputCls} />
            </FormField>
            <FormField label="Destination URL">
              <input type="url" value={clickUrl} onChange={(e) => setClickUrl(e.target.value)} placeholder="https://…" className={inputCls} />
            </FormField>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Headline">
                <input type="text" value={headline} onChange={(e) => setHeadline(e.target.value)} className={inputCls} />
              </FormField>
              <FormField label="CTA">
                <select value={cta} onChange={(e) => setCta(e.target.value)} className={inputCls}>
                  <option>Shop Now</option>
                  <option>Learn More</option>
                  <option>Sign Up</option>
                  <option>Book Now</option>
                  <option>Download</option>
                </select>
              </FormField>
            </div>
            <FormField label="Body">
              <input type="text" value={bodyText} onChange={(e) => setBodyText(e.target.value)} className={inputCls} />
            </FormField>
            <FormField label="Size">
              <select value={sizeIdx} onChange={(e) => setSizeIdx(Number(e.target.value))} className={inputCls}>
                {SIZE_PRESETS.map((s, i) => (
                  <option key={s.label} value={i}>{s.label}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Companion image URL (optional)" description="Shown alongside audio creatives.">
              <input type="url" value={companionUrl} onChange={(e) => setCompanionUrl(e.target.value)} placeholder="https://…" className={inputCls} />
            </FormField>
            <FormField label="Audio URL (optional)">
              <input type="url" value={audioUrl} onChange={(e) => setAudioUrl(e.target.value)} placeholder="https://…" className={inputCls} />
            </FormField>
          </div>
          <div className="w-72 shrink-0 rounded-xl border border-neutral-100 bg-white p-4">
            <h3 className="mb-3 text-sm font-semibold text-neutral-900">Preview</h3>
            <div className="rounded-lg border border-neutral-200 bg-white p-3">
              {assetUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={assetUrl} alt="" className="h-32 w-full rounded object-cover" />
              ) : (
                <div className="flex h-32 items-center justify-center rounded bg-neutral-50 text-xs text-neutral-400">No image set</div>
              )}
              <p className="mt-2 text-sm font-medium text-neutral-900">{headline || creativeName || name || "Your ad"}</p>
              {bodyText && <p className="text-xs text-neutral-500">{bodyText}</p>}
              <span className="mt-2 inline-block rounded-full bg-neutral-900 px-3 py-1 text-xs font-medium text-white">{cta}</span>
            </div>
          </div>
        </div>
      )}

      {step === 8 && (
        <div className="max-w-2xl space-y-4">
          <h2 className="text-lg font-semibold text-neutral-900">Review &amp; launch</h2>
          <div className="space-y-3 rounded-xl border border-neutral-100 bg-white p-5 text-sm">
            <div className="flex justify-between"><span className="text-neutral-500">Campaign</span><span className="font-medium text-neutral-900">{name || "—"}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Tier</span><span className="font-medium text-neutral-900">{tier?.name ?? tierCode}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Placements</span><span className="font-medium text-neutral-900">{selectedPlacements.size ? [...selectedPlacements].join(", ") : "None"}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Categories</span><span className="font-medium text-neutral-900">{categoryIds.size ? `${categoryIds.size} selected (${matchMode})` : "All categories"}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Schedule</span><span className="font-medium text-neutral-900">{startDate} → {endDate}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Daily maximum</span><span className="font-medium text-neutral-900">{dailyBudget ? `$${dailyBudget}` : "No cap"}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Lifetime maximum</span><span className="font-medium text-neutral-900">{lifetimeBudget ? `$${lifetimeBudget}` : "No cap"}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Frequency</span><span className="font-medium text-neutral-900">{tier ? `${tier.frequency_cap_daily}/viewer/day (${tier.name})` : "—"}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Creative</span><span className="font-medium text-neutral-900">{assetUrl ? creativeName || name : "None yet"}</span></div>
          </div>
          <div className="rounded-xl border border-neutral-100 bg-neutral-50 p-5 text-sm text-neutral-600">
            Submitting sends the campaign to preflight review. It goes live when approved, at the rate-card prices
            shown for your tier and placements. Eligibility never guarantees an advertiser impressions; it guarantees
            every page has something to render.
          </div>
          {reviewNote && <p className="text-sm text-neutral-700">{reviewNote}</p>}
        </div>
      )}

      <div className="mt-8 flex items-center justify-between border-t border-neutral-200 pt-4">
        <button onClick={() => step > 0 && setStep(step - 1)} disabled={step === 0} className="text-sm font-medium text-neutral-500 disabled:opacity-30">
          Back
        </button>
        <div className="flex items-center gap-3">
          {saveError && <span className="text-sm text-red-600">{saveError}</span>}
          <Button variant="secondary" onClick={() => submit(false)} disabled={saving}>Save Draft</Button>
          {step < STEPS.length - 1 ? (
            <Button onClick={() => setStep(step + 1)}>Continue</Button>
          ) : (
            <Button onClick={() => submit(true)} disabled={saving}>{saving ? "Submitting…" : "Submit for Review"}</Button>
          )}
        </div>
      </div>
    </div>
  );
}
