"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { PageHeader, MetricCard, StatusBadge, DataTable, Button, EmptyState } from "@/components/ads/ui";
import {
  budgetLabel, count, dateRangeLabel, fetchCampaignDetail, money, patchCampaign,
  OBJECTIVE_LABELS, type CampaignRow,
} from "@/components/ads/ads-data";

// Campaign detail (Y2 read-back) — reads GET /api/ads/campaigns/[id]:
// the campaign, its ad groups with their TARGETING, its creatives, its
// frequency caps, and its live metrics from ad_analytics. The status
// toggle runs the lifecycle PATCH (active <-> paused). Before BL-5 this
// page rendered invented groups, ads, and activity.

interface GroupRow {
  id: string; name: string; status: string;
  placements: string[] | null; targeting: Record<string, unknown> | null;
}
interface CreativeRow {
  id: string; headline: string | null; cta: string | null; status: string;
  impressions: number; clicks: number; link_url: string | null;
}
interface Detail {
  campaign: CampaignRow & { special_category?: string | null; delivery_type?: string | null };
  groups: GroupRow[];
  creatives: CreativeRow[];
  frequency_caps: Array<{ max_impressions: number; window_hours: number }>;
  metrics: { impressions: number; clicks: number; conversions: number; spend: number; leads: number };
}

function targetingSummary(t: Record<string, unknown> | null): string {
  if (!t) return "Everywhere";
  const parts: string[] = [];
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String).join(", ") : "");
  if (list(t.locations)) parts.push(`Locations: ${list(t.locations)}`);
  if (list(t.languages)) parts.push(`Languages: ${list(t.languages)}`);
  if (list(t.devices)) parts.push(`Devices: ${list(t.devices)}`);
  if (t.age_range) parts.push(`Age: ${String(t.age_range)}`);
  if (t.gender) parts.push(`Gender: ${String(t.gender)}`);
  return parts.length ? parts.join(" · ") : "Everywhere";
}

export default function CampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchCampaignDetail(id);
      setDetail(data as Detail);
      setError("");
    } catch {
      setError("This campaign couldn't be loaded — it may have been deleted, or it belongs to another account.");
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const toggleStatus = async () => {
    if (!detail || busy) return;
    const next = detail.campaign.status === "active" ? "paused" : "active";
    if (detail.campaign.status !== "active" && detail.campaign.status !== "paused") return;
    setBusy(true);
    try {
      await patchCampaign(id, { status: next });
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div>
        <PageHeader title="Campaign" description="" />
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      </div>
    );
  }
  if (!detail) {
    return (
      <div>
        <PageHeader title="Campaign" description="Loading…" />
      </div>
    );
  }

  const c = detail.campaign;
  const m = detail.metrics;

  return (
    <div>
      <PageHeader
        title={c.name}
        description={`${OBJECTIVE_LABELS[c.objective] ?? c.objective} · ${dateRangeLabel(c)} · Budget ${budgetLabel(c)}`}
        actions={
          <div className="flex items-center gap-2">
            {(c.status === "active" || c.status === "paused") && (
              <Button variant="secondary" onClick={toggleStatus} disabled={busy}>
                {c.status === "active" ? "Pause" : "Resume"}
              </Button>
            )}
            <Link href={`/ads/campaigns/${c.id}/duplicate`}><Button variant="secondary">Duplicate</Button></Link>
            <Link href={`/ads/campaigns/${c.id}/edit`}><Button>Edit</Button></Link>
          </div>
        }
      />

      <div className="mb-6 flex items-center gap-3">
        <StatusBadge status={c.status as any} />
        {c.special_category && (
          <span className="text-xs text-neutral-500">Special ad category: {c.special_category} (declared)</span>
        )}
        {detail.frequency_caps.length > 0 && (
          <span className="text-xs text-neutral-500">
            Frequency cap: {detail.frequency_caps[0].max_impressions} impressions / {detail.frequency_caps[0].window_hours}h per viewer
          </span>
        )}
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
        <MetricCard label="Impressions" value={count(m.impressions)} />
        <MetricCard label="Clicks" value={count(m.clicks)} />
        <MetricCard label="Conversions" value={count(m.conversions)} />
        <MetricCard label="Leads" value={count(m.leads)} />
        <MetricCard label="Spend" value={money(m.spend)} />
      </div>

      <h2 className="mb-3 text-sm font-semibold text-neutral-900">Ad groups</h2>
      {detail.groups.length === 0 ? (
        <div className="mb-8"><EmptyState title="No ad groups" description="This campaign serves on every placement with no targeting restrictions." /></div>
      ) : (
        <div className="mb-8">
          <DataTable
            columns={[
              { key: "name", label: "Group", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
              { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as any} /> },
              { key: "placementsLabel", label: "Placements" },
              { key: "targetingLabel", label: "Targeting" },
            ]}
            data={detail.groups.map((g) => ({
              id: g.id,
              name: g.name,
              status: g.status,
              placementsLabel: g.placements?.length ? g.placements.join(", ") : "All placements",
              targetingLabel: targetingSummary(g.targeting),
            }))}
          />
        </div>
      )}

      <h2 className="mb-3 text-sm font-semibold text-neutral-900">Creatives</h2>
      {detail.creatives.length === 0 ? (
        <EmptyState title="No creatives" description="Add a creative from the Creative Library and it will serve with this campaign." action={<Link href="/ads/creatives/create" className="text-sm font-medium text-neutral-900 underline">Add a creative</Link>} />
      ) : (
        <DataTable
          columns={[
            { key: "headline", label: "Headline", render: (v: string) => <span className="font-medium text-neutral-900">{v || "—"}</span> },
            { key: "cta", label: "CTA" },
            { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as any} /> },
            { key: "impressions", label: "Impressions" },
            { key: "clicks", label: "Clicks" },
          ]}
          data={detail.creatives.map((cr) => ({
            id: cr.id,
            headline: cr.headline ?? "",
            cta: cr.cta ?? "Learn more",
            status: cr.status,
            impressions: count(cr.impressions),
            clicks: count(cr.clicks),
          }))}
        />
      )}
    </div>
  );
}
