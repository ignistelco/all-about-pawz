"use client";

import { useEffect, useState } from "react";
import { MetricCard, EmptyState } from "@/components/ads/ui";
import { count } from "@/components/ads/ads-data";

// Lead Generation Methods (AA4) — the two ways leads actually arrive,
// with real counts by source from GET /api/ads/leads:
//  1. Ad form — the form the served creative renders for
//     lead-generation campaigns (POST /api/ads/leads, source 'ad_form').
//  2. Website form — the same public endpoint embedded on a site page
//     (source 'website_form').
// Both write ad_leads and record a conversion in ad_analytics.

interface Lead {
  id: string;
  source: string | null;
  status: string;
  created_at: string;
  campaign_name: string | null;
}

export function LeadsMethods() {
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/ads/leads")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        setLeads(d.leads ?? []);
      })
      .catch(() => setError("We couldn't load your leads."));
  }, []);

  if (error) return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (!leads) return <p className="text-sm text-neutral-400">Loading lead sources…</p>;

  const adForm = leads.filter((l) => (l.source ?? "ad_form") === "ad_form").length;
  const website = leads.filter((l) => l.source === "website_form").length;
  const other = leads.length - adForm - website;

  return (
    <div>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <MetricCard label="Total leads" value={count(leads.length)} />
        <MetricCard label="From ad forms" value={count(adForm)} />
        <MetricCard label="From website forms" value={count(website)} delta={other > 0 ? `${count(other)} from other sources` : undefined} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-neutral-900">Ad form (instant form)</h3>
          <p className="mt-1 text-sm text-neutral-500">
            When a lead-generation campaign serves, its creative renders a form in place. Submitting
            posts to <code className="text-neutral-700">POST /api/ads/leads</code> with the creative
            id — the lead lands here with source “ad_form” and a conversion is recorded on the
            campaign.
          </p>
          <p className="mt-3 text-sm text-neutral-700">
            <span className="font-medium text-neutral-900">{count(adForm)}</span> leads so far
          </p>
        </div>
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-neutral-900">Website form</h3>
          <p className="mt-1 text-sm text-neutral-500">
            Any form on your own pages can post to the same endpoint with the campaign id and{" "}
            <code className="text-neutral-700">"source": "website_form"</code> — the lead is stored
            identically and attributed to that campaign.
          </p>
          <p className="mt-3 text-sm text-neutral-700">
            <span className="font-medium text-neutral-900">{count(website)}</span> leads so far
          </p>
        </div>
      </div>
      {leads.length === 0 && (
        <div className="mt-6">
          <EmptyState
            title="No leads yet"
            description="Run a lead-generation campaign and leads from both methods collect in the Lead Management dashboard."
            action={{ label: "Open lead management", href: "/ads/leads" }}
          />
        </div>
      )}
    </div>
  );
}
