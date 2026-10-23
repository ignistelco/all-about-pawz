"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { PageHeader, MetricCard, StatusBadge, DataTable, Button, EmptyState } from "@/components/ads/ui";
import { count, fetchCampaignDetail, money, patchCampaign } from "@/components/ads/ads-data";

// Campaign detail (Y2 read-back) on the Ads v2 payload:
// GET /api/ads/campaigns/[id] returns the campaign (tier, flight,
// budgets in cents, lifetime spend), its placements, category
// targeting, the compact targeting row, groups with creatives, the
// flattened creative list, and the launch rate snapshots. Delivery
// metrics come from the v2 report route (ad_campaign_daily), and
// the Eligibility & Delivery panel (Y8) from the delivery-status
// route — the same primitives serve evaluates, nothing invented.

interface Campaign {
  id: string;
  name: string;
  status: string;
  tier_code: string;
  special_category: string | null;
  category_match_mode: string;
  starts_at: string | null;
  ends_at: string | null;
  daily_budget_cents: string | number | null;
  lifetime_budget_cents: string | number | null;
  lifetime_spend_cents: string | number | null;
}
interface Placement { id: string; code: string; name: string }
interface Category { category_id: string; name: string; slug: string }
interface Targeting {
  device_mask: number;
  language_codes: string[] | null;
  state_codes: string[] | null;
  include_logged_in: boolean;
  include_anonymous: boolean;
}
interface Creative {
  id: string; group_id: string; name: string | null; status: string;
  asset_url: string | null; click_url: string | null;
  headline: string | null; body: string | null; cta: string | null;
  width: number | null; height: number | null;
}
interface Group { id: string; name: string; status: string; creatives: Creative[] }
interface Rate { placement_id: string | number; cpm_cents: number }
interface Detail {
  campaign: Campaign;
  placements: Placement[];
  categories: Category[];
  targeting: Targeting | null;
  groups: Group[];
  creatives: Creative[];
  rates: Rate[];
}
interface Report {
  totals: { impressions: number; clicks: number; spend_cents: number; ctr: number };
}
interface DeliveryCheck { ok: boolean; detail: string }
interface Delivery {
  checks: Record<string, DeliveryCheck>;
  delivered_today: number;
}

const cents = (v: string | number | null | undefined) =>
  v == null ? 0 : Number(v) / 100;

function deviceLabel(mask: number): string {
  const names: string[] = [];
  if (mask & 1) names.push("Desktop");
  if (mask & 2) names.push("Tablet");
  if (mask & 4) names.push("Mobile");
  return names.length ? names.join(", ") : "No devices";
}

function flightLabel(c: Campaign): string {
  const fmt = (d: string) =>
    new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  if (c.starts_at && c.ends_at) return `${fmt(c.starts_at)} – ${fmt(c.ends_at)}`;
  if (c.starts_at) return `From ${fmt(c.starts_at)}`;
  if (c.ends_at) return `Until ${fmt(c.ends_at)}`;
  return "No flight dates";
}

