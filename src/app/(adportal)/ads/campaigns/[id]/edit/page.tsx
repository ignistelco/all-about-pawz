"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader, FormField, Button } from "@/components/ads/ui";
import { fetchCampaignDetail, patchCampaign } from "@/components/ads/ads-data";

// Edit Campaign (Y2) on the Ads v2 contract — the form loads the
// real campaign via GET /api/ads/campaigns/[id] and saves through
// its PATCH: name, delivery tier, daily/lifetime budget maximums
// (cents), flight dates, special-category declaration, placements
// (v2 codes), category targeting (taxonomy nodes + match mode),
// and the compact targeting row (device mask, states, languages,
// audience flags). Structural edits (placements / categories /
// targeting) are locked once a campaign leaves draft, scheduled,
// or preflight — the API answers 409 campaign_locked and the form
// says so. Frequency is set by the tier; there is no per-campaign
// cap field because serve would never read one.

interface Placement {
  key: string; name: string; cpm_cents: number | null; active: boolean;
}
interface CategoryNode { id: string; name: string; children?: CategoryNode[] }

const inputCls = "w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";
const DEVICES = [
  { bit: 1, label: "Desktop" },
  { bit: 2, label: "Tablet" },
  { bit: 4, label: "Mobile" },
] as const;
const TIERS = [
  { code: "platinum", label: "Platinum" },
  { code: "gold", label: "Gold" },
  { code: "silver", label: "Silver" },
] as const;
const SPECIAL = ["None", "Credit", "Employment", "Housing", "Social issues"] as const;

function flatten(nodes: CategoryNode[], out: Array<{ id: string; name: string }> = []) {
  for (const n of nodes) {
    out.push({ id: n.id, name: n.name });
    if (n.children) flatten(n.children, out);
  }
  return out;
}

