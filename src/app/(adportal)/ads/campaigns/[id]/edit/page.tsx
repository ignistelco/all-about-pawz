"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader, FormField, Button } from "@/components/ads/ui";
import { fetchCampaignDetail, patchCampaign } from "@/components/ads/ads-data";

// Edit Campaign (Y2) — the form loads the real campaign via
// GET /api/ads/campaigns/[id] and saves through PATCH: campaign fields,
// the primary group's placements + TARGETING, and the frequency cap.
// Before BL-5 this page was a static form pre-filled with an invented
// campaign and a Save button wired to nothing.

interface Placement {
  key: string; name: string; cpm_cents: number | null;
}

const inputCls = "w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";
const DEVICES = ["mobile", "tablet", "desktop"] as const;

export default function EditCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);

  const [name, setName] = useState("");
  const [objective, setObjective] = useState("traffic");
  const [status, setStatus] = useState("draft");
  const [dailyBudget, setDailyBudget] = useState("");
  const [lifetimeBudget, setLifetimeBudget] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [deliveryType, setDeliveryType] = useState("standard");
  const [specialCategory, setSpecialCategory] = useState("None");
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [selectedPlacements, setSelectedPlacements] = useState<Set<string>>(new Set());
  const [locations, setLocations] = useState("");
  const [languages, setLanguages] = useState("");
  const [devices, setDevices] = useState<Set<string>>(new Set());
  const [ageRange, setAgeRange] = useState("");
  const [gender, setGender] = useState("All");
  const [capMax, setCapMax] = useState("");
  const [capWindow, setCapWindow] = useState("24");

  const load = useCallback(async () => {
    try {
      const [detail, pl] = await Promise.all([
        fetchCampaignDetail(id),
        fetch("/api/ads/placements").then((r) => (r.ok ? r.json() : { placements: [] })),
      ]);
      const c = detail.campaign;
      setName(c.name ?? "");
      setObjective(c.objective ?? "traffic");
      setStatus(c.status ?? "draft");
      setDailyBudget(c.daily_budget != null ? String(c.daily_budget) : "");
      setLifetimeBudget(c.lifetime_budget != null ? String(c.lifetime_budget) : "");
      setStartDate(c.start_date ? String(c.start_date).slice(0, 10) : "");
      setEndDate(c.end_date ? String(c.end_date).slice(0, 10) : "");
      setDeliveryType(c.delivery_type ?? "standard");
      setSpecialCategory(c.special_category ?? "None");
      setPlacements(pl.placements ?? []);
      const group = (detail.groups ?? [])[0];
      if (group) {
        setSelectedPlacements(new Set(group.placements ?? []));
        const t = group.targeting ?? {};
        setLocations(Array.isArray(t.locations) ? t.locations.join(", ") : "");
        setLanguages(Array.isArray(t.languages) ? t.languages.join(", ") : "");
        setDevices(new Set(Array.isArray(t.devices) ? t.devices : []));
        setAgeRange(t.age_range ?? "");
        setGender(t.gender ?? "All");
      }
      const cap = (detail.frequency_caps ?? [])[0];
      if (cap) {
        setCapMax(String(cap.max_impressions));
        setCapWindow(String(cap.window_hours));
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
    next.has(key) ? next.delete(key) : next.add(key);
    setSelectedPlacements(next);
  };
  const toggleDevice = (d: string) => {
    const next = new Set(devices);
    next.has(d) ? next.delete(d) : next.add(d);
    setDevices(next);
  };

  const save = async () => {
    setSaving(true);
    setSaveError("");
    setSaved(false);
    try {
      await patchCampaign(id, {
        name: name.trim(),
        objective,
        status,
        daily_budget: dailyBudget ? Number(dailyBudget) : null,
        lifetime_budget: lifetimeBudget ? Number(lifetimeBudget) : null,
        start_date: startDate || null,
        end_date: endDate || null,
        delivery_type: deliveryType,
        special_category: specialCategory,
        placements: selectedPlacements.size ? [...selectedPlacements] : null,
        targeting: {
          locations: locations.split(",").map((s) => s.trim()).filter(Boolean),
          languages: languages.split(",").map((s) => s.trim()).filter(Boolean),
          devices: [...devices],
          age_range: ageRange || undefined,
          gender: gender !== "All" ? gender : undefined,
        },
        frequency_cap: capMax
          ? { max_impressions: Number(capMax), window_hours: Number(capWindow) || 24 }
          : null,
      });
      setSaved(true);
      router.refresh();
    } catch {
      setSaveError("The changes couldn't be saved — try again.");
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
      <PageHeader title="Edit Campaign" description="Modify campaign settings, budget, placements, and targeting." />
      <div className="rounded-xl border border-neutral-100 bg-white p-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <FormField label="Campaign name">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          </FormField>
          <FormField label="Objective">
            <select value={objective} onChange={(e) => setObjective(e.target.value)} className={inputCls}>
              <option value="brand_awareness">Brand Awareness</option>
              <option value="traffic">Traffic</option>
              <option value="engagement">Engagement</option>
              <option value="lead_generation">Lead Generation</option>
              <option value="app_installs">App Promotion</option>
              <option value="sales">Sales</option>
            </select>
          </FormField>
          <FormField label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls}>
              <option value="draft">Draft</option>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="completed">Completed</option>
            </select>
          </FormField>
          <FormField label="Delivery type">
            <select value={deliveryType} onChange={(e) => setDeliveryType(e.target.value)} className={inputCls}>
              <option value="standard">Standard</option>
              <option value="accelerated">Accelerated</option>
              <option value="scheduled">Scheduled</option>
            </select>
          </FormField>
          <FormField label="Daily budget (USD)" description="Enforced by serve against today's accrued spend.">
            <input value={dailyBudget} onChange={(e) => setDailyBudget(e.target.value)} type="number" min="0" step="0.01" placeholder="No daily cap" className={inputCls} />
          </FormField>
          <FormField label="Lifetime budget (USD)">
            <input value={lifetimeBudget} onChange={(e) => setLifetimeBudget(e.target.value)} type="number" min="0" step="0.01" placeholder="No lifetime cap" className={inputCls} />
          </FormField>
          <FormField label="Start date">
            <input value={startDate} onChange={(e) => setStartDate(e.target.value)} type="date" className={inputCls} />
          </FormField>
          <FormField label="End date">
            <input value={endDate} onChange={(e) => setEndDate(e.target.value)} type="date" className={inputCls} />
          </FormField>
          <FormField label="Special ad category">
            <select value={specialCategory} onChange={(e) => setSpecialCategory(e.target.value)} className={inputCls}>
              <option>None</option><option>Credit</option><option>Employment</option><option>Housing</option><option>Social Issues</option>
            </select>
          </FormField>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-neutral-100 p-5">
            <h3 className="mb-3 text-sm font-semibold text-neutral-900">Placements</h3>
            <div className="space-y-2">
              {placements.map((p) => (
                <label key={p.key} className="flex items-center justify-between gap-2 text-sm text-neutral-700">
                  <span className="flex items-center gap-2">
                    <input type="checkbox" checked={selectedPlacements.has(p.key)} onChange={() => togglePlacement(p.key)} className="h-4 w-4 rounded border-neutral-300" />
                    {p.name}
                  </span>
                  {p.cpm_cents != null && <span className="text-xs text-neutral-400">${(p.cpm_cents / 100).toFixed(2)} CPM</span>}
                </label>
              ))}
              {placements.length === 0 && <p className="text-sm text-neutral-400">Placement inventory unavailable right now.</p>}
            </div>
            <p className="mt-3 text-xs text-neutral-400">No placements selected = the campaign can serve anywhere.</p>
          </div>

          <div className="rounded-xl border border-neutral-100 p-5 space-y-4">
            <h3 className="text-sm font-semibold text-neutral-900">Targeting</h3>
            <FormField label="Locations (US states, comma-separated)" description="Serve matches the viewer's state; leave empty for everywhere.">
              <input value={locations} onChange={(e) => setLocations(e.target.value)} placeholder="e.g. TN, MS, AR" className={inputCls} />
            </FormField>
            <FormField label="Languages (comma-separated)">
              <input value={languages} onChange={(e) => setLanguages(e.target.value)} placeholder="e.g. English, Spanish" className={inputCls} />
            </FormField>
            <FormField label="Devices">
              <div className="flex gap-4">
                {DEVICES.map((d) => (
                  <label key={d} className="flex items-center gap-2 text-sm capitalize text-neutral-700">
                    <input type="checkbox" checked={devices.has(d)} onChange={() => toggleDevice(d)} className="h-4 w-4 rounded border-neutral-300" />
                    {d}
                  </label>
                ))}
              </div>
            </FormField>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Age range">
                <select value={ageRange} onChange={(e) => setAgeRange(e.target.value)} className={inputCls}>
                  <option value="">All ages</option><option>18–24</option><option>25–34</option><option>35–44</option><option>45–55</option><option>55+</option>
                </select>
              </FormField>
              <FormField label="Gender">
                <select value={gender} onChange={(e) => setGender(e.target.value)} className={inputCls}>
                  <option>All</option><option>Male</option><option>Female</option><option>Non-binary</option>
                </select>
              </FormField>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Frequency cap — max impressions per viewer">
                <input value={capMax} onChange={(e) => setCapMax(e.target.value)} type="number" min="1" placeholder="No cap" className={inputCls} />
              </FormField>
              <FormField label="Cap window (hours)">
                <input value={capWindow} onChange={(e) => setCapWindow(e.target.value)} type="number" min="1" className={inputCls} />
              </FormField>
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          {saveError && <span className="text-sm text-red-600">{saveError}</span>}
          {saved && <span className="text-sm text-emerald-600">Saved.</span>}
          <Link href={`/ads/campaigns/${id}`}><Button variant="secondary">Cancel</Button></Link>
          <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save changes"}</Button>
        </div>
      </div>
    </div>
  );
}