export default function CampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [delivery, setDelivery] = useState<Delivery | null>(null);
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
    fetch(`/api/ads/campaigns/${id}/report`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setReport(d))
      .catch(() => undefined);
    fetch(`/api/ads/campaigns/${id}/delivery-status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setDelivery(d))
      .catch(() => undefined);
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
  const t = report?.totals;
  const placementCode = new Map(detail.placements.map((p) => [String(p.id), p.code]));
  const budgetText =
    Number(c.daily_budget_cents) > 0
      ? `${money(cents(c.daily_budget_cents))}/day`
      : Number(c.lifetime_budget_cents) > 0
        ? `${money(cents(c.lifetime_budget_cents))} lifetime`
        : "No cap";

  return (
    <div>
      <PageHeader
        title={c.name}
        description={`${c.tier_code ? c.tier_code[0].toUpperCase() + c.tier_code.slice(1) : ""} tier · ${flightLabel(c)} · Budget ${budgetText}`}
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

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <StatusBadge status={c.status as any} />
        {c.special_category && (
          <span className="text-xs text-neutral-500">Special ad category: {c.special_category} (declared)</span>
        )}
        <span className="text-xs text-neutral-500">
          Lifetime spend {money(cents(c.lifetime_spend_cents))}
          {Number(c.lifetime_budget_cents) > 0 ? ` of ${money(cents(c.lifetime_budget_cents))}` : ""}
        </span>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard label="Impressions" value={count(t?.impressions)} />
        <MetricCard label="Clicks" value={count(t?.clicks)} />
        <MetricCard label="CTR" value={t ? `${(t.ctr * 100).toFixed(2)}%` : "0.00%"} />
        <MetricCard label="Spend" value={money(t ? t.spend_cents / 100 : 0)} />
      </div>

      <div className="mb-8 grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold text-neutral-900">Placements & launch rates</h2>
          {detail.placements.length === 0 ? (
            <p className="text-sm text-neutral-500">No placements attached — the campaign cannot serve until placements are added on the edit page.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {detail.placements.map((p) => {
                const rate = detail.rates.find((r) => String(r.placement_id) === String(p.id));
                return (
                  <li key={p.id} className="flex items-center justify-between">
                    <span className="text-neutral-900">{p.name} <span className="text-xs text-neutral-400">({p.code})</span></span>
                    <span className="text-neutral-500">{rate ? `${money(rate.cpm_cents / 100)} CPM (launch snapshot)` : "No rate snapshot"}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <h2 className="mb-3 mt-6 text-sm font-semibold text-neutral-900">Category targeting</h2>
          {detail.categories.length === 0 ? (
            <p className="text-sm text-neutral-500">Sitewide — no category restriction.</p>
          ) : (
            <p className="text-sm text-neutral-700">
              {detail.categories.map((cat) => cat.name).join(", ")}
              <span className="block text-xs text-neutral-400">Match mode: {c.category_match_mode}</span>
            </p>
          )}
          <h2 className="mb-3 mt-6 text-sm font-semibold text-neutral-900">Targeting</h2>
          {detail.targeting ? (
            <dl className="space-y-1 text-sm text-neutral-700">
              <div className="flex justify-between"><dt className="text-neutral-500">Devices</dt><dd>{deviceLabel(detail.targeting.device_mask)}</dd></div>
              <div className="flex justify-between"><dt className="text-neutral-500">States</dt><dd>{detail.targeting.state_codes?.length ? detail.targeting.state_codes.join(", ") : "All states"}</dd></div>
              <div className="flex justify-between"><dt className="text-neutral-500">Languages</dt><dd>{detail.targeting.language_codes?.length ? detail.targeting.language_codes.join(", ") : "All languages"}</dd></div>
              <div className="flex justify-between"><dt className="text-neutral-500">Audience</dt><dd>{[detail.targeting.include_logged_in && "Signed-in", detail.targeting.include_anonymous && "Anonymous"].filter(Boolean).join(" + ") || "None"}</dd></div>
            </dl>
          ) : (
            <p className="text-sm text-neutral-500">No restrictions — every viewer matches.</p>
          )}
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold text-neutral-900">Eligibility & Delivery</h2>
          {delivery ? (
            <ul className="space-y-2 text-sm">
              {Object.entries(delivery.checks).map(([key, check]) => (
                <li key={key} className="flex items-start gap-2">
                  <span className={check.ok ? "text-emerald-600" : "text-red-500"}>{check.ok ? "✓" : "✗"}</span>
                  <span>
                    <span className="font-medium capitalize text-neutral-900">{key}</span>
                    <span className="block text-xs text-neutral-500">{check.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-neutral-400">Delivery status unavailable.</p>
          )}
        </div>
      </div>

      <h2 className="mb-3 text-sm font-semibold text-neutral-900">Ad groups</h2>
      {detail.groups.length === 0 ? (
        <div className="mb-8"><EmptyState title="No ad groups" description="This campaign has no groups yet — add one from the Ad Groups surface." /></div>
      ) : (
        <div className="mb-8">
          <DataTable
            columns={[
              { key: "name", label: "Group", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
              { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as any} /> },
              { key: "creativesLabel", label: "Creatives" },
            ]}
            data={detail.groups.map((g) => ({
              id: g.id,
              name: g.name,
              status: g.status,
              creativesLabel: `${g.creatives?.length ?? 0} creative(s)`,
            }))}
          />
        </div>
      )}

      <h2 className="mb-3 text-sm font-semibold text-neutral-900">Creatives</h2>
      {detail.creatives.length === 0 ? (
        <EmptyState title="No creatives" description="Add a creative from the Creative Library — new creatives serve after review approval." action={<Link href="/ads/creatives/create" className="text-sm font-medium text-neutral-900 underline">Add a creative</Link>} />
      ) : (
        <DataTable
          columns={[
            { key: "headline", label: "Headline", render: (v: string) => <span className="font-medium text-neutral-900">{v || "—"}</span> },
            { key: "cta", label: "CTA" },
            { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as any} /> },
            { key: "size", label: "Size" },
          ]}
          data={detail.creatives.map((cr) => ({
            id: cr.id,
            headline: cr.headline ?? cr.name ?? "",
            cta: cr.cta ?? "Learn more",
            status: cr.status,
            size: cr.width && cr.height ? `${cr.width}×${cr.height}` : "—",
          }))}
        />
      )}
      <p className="mt-4 text-xs text-neutral-400">
        Rates shown are the launch snapshots this campaign actually pays ({placementCode.size} placements attached).
      </p>
    </div>
  );
}
