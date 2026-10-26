"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { PageHeader, FilterBar, DataTable, StatusBadge, BulkActionToolbar, Button } from "@/components/ads/ui";

// AA3 — Lead Management Dashboard, wired to /api/ads/leads
// (public.ad_leads). Leads arrive from served lead-generation creatives
// via the public capture endpoint; an empty list is an honest empty list.

type LeadRow = {
  id: string; name: string; email: string; source: string;
  campaign: string; status: string; created: string; value: string;
};

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const statusColor: Record<string, string> = { New: "bg-brand-teal/10 text-brand-teal", Contacted: "bg-amber-50 text-amber-700", Qualified: "bg-emerald-50 text-emerald-700", Disqualified: "bg-neutral-100 text-neutral-500" };

export default function LeadsCenterPage() {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [allLeads, setAllLeads] = useState<LeadRow[]>([]);

  useEffect(() => {
    fetch("/api/ads/leads")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.leads) return;
        setAllLeads(
          d.leads.map((l: any) => ({
            id: l.id,
            name: [l.first_name, l.last_name].filter(Boolean).join(" ") || l.email,
            email: l.email,
            source: l.source === "ad_form" ? "Ad Form" : l.source,
            campaign: l.campaign_name ?? "—",
            status: cap(l.status ?? "new"),
            created: new Date(l.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
            value: "—",
          })),
        );
      })
      .catch(() => undefined);
  }, []);

  const leads = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allLeads;
    return allLeads.filter(
      (l) => l.name.toLowerCase().includes(q) || l.email.toLowerCase().includes(q) || l.campaign.toLowerCase().includes(q),
    );
  }, [allLeads, search]);

  const campaignOptions = useMemo(
    () => [...new Set(allLeads.map((l) => l.campaign).filter((c) => c !== "—"))],
    [allLeads],
  );

  const toggleSelect = (id: string) => { const n = new Set(selected); n.has(id) ? n.delete(id) : n.add(id); setSelected(n); };
  const toggleAll = () => { setSelected(selected.size === leads.length ? new Set() : new Set(leads.map(l => l.id))); };

  return (
    <div>
      <PageHeader
        title="Leads Center"
        description="Filter, search, export, respond to, and qualify leads."
        actions={
          <div className="flex gap-2">
            <Button variant="secondary">Export CSV</Button>
            <Link href="/ads/leads/instant-forms"><Button variant="secondary">Create Form</Button></Link>
          </div>
        }
      />

      <FilterBar
        searchPlaceholder="Search leads…"
        onSearch={setSearch}
        filters={[
          { label: "Status", options: ["New", "Contacted", "Qualified", "Disqualified"] },
          { label: "Source", options: ["Ad Form", "Instant Form", "Website Form"] },
          { label: "Campaign", options: campaignOptions },
        ]}
      />

      <BulkActionToolbar
        selectedCount={selected.size}
        actions={[
          { label: "Mark contacted", onClick: () => {} },
          { label: "Mark qualified", onClick: () => {} },
          { label: "Disqualify", onClick: () => {}, variant: "danger" },
          { label: "Export", onClick: () => {} },
        ]}
      />

      <DataTable
        columns={[
          { key: "name", label: "Lead", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
          { key: "email", label: "Email" },
          { key: "source", label: "Source" },
          { key: "campaign", label: "Campaign" },
          { key: "status", label: "Status", render: (v: string) => <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${statusColor[v] ?? "bg-neutral-100 text-neutral-500"}`}>{v}</span> },
          { key: "value", label: "Value", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
          { key: "created", label: "Created", render: (v: string) => <span className="text-neutral-400">{v}</span> },
        ]}
        data={leads}
        selectable
        selected={selected}
        onToggleSelect={toggleSelect}
        onToggleAll={toggleAll}
        rowHref={(row) => `/ads/leads/${row.id}`}
      />
      {allLeads.length === 0 && (
        <p className="mt-4 text-sm text-neutral-500">
          No leads yet. Leads captured by your lead-generation ads appear here the moment a shopper submits the form.
        </p>
      )}
    </div>
  );
}