export default function EditCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);

  const [status, setStatus] = useState("");
  const [name, setName] = useState("");
  const [tierCode, setTierCode] = useState("silver");
  const [dailyBudget, setDailyBudget] = useState("");
  const [lifetimeBudget, setLifetimeBudget] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [specialCategory, setSpecialCategory] = useState("None");
  const [matchMode, setMatchMode] = useState("descendants");
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [selectedPlacements, setSelectedPlacements] = useState<Set<string>>(new Set());
  const [allCategories, setAllCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [categoryIds, setCategoryIds] = useState<Array<{ id: string; name: string }>>([]);
  const [deviceMask, setDeviceMask] = useState(7);
  const [states, setStates] = useState("");
  const [languages, setLanguages] = useState("");
  const [includeLoggedIn, setIncludeLoggedIn] = useState(true);
  const [includeAnonymous, setIncludeAnonymous] = useState(true);

  const structuralLocked = !["draft", "scheduled", "preflight"].includes(status);

  const load = useCallback(async () => {
    try {
      const [detail, pl, cats] = await Promise.all([
        fetchCampaignDetail(id),
        fetch("/api/ads/placements").then((r) => (r.ok ? r.json() : { placements: [] })),
        fetch("/api/shop/categories").then((r) => (r.ok ? r.json() : {})).catch(() => ({})) as Promise<any>,
      ]);
      const c = detail.campaign;
      setStatus(c.status ?? "draft");
      setName(c.name ?? "");
      setTierCode(c.tier_code ?? "silver");
      setDailyBudget(c.daily_budget_cents ? String(Number(c.daily_budget_cents) / 100) : "");
      setLifetimeBudget(c.lifetime_budget_cents ? String(Number(c.lifetime_budget_cents) / 100) : "");
      setStartDate(c.starts_at ? String(c.starts_at).slice(0, 10) : "");
      setEndDate(c.ends_at ? String(c.ends_at).slice(0, 10) : "");
      setSpecialCategory(c.special_category ?? "None");
      setMatchMode(c.category_match_mode ?? "descendants");
      setPlacements(pl.placements ?? []);
      setSelectedPlacements(new Set((detail.placements ?? []).map((p: { code: string }) => p.code)));
      setAllCategories(flatten(cats.tree ?? cats.categories ?? []));
      setCategoryIds((detail.categories ?? []).map((cat: { category_id: string; name: string }) => ({ id: cat.category_id, name: cat.name })));
      const t = detail.targeting;
      if (t) {
        setDeviceMask(Number(t.device_mask ?? 7));
        setStates((t.state_codes ?? []).join(", "));
        setLanguages((t.language_codes ?? []).join(", "));
        setIncludeLoggedIn(t.include_logged_in !== false);
        setIncludeAnonymous(t.include_anonymous !== false);
      }
      setLoadError("");
    } catch {
      setLoadError("This campaign couldn't be loaded — it may have been deleted, or it belongs to another account.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const togglePlacement = (key: string) => {
    const next = new Set(selectedPlacements);
    if (next.has(key)) next.delete(key); else next.add(key);
    setSelectedPlacements(next);
  };
  const toggleDevice = (bit: number) => setDeviceMask((m) => (m & bit ? m & ~bit : m | bit));

  const save = async () => {
    setSaving(true);
    setSaveError("");
    setSaved(false);
    try {
      const body: Record<string, unknown> = {
        name: name.trim(),
        tier_code: tierCode,
        daily_budget_cents: dailyBudget ? Math.round(Number(dailyBudget) * 100) : 0,
        lifetime_budget_cents: lifetimeBudget ? Math.round(Number(lifetimeBudget) * 100) : 0,
        special_category: specialCategory === "None" ? null : specialCategory,
        category_match_mode: matchMode,
      };
      if (startDate) body.starts_at = startDate;
      if (endDate) body.ends_at = endDate;
      if (!structuralLocked) {
        body.placements = [...selectedPlacements];
        body.category_ids = categoryIds.map((c) => c.id);
        body.targeting = {
          device_mask: deviceMask,
          state_codes: states.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean),
          language_codes: languages.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
          include_logged_in: includeLoggedIn,
          include_anonymous: includeAnonymous,
        };
      }
      await patchCampaign(id, body);
      setSaved(true);
      router.refresh();
    } catch (e) {
      setSaveError(
        e instanceof Error && e.message === "campaign_locked"
          ? "This campaign is live — placements, categories, and targeting are locked. Pause or end it to make structural changes."
          : "The changes couldn't be saved — try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageHeader title="Edit Campaign" description="Loading…" />;
  if (loadError) {
    return (
      <div>
        <PageHeader title="Edit Campaign" description="" />
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{loadError}</div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Edit Campaign"
        description="Campaign settings, budget maximums, placements, categories, and targeting."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: name || "Campaign", href: `/ads/campaigns/${id}` },
          { label: "Edit" },
        ]}
      />
      {saveError && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{saveError}</p>}
      {saved && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">Campaign saved.</p>}
      <div className="rounded-xl border border-neutral-100 bg-white p-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <FormField label="Campaign name">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          </FormField>
          <FormField label="Delivery tier" description="Determines fill order and the frequency cap. Rate differences apply at the next launch — a live campaign keeps its launch rate snapshots.">
            <select value={tierCode} onChange={(e) => setTierCode(e.target.value)} className={inputCls}>
              {TIERS.map((t) => (
                <option key={t.code} value={t.code}>{t.label}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Daily budget maximum ($)" description="Delivery stops when the day's spend reaches this. Blank = no daily cap.">
            <input type="number" min={0} step="0.01" value={dailyBudget} onChange={(e) => setDailyBudget(e.target.value)} className={inputCls} placeholder="No cap" />
          </FormField>
          <FormField label="Lifetime budget maximum ($)" description="Delivery stops when total spend reaches this. Blank = no lifetime cap.">
            <input type="number" min={0} step="0.01" value={lifetimeBudget} onChange={(e) => setLifetimeBudget(e.target.value)} className={inputCls} placeholder="No cap" />
          </FormField>
          <FormField label="Start date">
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
          </FormField>
          <FormField label="End date">
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
          </FormField>
          <FormField label="Special ad category" description="Declare it if the campaign is about credit, employment, housing, or social issues. Declared campaigns get a compliance review before they can go live.">
            <select value={specialCategory} onChange={(e) => setSpecialCategory(e.target.value)} className={inputCls}>
              {SPECIAL.map((s) => (
                <option key={s} value={s}>{s === "None" ? "None — not a special category" : s}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Category match" description="Exact: only the picked categories. Include descendants: the picked categories and everything under them in the tree.">
            <select value={matchMode} onChange={(e) => setMatchMode(e.target.value)} className={inputCls} disabled={structuralLocked}>
              <option value="descendants">Include descendants</option>
              <option value="exact">Exact categories only</option>
            </select>
          </FormField>
        </div>

        <fieldset disabled={structuralLocked} className="mt-8">
          <legend className="text-sm font-semibold text-neutral-900">Placements</legend>
          {structuralLocked && (
            <p className="mt-1 text-xs text-neutral-500">Locked while the campaign is {status} — pause or end it to change placements, categories, or targeting.</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {placements.filter((p) => p.active).map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => togglePlacement(p.key)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium ${selectedPlacements.has(p.key) ? "bg-brand-teal/10 text-brand-teal" : "bg-neutral-100 text-neutral-500"}`}
              >
                {p.name} ({p.key}){p.cpm_cents != null ? ` · $${(p.cpm_cents / 100).toFixed(2)} CPM` : ""}
              </button>
            ))}
          </div>

          <legend className="mt-8 text-sm font-semibold text-neutral-900">Categories</legend>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {categoryIds.map((c) => (
              <span key={c.id} className="inline-flex items-center gap-2 rounded-full bg-brand-teal/10 px-3 py-1.5 text-xs font-medium text-brand-teal">
                {c.name}
                <button type="button" onClick={() => setCategoryIds(categoryIds.filter((x) => x.id !== c.id))} aria-label={`Remove ${c.name}`}>×</button>
              </span>
            ))}
            <select
              className="rounded-lg border border-neutral-200 px-2 py-1.5 text-sm text-neutral-900"
              value=""
              onChange={(e) => {
                const found = allCategories.find((c) => c.id === e.target.value);
                if (found && !categoryIds.some((c) => c.id === found.id)) setCategoryIds([...categoryIds, found]);
              }}
            >
              <option value="">Add a category…</option>
              {allCategories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            {categoryIds.length === 0 && <span className="text-xs text-neutral-400">No categories — the campaign runs sitewide.</span>}
          </div>

          <legend className="mt-8 text-sm font-semibold text-neutral-900">Targeting</legend>
          <div className="mt-3 grid gap-6 lg:grid-cols-2">
            <FormField label="Devices">
              <div className="flex flex-wrap gap-2">
                {DEVICES.map((d) => (
                  <button
                    key={d.bit}
                    type="button"
                    onClick={() => toggleDevice(d.bit)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium ${deviceMask & d.bit ? "bg-brand-teal/10 text-brand-teal" : "bg-neutral-100 text-neutral-500"}`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </FormField>
            <FormField label="States (comma separated, e.g. TN, MS, AR)" description="Blank = all states. Only what the page view proves is matched.">
              <input value={states} onChange={(e) => setStates(e.target.value)} className={inputCls} placeholder="All states" />
            </FormField>
            <FormField label="Languages (comma separated, e.g. en, es)" description="Blank = all languages.">
              <input value={languages} onChange={(e) => setLanguages(e.target.value)} className={inputCls} placeholder="All languages" />
            </FormField>
            <FormField label="Audience">
              <div className="flex gap-4 pt-2 text-sm text-neutral-700">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={includeLoggedIn} onChange={(e) => setIncludeLoggedIn(e.target.checked)} /> Signed-in viewers
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={includeAnonymous} onChange={(e) => setIncludeAnonymous(e.target.checked)} /> Anonymous viewers
                </label>
              </div>
            </FormField>
          </div>
        </fieldset>

        <div className="mt-8 flex items-center gap-3">
          <Button onClick={save} disabled={saving || !name.trim()}>
            {saving ? "Saving…" : "Save campaign"}
          </Button>
          <Link href={`/ads/campaigns/${id}`} className="text-sm font-medium text-neutral-500 hover:underline">
            Back to campaign
          </Link>
          <span className="text-xs text-neutral-400">Status: {status}. Frequency cap is set by the delivery tier.</span>
        </div>
      </div>
    </div>
  );
}
