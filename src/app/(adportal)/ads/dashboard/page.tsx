"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  PageHeader, MetricCard, DataTable, StatusBadge, StatusToggle, TabBar, Button,
  FilterBar, CustomColumns, ExportButton, ActionsDropdown,
} from "@/components/ads/ui";
import {
  budgetLabel, count, deleteCampaign, duplicateCampaign, fetchAnalytics,
  fetchCampaigns, money, OBJECTIVE_LABELS, patchCampaign, resultsLabel,
  type AnalyticsData, type CampaignRow,
} from "@/components/ads/ads-data";

// BL-5: the Campaigns, Audience, and Analytics sections read the real
// chain (campaigns + org-scoped analytics + saved audiences). The
// fabricated figures that used to fill this page — $4,800 spend, 187K
// impressions, ROAS 3.6x, GMV $128,400, 2.4M reach — are gone: ROAS and
// GMV have no revenue source anywhere in the ad tables, so they are
// not shown. Toggles, row actions, and CSV export run the real APIs.

/* ═══════════════════════════════════════════════════════════
   Dashboard /ads/dashboard [P]
   
   Spec structure:
   ├── Dashboard Sections [C] — tabs: Campaigns, Audience, Tools, Analytics, Management, GMV Max, Settings
   ├── Campaign Performance Table [C]
   │   ├── All Campaigns View [L → Ads Manager / Campaigns]
   │   ├── Campaign Count Display [C]
   │   ├── CTR Destination [L → Analytics / CTR]
   │   ├── Clickers Destination [L → Analytics / Click Metrics]
   │   ├── Search & Filter [C]
   │   ├── Custom Columns [C]
   │   ├── Breakdown [C]
   │   ├── Campaign On / Off Toggle [C]
   │   ├── Actions Dropdown [C]
   │   └── View Report [L → Analytics & Measurement / Reports]
   └── GMV Max [P]
   ═══════════════════════════════════════════════════════════ */

const SECTIONS = ["Campaigns", "Audience", "Tools", "Analytics", "Management", "GMV Max", "Settings"];

const ALL_COLUMNS = [
  { key: "name", label: "Campaign" },
  { key: "status", label: "Status" },
  { key: "objective", label: "Objective" },
  { key: "budget", label: "Budget" },
  { key: "spend", label: "Spend" },
  { key: "results", label: "Results" },
  { key: "ctr", label: "CTR" },
  { key: "clickers", label: "Clickers" },
];

interface DashRow {
  id: string;
  name: string;
  status: string;
  objective: string;
  budget: string;
  spend: string;
  results: string;
  ctr: string;
  clickers: string;
  on: boolean;
}

