"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PageHeader, Button, FormField, EstimatePanel, PolicyPanel, StatusToggle } from "@/components/ads/ui";

// Wizard wired to POST /api/ads/campaigns (public.ad_campaigns). Every
// bound field below lands in the database; Publish creates the campaign
// ACTIVE so it can serve immediately, Save Draft creates it as a draft.

const OBJECTIVE_MAP: Record<string, string> = {
  "Reach": "brand_awareness",
  "Traffic": "traffic",
  "Video Views": "engagement",
  "Community Interaction": "engagement",
  "Brand Consideration": "engagement",
  "Music Streams": "engagement",
  "App Promotion": "app_installs",
  "Lead Generation": "lead_generation",
  "Sales": "sales",
};

const steps = ["Creation Method", "Objective", "Campaign Setup", "Plan & Commitment", "Ad Group Setup", "Ad Creation", "Review & Launch"];

const objectives = [
  { category: "Awareness", items: ["Reach"] },
  { category: "Consideration", items: ["Traffic", "Video Views", "Community Interaction", "Brand Consideration", "Music Streams"] },
  { category: "Conversion", items: ["App Promotion", "Lead Generation", "Sales"] },
];

const methods = [
  { id: "blank", label: "Blank build", desc: "Start from scratch with full control over every setting." },
  { id: "plan", label: "Plan-led build", desc: "Choose a plan first; recommended settings are pre-filled." },
  { id: "duplicate", label: "Duplicate existing campaign", desc: "Copy an existing campaign and modify as needed." },
  { id: "template", label: "Use template", desc: "Start with a proven template for your objective." },
];