export default function DashboardPage() {
  const [section, setSection] = useState(0);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [audienceCount, setAudienceCount] = useState(0);
  const [visibleCols, setVisibleCols] = useState(ALL_COLUMNS.map((c) => c.key));
  // O2/O5 widget data — billing position, roster size, unread activity.
  const [unbilled, setUnbilled] = useState<number | null>(null);
  const [teamCount, setTeamCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);

  const load = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([fetchCampaigns(), fetchAnalytics()]);
      setCampaigns(c);
      setAnalytics(a);
    } catch { /* sections render honest zeros/empties */ }
    try {
      const res = await fetch("/api/ads/audiences");
      if (res.ok) {
        const d = await res.json();
        setAudienceCount((d.audiences ?? []).length);
      }
    } catch { /* count stays 0 */ }
    try {
      const res = await fetch("/api/ads/billing/transactions");
      if (res.ok) {
        const d = await res.json();
        setUnbilled(d.totals?.unbilled ?? 0);
      }
    } catch { /* widget stays hidden */ }
    try {
      const [teamRes, notifRes] = await Promise.all([
        fetch("/api/ads/team"),
        fetch("/api/ads/notifications"),
      ]);
      if (teamRes.ok) {
        const d = await teamRes.json();
        setTeamCount((d.members ?? []).filter((m: { status: string }) => m.status !== "removed").length);
      }
      if (notifRes.ok) {
        const d = await notifRes.json();
        setUnreadCount(d.unread ?? 0);
      }
    } catch { /* widgets render zeros */ }
  }, []);

  useEffect(() => { load(); }, [load]);

  const rows: DashRow[] = useMemo(() => {
    const byId = new Map((analytics?.byCampaign ?? []).map((r) => [r.id, r]));
    return campaigns.map((c) => {
      const m = byId.get(c.id);
      return {
        id: c.id,
        name: c.name,
        status: c.status,
        objective: OBJECTIVE_LABELS[c.objective] ?? c.objective,
        budget: budgetLabel(c),
        spend: money(c.spent),
        results: resultsLabel(m, c.objective),
        ctr: m && m.impressions > 0 ? `${((m.clicks / m.impressions) * 100).toFixed(2)}%` : "—",
        clickers: m ? count(m.clicks) : "0",
        on: c.status === "active",
      };
    });
  }, [campaigns, analytics]);

  const totals = analytics?.totals;
  const ctrPct = totals && totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : 0;
  const cpa = totals && totals.conversions > 0 ? totals.spend / totals.conversions : null;
  // The analytics totals carry no lead sum; leads live per campaign.
  const totalLeads = (analytics?.byCampaign ?? []).reduce((s, r) => s + (r.leads ?? 0), 0);

  const toggleCampaign = async (row: DashRow) => {
    try {
      await patchCampaign(row.id, { status: row.on ? "paused" : "active" });
      await load();
    } catch { /* list refresh shows the true state */ }
  };

  const exportCSV = () => {
    const header = "Campaign,Status,Objective,Budget,Spend,Results,CTR,Clicks";
    const lines = rows.map((r) =>
      [r.name, r.status, r.objective, r.budget, r.spend, r.results, r.ctr, r.clickers]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(","),
    );
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "campaigns.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Overview of your advertising performance, campaign health, and recent activity."
        breadcrumbs={[{ label: "Ad Center" }, { label: "Dashboard" }]}
        actions={
          <Link href="/ads/campaigns/create">
            <Button>Create Campaign</Button>
          </Link>
        }
      />

      {/* ─── Dashboard Sections Tabs ─── */}
      <TabBar tabs={SECTIONS} active={section} onChange={setSection} />

      {/* ─── Widgets: O2 spend snapshot · O3 release pipeline · O5 roster activity ─── */}
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Link href="/ads/billing" className="rounded-xl border border-neutral-200 bg-white p-5 transition-colors hover:border-neutral-300">
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">Spend snapshot</p>
          <p className="mt-2 text-2xl font-bold text-neutral-900">{money(totals?.spend ?? 0)}</p>
          <p className="mt-1 text-xs text-neutral-500">
            lifetime spend{unbilled != null ? ` · ${money(unbilled)} unbilled` : ""} — open billing
          </p>
        </Link>
        <Link href="/ads/campaigns/drafts" className="rounded-xl border border-neutral-200 bg-white p-5 transition-colors hover:border-neutral-300">
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">Release pipeline</p>
          <p className="mt-2 text-2xl font-bold text-neutral-900">
            {campaigns.filter((c) => c.status === "draft").length}
          </p>
          <p className="mt-1 text-xs text-neutral-500">campaigns in pre-release — open the pipeline</p>
        </Link>
        <Link href="/ads/account/team" className="rounded-xl border border-neutral-200 bg-white p-5 transition-colors hover:border-neutral-300">
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">Roster activity</p>
          <p className="mt-2 text-2xl font-bold text-neutral-900">{teamCount}</p>
          <p className="mt-1 text-xs text-neutral-500">
            people on the roster · {unreadCount} unread notifications — open the roster
          </p>
        </Link>
      </div>

      {/* ═══ Campaigns Section ═══ */}
      {section === 0 && (
        <div>
          {/* KPI Scorecards — real totals from the org-scoped analytics API */}
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MetricCard label="Total Spend" value={money(totals?.spend ?? 0)} />
            <MetricCard label="Impressions" value={count(totals?.impressions ?? 0)} />
            <MetricCard label="Clicks" value={count(totals?.clicks ?? 0)} />
            <MetricCard label="Conversions" value={count(totals?.conversions ?? 0)} />
          </div>
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MetricCard label="CTR" value={`${ctrPct.toFixed(2)}%`} />
            <MetricCard label="CPA" value={cpa != null ? money(cpa) : "—"} />
            <MetricCard label="Active Campaigns" value={String(campaigns.filter((c) => c.status === "active").length)} sub={`of ${campaigns.length} total`} />
            <MetricCard label="Leads" value={count(totalLeads)} />
          </div>

          {/* ─── Campaign Performance Table ─── */}
          <div className="space-y-3">
            {/* Toolbar: Search, Filter, Custom Columns, Breakdown, Export, Count */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[200px]">
                <FilterBar
                  searchPlaceholder="Search campaigns…"
                  filters={[
                    { label: "Status", options: ["Active", "Paused", "Draft"] },
                    { label: "Objective", options: ["Awareness", "Consideration", "Conversion"] },
                  ]}
                />
              </div>
              <CustomColumns allColumns={ALL_COLUMNS} visibleKeys={visibleCols} onChange={setVisibleCols} />
              <ExportButton onExportCSV={exportCSV} />
            </div>

            {/* Campaign Count Display */}
            <div className="flex items-center justify-between">
              <p className="text-sm text-neutral-500">
                <span className="font-medium text-neutral-900">{rows.length}</span> campaigns
              </p>
              <Link href="/ads/ads-manager/campaigns" className="text-xs font-medium text-neutral-500 hover:text-neutral-700">
                View all in Ads Manager →
              </Link>
            </div>

            {/* Data Table */}
            <DataTable
              columns={[
                ...(visibleCols.includes("name") ? [{ key: "name" as const, label: "Campaign", render: (v: string, row: DashRow) => (
                  <div className="flex items-center gap-2">
                    <StatusToggle active={row.on} onToggle={() => toggleCampaign(row)} />
                    <span className="font-medium text-neutral-900">{v}</span>
                  </div>
                )}] : []),
                ...(visibleCols.includes("status") ? [{ key: "status" as const, label: "Status", render: (_: string, row: DashRow) => <StatusBadge status={row.status as any} /> }] : []),
                ...(visibleCols.includes("objective") ? [{ key: "objective" as const, label: "Objective" }] : []),
                ...(visibleCols.includes("budget") ? [{ key: "budget" as const, label: "Budget" }] : []),
                ...(visibleCols.includes("spend") ? [{ key: "spend" as const, label: "Spend", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> }] : []),
                ...(visibleCols.includes("results") ? [{ key: "results" as const, label: "Results" }] : []),
                ...(visibleCols.includes("ctr") ? [{ key: "ctr" as const, label: "CTR", render: (v: string) => v === "—" ? <span className="text-neutral-400">{v}</span> : <Link href="/ads/analytics/ctr" className="font-medium text-neutral-900 hover:text-brand-teal hover:underline">{v}</Link> }] : []),
                ...(visibleCols.includes("clickers") ? [{ key: "clickers" as const, label: "Clickers", render: (v: string) => v === "—" ? <span className="text-neutral-400">{v}</span> : <Link href="/ads/analytics/click-metrics" className="font-medium text-neutral-900 hover:text-brand-teal hover:underline">{v}</Link> }] : []),
                { key: "_actions" as const, label: "", render: (_: string, row: DashRow) => (
                  <div className="flex items-center gap-2">
                    <ActionsDropdown actions={[
                      { label: "Edit", onClick: () => { window.location.href = `/ads/campaigns/${row.id}/edit`; } },
                      { label: "Duplicate", onClick: async () => { await duplicateCampaign(row.id).catch(() => {}); await load(); } },
                      { label: row.on ? "Pause" : "Resume", onClick: () => toggleCampaign(row) },
                      { label: "Delete", onClick: async () => { await deleteCampaign(row.id).catch(() => {}); await load(); }, variant: "danger" as const },
                    ]} />
                    <Link href={`/ads/campaigns/${row.id}`} className="text-xs font-medium text-neutral-500 hover:text-neutral-700">View Report</Link>
                  </div>
                )},
              ].filter(Boolean)}
              data={rows}
              rowHref={(row) => `/ads/campaigns/${row.id}`}
            />
          </div>
        </div>
      )}

      {/* ═══ Audience Section ═══ */}
      {section === 1 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MetricCard label="Saved Audiences" value={String(audienceCount)} sub="targeting sets on this account" />
            <MetricCard label="Campaigns" value={String(campaigns.length)} sub={`${campaigns.filter((c) => c.status === "active").length} active`} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { label: "Audience List", desc: "View and manage all audiences", href: "/ads/audiences" },
              { label: "Create Audience", desc: "Build a new custom or lookalike audience", href: "/ads/audiences/create" },
              { label: "Demographic Targeting", desc: "Set age, gender, and language defaults", href: "/ads/audiences/demographic" },
              { label: "Location Targeting", desc: "Define geographic targeting rules", href: "/ads/audiences/location" },
              { label: "Music Behavior", desc: "Target by listening behavior and genre", href: "/ads/audiences/music-behavior" },
              { label: "Artist Affinity", desc: "Target by artist and creator affinity", href: "/ads/audiences/artist-affinity" },
            ].map((card) => (
              <Link key={card.label} href={card.href} className="rounded-xl border border-neutral-100 bg-white p-5 transition-colors hover:border-neutral-200 hover:bg-neutral-50">
                <h3 className="text-sm font-semibold text-neutral-900">{card.label}</h3>
                <p className="mt-1 text-xs text-neutral-500">{card.desc}</p>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* ═══ Tools Section ═══ */}
      {section === 2 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { label: "Keyword Planner", href: "/ads/tools/keyword-planner" },
            { label: "Negative Keywords", href: "/ads/tools/negative-keywords" },
            { label: "Video Editor", href: "/ads/tools/video-editor" },
            { label: "Integrations", href: "/ads/tools/integrations" },
            { label: "MCP Server", href: "/ads/tools/mcp" },
            { label: "AI Skills", href: "/ads/ai/skills" },
          ].map((card) => (
            <Link key={card.label} href={card.href} className="rounded-xl border border-neutral-100 bg-white p-5 transition-colors hover:border-neutral-200 hover:bg-neutral-50">
              <h3 className="text-sm font-semibold text-neutral-900">{card.label}</h3>
            </Link>
          ))}
        </div>
      )}

      {/* ═══ Analytics Section ═══ */}
      {section === 3 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MetricCard label="Impressions" value={count(totals?.impressions ?? 0)} />
            <MetricCard label="CTR" value={`${ctrPct.toFixed(2)}%`} />
            <MetricCard label="Conversions" value={count(totals?.conversions ?? 0)} />
            <MetricCard label="Spend" value={money(totals?.spend ?? 0)} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { label: "Analytics Dashboard", href: "/ads/analytics" },
              { label: "Campaign Analytics", href: "/ads/analytics/campaigns" },
              { label: "Audience Insights", href: "/ads/analytics/audience" },
              { label: "Attribution Analytics", href: "/ads/analytics/attribution" },
              { label: "Reports", href: "/ads/analytics/reports" },
              { label: "Experiments", href: "/ads/analytics/experiments" },
            ].map((card) => (
              <Link key={card.label} href={card.href} className="rounded-xl border border-neutral-100 bg-white p-5 transition-colors hover:border-neutral-200 hover:bg-neutral-50">
                <h3 className="text-sm font-semibold text-neutral-900">{card.label}</h3>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* ═══ Management Section ═══ */}
      {section === 4 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { label: "Ads Manager", desc: "Campaigns, ad groups, ads", href: "/ads/ads-manager" },
            { label: "Placement & Inventory", desc: "Manage ad placements", href: "/ads/inventory" },
            { label: "CatalogD Manager", desc: "Product catalog and feeds", href: "/ads/catalog" },
            { label: "Events Manager", desc: "Conversion tracking", href: "/ads/events" },
            { label: "Automated Rules", desc: "Automation and alerts", href: "/ads/automated-rules" },
            { label: "Comments Manager", desc: "Ad comment moderation", href: "/ads/comments-manager" },
            { label: "Notification Center", desc: "Issues and announcements", href: "/ads/notifications" },
          ].map((card) => (
            <Link key={card.label} href={card.href} className="rounded-xl border border-neutral-100 bg-white p-5 transition-colors hover:border-neutral-200 hover:bg-neutral-50">
              <h3 className="text-sm font-semibold text-neutral-900">{card.label}</h3>
              {card.desc && <p className="mt-1 text-xs text-neutral-500">{card.desc}</p>}
            </Link>
          ))}
        </div>
      )}

      {/* ═══ GMV Max Section ═══ */}
      {section === 5 && (
        <div>
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MetricCard label="Attributed Conversions" value={count(totals?.conversions ?? 0)} />
            <MetricCard label="Attributed Leads" value={count(totalLeads)} />
            <MetricCard label="Spend" value={money(totals?.spend ?? 0)} />
            <MetricCard label="CPA" value={cpa != null ? money(cpa) : "—"} />
          </div>
          <div className="rounded-xl border border-neutral-100 bg-white p-6">
            <h3 className="text-sm font-semibold text-neutral-900 mb-4">About GMV attribution</h3>
            <p className="text-sm text-neutral-500">
              The ad system records impressions, clicks, conversions, and leads — it does not record
              order revenue, so gross merchandise value and ROAS cannot be computed from real data
              and are not displayed. The figures above are the attributed outcomes that do exist.
            </p>
            <Link href="/ads/analytics" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-neutral-900 hover:text-brand-teal">
              View Analytics →
            </Link>
          </div>
        </div>
      )}

      {/* ═══ Settings Section ═══ */}
      {section === 6 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { label: "Ad Settings", href: "/ads/settings" },
            { label: "API Access", href: "/ads/settings/api" },
            { label: "Brand Safety", href: "/ads/settings/brand-safety" },
            { label: "Notification Settings", href: "/ads/settings/notifications" },
            { label: "Targeting Defaults", href: "/ads/settings/targeting-defaults" },
            { label: "Account Settings", href: "/ads/account/settings" },
            { label: "Billing & Payment", href: "/ads/billing" },
            { label: "Team & Members", href: "/ads/account/team" },
            { label: "Policies & Security", href: "/ads/policies-security" },
          ].map((card) => (
            <Link key={card.label} href={card.href} className="rounded-xl border border-neutral-100 bg-white p-5 transition-colors hover:border-neutral-200 hover:bg-neutral-50">
              <h3 className="text-sm font-semibold text-neutral-900">{card.label}</h3>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