export default function CreateCampaignPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [method, setMethod] = useState("");
  const [objective, setObjective] = useState("");
  const [subObjective, setSubObjective] = useState("");
  const [campaignName, setCampaignName] = useState("");
  const [specialCategory, setSpecialCategory] = useState("None");
  const [commitment, setCommitment] = useState("Daily");
  const [budgetAmount, setBudgetAmount] = useState("");
  const [groupName, setGroupName] = useState("");
  const [adName, setAdName] = useState("");
  const [cta, setCta] = useState("Learn More");
  const [destUrl, setDestUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  // BL-5 (B11.4): every control below is bound to state and submitted.
  // Before this, the audience inputs, placement checkboxes, frequency
  // cap, CBO, delivery type, and the media "uploads" were uncontrolled
  // decoration, and POST hardcoded the group's targeting to '{}'.
  const [locationsText, setLocationsText] = useState("");
  const [languagesText, setLanguagesText] = useState("");
  const [ageRange, setAgeRange] = useState("18–55");
  const [gender, setGender] = useState("All");
  const [savedAudienceId, setSavedAudienceId] = useState("");
  const [savedAudiences, setSavedAudiences] = useState<Array<{ id: string; name: string }>>([]);
  const [placementInventory, setPlacementInventory] = useState<Array<{ key: string; name: string; cpm_cents: number | null }>>([]);
  const [selectedPlacements, setSelectedPlacements] = useState<Set<string>>(new Set());
  const [freqMax, setFreqMax] = useState("");
  const [freqWindow, setFreqWindow] = useState("24");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [deliveryType, setDeliveryType] = useState("standard");
  const [cbo, setCbo] = useState(true);
  // Budget strategy + tier (Y6/Y10) — written to the campaign row by
  // POST /api/ads/campaigns (budget_strategy / budget_tier_id).
  const [budgetStrategy, setBudgetStrategy] = useState("lowest_cost");
  const [budgetTierId, setBudgetTierId] = useState("");
  const [budgetTiers, setBudgetTiers] = useState<Array<{ id: string; name: string }>>([]);
  // Device targeting (U15) — the wizard previously hardcoded
  // devices: [] in the targeting it sent; serve evaluates devices.
  const [devices, setDevices] = useState<Set<string>>(new Set());
  const [brandSuitability, setBrandSuitability] = useState("Standard");
  const [splitTest, setSplitTest] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [companionUrl, setCompanionUrl] = useState("");
  const [audioUrl, setAudioUrl] = useState("");

  useEffect(() => {
    fetch("/api/ads/placements")
      .then((r) => (r.ok ? r.json() : { placements: [] }))
      .then((d) => setPlacementInventory(d.placements ?? []))
      .catch(() => setPlacementInventory([]));
    fetch("/api/ads/audiences")
      .then((r) => (r.ok ? r.json() : { audiences: [] }))
      .then((d) => setSavedAudiences((d.audiences ?? []).map((a: any) => ({ id: a.id, name: a.name }))))
      .catch(() => setSavedAudiences([]));
    fetch("/api/ads/budget-tiers")
      .then((r) => (r.ok ? r.json() : { tiers: [] }))
      .then((d) => setBudgetTiers((d.tiers ?? []).map((t: any) => ({ id: t.id, name: t.name }))))
      .catch(() => setBudgetTiers([]));
  }, []);

  const togglePlacement = (key: string) => {
    const next = new Set(selectedPlacements);
    next.has(key) ? next.delete(key) : next.add(key);
    setSelectedPlacements(next);
  };

  // Delivery estimate from the real rate card (ad_rate_card via
  // /api/ads/placements): impressions the entered budget buys at the
  // selected placements' CPM. Replaces the fabricated "~45K / ~560 /
  // $8.20 / 78%" panel that used to sit here.
  const budgetNum = budgetAmount ? Number(budgetAmount) : 0;
  const budgetTotal = commitment === "Daily" ? budgetNum * 30 : budgetNum;
  const selectedCpms = placementInventory
    .filter((p) => selectedPlacements.has(p.key))
    .map((p) => p.cpm_cents ?? 1000);
  const rateCpmCents = selectedCpms.length
    ? Math.round(selectedCpms.reduce((a, b) => a + b, 0) / selectedCpms.length)
    : 1000;
  const estImpressions = rateCpmCents > 0 ? Math.round((budgetTotal * 100000) / rateCpmCents) : 0;
  const estimateRows = [
    { label: budgetTotal ? "Est. impressions (rate card)" : "Est. impressions", value: budgetTotal ? `~${estImpressions.toLocaleString("en-US")}` : "Enter a budget" },
    { label: "Rate card CPM", value: `$${(rateCpmCents / 100).toFixed(2)}` },
    { label: "Placements", value: selectedPlacements.size ? String(selectedPlacements.size) : "All" },
  ];

  const submit = async (publish: boolean) => {
    setSaveError("");
    if (!campaignName.trim()) {
      setSaveError("Give the campaign a name (step 3) before saving.");
      return;
    }
    setSaving(true);
    try {
      const budget = budgetAmount ? Number(budgetAmount) : null;
      const res = await fetch("/api/ads/campaigns", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: campaignName.trim(),
          objective: OBJECTIVE_MAP[subObjective] ?? "traffic",
          status: publish ? "active" : "draft",
          special_category: specialCategory,
          daily_budget: commitment === "Daily" ? budget : null,
          lifetime_budget: commitment === "Daily" ? null : budget,
          group_name: groupName.trim() || null,
          placements: selectedPlacements.size ? [...selectedPlacements] : null,
          targeting: {
            locations: locationsText.split(",").map((s) => s.trim()).filter(Boolean),
            languages: languagesText.split(",").map((s) => s.trim()).filter(Boolean),
            devices: [...devices],
            age_range: ageRange,
            gender: gender !== "All" ? gender : undefined,
          },
          budget_strategy: budgetStrategy,
          budget_tier_id: budgetTierId || null,
          audience_id: savedAudienceId || undefined,
          frequency_cap: freqMax
            ? { max_impressions: Number(freqMax), window_hours: Number(freqWindow) || 24 }
            : undefined,
          delivery_type: deliveryType,
          cbo,
          brand_suitability: brandSuitability,
          split_test: splitTest,
          start_date: startDate || null,
          end_date: endDate || null,
          creative: {
            headline: adName.trim() || campaignName.trim(),
            cta,
            link_url: destUrl.trim() || "/shop",
            image_url: imageUrl.trim() || undefined,
            companion_image: companionUrl.trim() || undefined,
            audio_url: audioUrl.trim() || undefined,
            format: audioUrl.trim() ? "audio" : "image",
          },
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setSaveError(d.error ?? "Could not save the campaign. Try again.");
        return;
      }
      router.push("/ads/campaigns");
    } catch {
      setSaveError("Could not save the campaign. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader title="Create Campaign" description={`Step ${step + 1} of 7 — ${steps[step]}`} />

      {/* Step indicator */}
      <div className="mb-8 flex items-center gap-1">
        {steps.map((s, i) => (
          <div key={s} className="flex items-center gap-1">
            <div className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold ${i < step ? "bg-neutral-900 text-white" : i === step ? "border-2 border-neutral-900 text-neutral-900" : "border border-neutral-200 text-neutral-400"}`}>
              {i < step ? "✓" : i + 1}
            </div>
            {i < steps.length - 1 && <div className={`h-px w-6 ${i < step ? "bg-neutral-900" : "bg-neutral-200"}`} />}
          </div>
        ))}
      </div>

      <div className="flex gap-6">
        <div className="flex-1">
          {/* Step 0: Creation Method */},
          {step === 0 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-neutral-900">How do you want to create your campaign?</h2>
              <div className="grid grid-cols-2 gap-4">
                {methods.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setMethod(m.id)}
                    className={`rounded-xl border p-5 text-left transition-colors ${method === m.id ? "border-neutral-900 bg-neutral-50" : "border-neutral-200 hover:border-neutral-300"}`}
                  >
                    <h3 className="text-sm font-semibold text-neutral-900">{m.label}</h3>
                    <p className="mt-1 text-xs text-neutral-500">{m.desc}</p>
                  </button>
                ))}
              </div>
            </div>
          )},

          {/* Step 1: Objective */},
          {step === 1 && (
            <div className="space-y-6">
              {objectives.map((cat) => (
                <div key={cat.category}>
                  <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-neutral-400">{cat.category}</h3>
                  <div className="grid grid-cols-3 gap-3">
                    {cat.items.map((item) => (
                      <button
                        key={item}
                        onClick={() => { setObjective(cat.category); setSubObjective(item); }}
                        className={`rounded-lg border px-4 py-3 text-sm font-medium transition-colors ${subObjective === item ? "border-neutral-900 bg-neutral-50 text-neutral-900" : "border-neutral-200 text-neutral-600 hover:border-neutral-300"}`}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )},

          {/* Step 2: Campaign Setup */},
          {step === 2 && (
            <div className="max-w-xl space-y-5">
              <FormField label="Campaign name">
                <input type="text" value={campaignName} onChange={(e) => setCampaignName(e.target.value)} placeholder="e.g. Summer Launch 2026" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
              </FormField>
              <FormField label="Special ad category" description="Required for ads about credit, employment, housing, or social issues.">
                <select value={specialCategory} onChange={(e) => setSpecialCategory(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none">
                  <option>None</option>
                  <option>Credit</option>
                  <option>Employment</option>
                  <option>Housing</option>
                  <option>Social Issues</option>
                </select>
              </FormField>
              <FormField label="Split test" description="Flag this campaign for A/B testing.">
                <StatusToggle active={splitTest} onToggle={() => setSplitTest(!splitTest)} />
              </FormField>
            </div>
          )},

          {/* Step 3: Plan & Commitment */},
          {step === 3 && (
            <div className="max-w-xl space-y-5">
              <h2 className="text-lg font-semibold text-neutral-900">Budget & schedule</h2>
              <FormField label="Budget optimization" description="Campaign Budget Optimization (CBO) distributes budget across ad groups automatically.">
                <select value={cbo ? "cbo" : "group"} onChange={(e) => setCbo(e.target.value === "cbo")} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none">
                  <option value="cbo">Campaign Budget Optimization (CBO)</option>
                  <option value="group">Ad Group Budget</option>
                </select>
              </FormField>
              <FormField label="Commitment">
                <select value={commitment} onChange={(e) => setCommitment(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none">
                  <option>Daily</option>
                  <option>Weekly</option>
                  <option>Monthly</option>
                </select>
              </FormField>
              <FormField label="Budget strategy" description="How the budget is worked toward the objective. Stored on the campaign and shown in review.">
                <select value={budgetStrategy} onChange={(e) => setBudgetStrategy(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none">
                  <option value="lowest_cost">Lowest cost</option>
                  <option value="cost_cap">Cost cap</option>
                  <option value="bid_cap">Bid cap</option>
                  <option value="max_value">Highest value</option>
                </select>
              </FormField>
              <FormField label="Budget tier" description="The published tiers (Budget Tier Recommendations) — the tier's band should contain your budget.">
                <select value={budgetTierId} onChange={(e) => setBudgetTierId(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none">
                  <option value="">Auto — by daily budget</option>
                  {budgetTiers.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Budget amount">
                <input type="number" value={budgetAmount} onChange={(e) => setBudgetAmount(e.target.value)} placeholder="0.00" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
              </FormField>
              <FormField label="Delivery type">
                <select value={deliveryType} onChange={(e) => setDeliveryType(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none">
                  <option value="standard">Standard</option>
                  <option value="accelerated">Accelerated</option>
                  <option value="scheduled">Scheduled</option>
                </select>
              </FormField>
              <div className="grid grid-cols-2 gap-4">
                <FormField label="Start date">
                  <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
                </FormField>
                <FormField label="End date">
                  <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
                </FormField>
              </div>
            </div>
          )},

          {/* Step 4: Ad Group Setup */},
          {step === 4 && (
            <div className="space-y-6">
              <FormField label="Ad group name">
                <input type="text" value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="e.g. AG — Summer Launch" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
              </FormField>
              <div className="rounded-xl border border-neutral-100 bg-white p-5 space-y-5">
                <h3 className="text-sm font-semibold text-neutral-900">Audience</h3>
                {savedAudiences.length > 0 && (
                  <FormField label="Saved audience" description="Pick one to merge its targeting into this ad group.">
                    <select value={savedAudienceId} onChange={(e) => setSavedAudienceId(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none">
                      <option value="">None — set targeting below</option>
                      {savedAudiences.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </FormField>
                )}
                <FormField label="Locations (US states, comma-separated)" description="Serve matches the viewer's state; leave empty for everywhere.">
                  <input type="text" value={locationsText} onChange={(e) => setLocationsText(e.target.value)} placeholder="e.g. TN, MS, AR" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
                </FormField>
                <FormField label="Age range">
                  <select value={ageRange} onChange={(e) => setAgeRange(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none">
                    <option>18–55</option><option>18–24</option><option>25–34</option><option>35–44</option><option>45–55</option><option>55+</option>
                  </select>
                </FormField>
                <FormField label="Gender">
                  <select value={gender} onChange={(e) => setGender(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none">
                    <option>All</option><option>Male</option><option>Female</option><option>Non-binary</option>
                  </select>
                </FormField>
                <FormField label="Languages (comma-separated)">
                  <input type="text" value={languagesText} onChange={(e) => setLanguagesText(e.target.value)} placeholder="e.g. English, Spanish" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
                </FormField>
                <FormField label="Devices" description="Serve matches the viewer's device; none selected = all devices.">
                  <div className="flex gap-4">
                    {["mobile", "tablet", "desktop"].map((d) => (
                      <label key={d} className="flex items-center gap-2 text-sm text-neutral-700">
                        <input
                          type="checkbox"
                          checked={devices.has(d)}
                          onChange={(e) => {
                            const next = new Set(devices);
                            if (e.target.checked) next.add(d);
                            else next.delete(d);
                            setDevices(next);
                          }}
                          className="h-4 w-4 rounded border-neutral-300"
                        />
                        {d}
                      </label>
                    ))}
                  </div>
                </FormField>
              </div>
              <div className="rounded-xl border border-neutral-100 bg-white p-5 space-y-5">
                <h3 className="text-sm font-semibold text-neutral-900">Placements</h3>
                <div className="grid grid-cols-2 gap-2">
                  {placementInventory.map((p) => (
                    <label key={p.key} className="flex items-center justify-between gap-2 text-sm text-neutral-700">
                      <span className="flex items-center gap-2">
                        <input type="checkbox" checked={selectedPlacements.has(p.key)} onChange={() => togglePlacement(p.key)} className="h-4 w-4 rounded border-neutral-300" />
                        {p.name}
                      </span>
                      {p.cpm_cents != null && <span className="text-xs text-neutral-400">${(p.cpm_cents / 100).toFixed(2)} CPM</span>}
                    </label>
                  ))}
                  {placementInventory.length === 0 && <p className="text-sm text-neutral-400">Placement inventory unavailable right now — the campaign will serve anywhere.</p>}
                </div>
                <p className="text-xs text-neutral-400">None selected = serve anywhere.</p>
              </div>
              <div className="rounded-xl border border-neutral-100 bg-white p-5 space-y-5">
                <h3 className="text-sm font-semibold text-neutral-900">Delivery & Safety</h3>
                <div className="grid grid-cols-2 gap-4">
                  <FormField label="Frequency cap — max impressions per viewer">
                    <input type="number" min="1" value={freqMax} onChange={(e) => setFreqMax(e.target.value)} placeholder="No cap" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
                  </FormField>
                  <FormField label="Cap window (hours)">
                    <input type="number" min="1" value={freqWindow} onChange={(e) => setFreqWindow(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
                  </FormField>
                </div>
                <FormField label="Brand suitability">
                  <select value={brandSuitability} onChange={(e) => setBrandSuitability(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none">
                    <option>Standard</option><option>Limited</option><option>Maximal</option>
                  </select>
                </FormField>
              </div>
            </div>
          )},

          {/* Step 5: Ad Creation */},
          {step === 5 && (
            <div className="flex gap-6">
              <div className="w-64 rounded-xl border border-neutral-100 bg-white p-4">
                <h3 className="text-sm font-semibold text-neutral-900 mb-3">Assets</h3>
                <p className="text-xs text-neutral-500">
                  Creatives are stored by URL — the same assets the Creative Library lists.
                </p>
                <a href="/ads/creatives/library" className="mt-3 inline-block text-xs font-medium text-neutral-900 underline">
                  Open the Creative Library
                </a>
              </div>
              <div className="flex-1 space-y-5">
                <FormField label="Ad name">
                  <input type="text" value={adName} onChange={(e) => setAdName(e.target.value)} placeholder="e.g. Summer Audio Ad 1" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
                </FormField>
                <FormField label="Image URL" description="The visual the shop ad slots render.">
                  <input type="url" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://…" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
                </FormField>
                <FormField label="Audio URL (optional)" description="Setting this makes the creative an audio ad.">
                  <input type="url" value={audioUrl} onChange={(e) => setAudioUrl(e.target.value)} placeholder="https://…" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
                </FormField>
                <FormField label="Companion image URL (optional)" description="Shown alongside audio creatives in the slot.">
                  <input type="url" value={companionUrl} onChange={(e) => setCompanionUrl(e.target.value)} placeholder="https://…" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
                </FormField>
                <FormField label="CTA">
                  <select value={cta} onChange={(e) => setCta(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none">
                    <option>Learn More</option><option>Shop Now</option><option>Sign Up</option><option>Listen Now</option><option>Download</option>
                  </select>
                </FormField>
                <FormField label="Destination URL">
                  <input type="url" value={destUrl} onChange={(e) => setDestUrl(e.target.value)} placeholder="https://" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700 focus:border-neutral-400 focus:outline-none" />
                </FormField>
              </div>
              <div className="w-72 rounded-xl border border-neutral-100 bg-white p-4">
                <h3 className="text-sm font-semibold text-neutral-900 mb-3">Live preview</h3>
                <div className="rounded-lg border border-neutral-200 bg-white p-3">
                  {(companionUrl || imageUrl) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={companionUrl || imageUrl} alt="" className="h-32 w-full rounded object-cover" />
                  ) : (
                    <div className="flex h-32 items-center justify-center rounded bg-neutral-50 text-xs text-neutral-400">No image set</div>
                  )}
                  <p className="mt-2 text-sm font-medium text-neutral-900">{adName || campaignName || "Your ad"}</p>
                  <span className="mt-2 inline-block rounded-full bg-neutral-900 px-3 py-1 text-xs font-medium text-white">{cta}</span>
                </div>
              </div>
            </div>
          )},

          {/* Step 6: Review & Launch */},
          {step === 6 && (
            <div className="flex gap-6">
              <div className="flex-1 space-y-4">
                <h2 className="text-lg font-semibold text-neutral-900">Review your campaign</h2>
                <div className="rounded-xl border border-neutral-100 bg-white p-5 space-y-3 text-sm">
                  <div className="flex justify-between"><span className="text-neutral-500">Objective</span><span className="font-medium text-neutral-900">{subObjective || "—"}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">Campaign name</span><span className="font-medium text-neutral-900">{campaignName || "—"}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">Plan</span><span className="font-medium text-neutral-900">{method || "—"}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">Budget</span><span className="font-medium text-neutral-900">{budgetAmount ? `$${budgetAmount} (${commitment.toLowerCase()})` : "—"}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">Delivery type</span><span className="font-medium capitalize text-neutral-900">{deliveryType}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">Schedule</span><span className="font-medium text-neutral-900">{startDate || endDate ? `${startDate || "…"} → ${endDate || "…"}` : "Starts on publish"}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">Placements</span><span className="font-medium text-neutral-900">{selectedPlacements.size ? [...selectedPlacements].join(", ") : "All"}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">Targeting</span><span className="font-medium text-neutral-900">{[locationsText, languagesText].filter(Boolean).join(" · ") || "Everyone"}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">Frequency cap</span><span className="font-medium text-neutral-900">{freqMax ? `${freqMax} per ${freqWindow}h` : "None"}</span></div>
                </div>
              </div>
              <div className="w-72 space-y-4">
                <EstimatePanel estimates={estimateRows} />
                <PolicyPanel issues={[]} />
              </div>
            </div>
          )}
        </div>

        {/* Context panel (steps 3+) */},
        {step >= 3 && step < 6 && (
          <div className="w-72 shrink-0 space-y-4">
            <EstimatePanel estimates={estimateRows} />
          </div>
        )}
      </div>

      {/* Footer actions */}
      <div className="mt-8 flex items-center justify-between border-t border-neutral-200 pt-4">
        <button onClick={() => step > 0 && setStep(step - 1)} disabled={step === 0} className="text-sm font-medium text-neutral-500 disabled:opacity-30">
          Back
        </button>
        <div className="flex items-center gap-3">
          {saveError && <span className="text-sm text-red-600">{saveError}</span>}
          <Button variant="secondary" onClick={() => submit(false)} disabled={saving}>Save Draft</Button>
          {step < 6 ? (
            <Button onClick={() => setStep(step + 1)}>Continue</Button>
          ) : (
            <Button onClick={() => submit(true)} disabled={saving}>{saving ? "Publishing…" : "Publish Campaign"}</Button>
          )}
        </div>
      </div>
    </div>
  );
}
