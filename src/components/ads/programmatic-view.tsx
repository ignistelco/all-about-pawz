"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, Button, FormField, StatusBadge, MetricCard } from "@/components/ads/ui";
import { money, count } from "@/components/ads/ads-data";

// Placements & Inventory (Y13) + Inventory Forecasting (U19) — the
// live placement inventory from /api/ads/placements joined with the
// forecasting engine's booked-vs-projected rows
// (ad_inventory_forecasts via /api/ads/forecasts). Placements with no
// forecast rows say so — the engine has not projected them yet.

interface ForecastPlacement {
  key: string;
  name: string;
  cpm_cents: number;
  projected: number;
  booked: number;
  available: number;
  has_forecast: boolean;
}

export function ForecastsView() {
  const [placements, setPlacements] = useState<ForecastPlacement[]>([]);
  const [totals, setTotals] = useState({ projected: 0, booked: 0, available: 0 });
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/ads/forecasts")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        setPlacements(d.placements ?? []);
        setTotals(d.totals ?? { projected: 0, booked: 0, available: 0 });
      })
      .catch(() => setError("We couldn't load the inventory forecast."));
  }, []);

  if (error) return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;

  return (
    <div>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard label="Active placements" value={placements.length} />
        <MetricCard label="Projected (14 days)" value={count(totals.projected)} />
        <MetricCard label="Booked" value={count(totals.booked)} />
        <MetricCard label="Available" value={count(totals.available)} />
      </div>
      {placements.length === 0 ? (
        <EmptyState title="No active placements" description="The placement inventory is empty right now." />
      ) : (
        <DataTable
          columns={[
            { key: "name", label: "Placement", render: (v: string, row: ForecastPlacement) => (
              <span>
                <span className="font-medium text-neutral-900">{v}</span>
                <span className="block text-xs text-neutral-400">{row.key}</span>
              </span>
            ) },
            { key: "cpm_cents", label: "Rate (CPM)", render: (v: number) => money(v / 100) },
            { key: "projected", label: "Projected", render: (v: number, row: ForecastPlacement) => (row.has_forecast ? count(v) : "Not projected yet") },
            { key: "booked", label: "Booked", render: (v: number, row: ForecastPlacement) => (row.has_forecast ? count(v) : "—") },
            { key: "available", label: "Available", render: (v: number, row: ForecastPlacement) => (row.has_forecast ? count(v) : "—") },
          ]}
          data={placements.map((p) => ({ ...p, id: p.key }))}
        />
      )}
      <p className="mt-4 text-sm text-neutral-500">
        Rates are the live rate card — the same prices serve bills impressions at. Forecasts come
        from the inventory engine's projections; a placement only shows numbers once the engine has
        projected it.
      </p>
    </div>
  );
}

// Programmatic SSP & Exchange (AC5) + Direct Ad Marketplace (U17):
// partners + the org's deals from /api/ads/programmatic, and
// marketplace listings from /api/ads/marketplace. Partner endpoints
// are registered integrations; deals and listings are the commercial
// records tracked against them. Ads v2 classification: the
// programmatic-deals leg is NOT part of the v2 engine — it serves
// pre-v2 (legacy) campaigns only and retires with its tables; the
// Direct Ad Marketplace below is its replacement.

interface Partner {
  id: string;
  name: string;
  protocol: string | null;
  endpoint: string | null;
  status: string;
  revenue_share: number | null;
}
interface Deal {
  id: string;
  partner_name: string;
  campaign_name: string;
  deal_type: string;
  floor_price: number | null;
  status: string;
}
interface Listing {
  id: string;
  title: string;
  description: string | null;
  placement_keys: string[];
  price_model: string;
  floor_price: number | null;
  status: string;
  mine: boolean;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function ProgrammaticView() {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [legacyCampaigns, setLegacyCampaigns] = useState<Array<{ id: string; name: string }>>([]);
  const [placements, setPlacements] = useState<Array<{ key: string; name?: string }>>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dealForm, setDealForm] = useState({ partner_id: "", campaign_id: "", deal_type: "preferred", floor_price: 100 });
  const [listingForm, setListingForm] = useState({ title: "", placement_key: "", floor_price: 100 });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [pRes, mRes] = await Promise.all([fetch("/api/ads/programmatic"), fetch("/api/ads/marketplace")]);
      const p = await pRes.json();
      const m = await mRes.json();
      if (!pRes.ok) throw new Error(p.error ?? "load_failed");
      setPartners(p.partners ?? []);
      setDeals(p.deals ?? []);
      setLegacyCampaigns(p.legacy_campaigns ?? []);
      if ((p.legacy_campaigns ?? [])[0]) {
        setDealForm((f) => (f.campaign_id ? f : { ...f, campaign_id: p.legacy_campaigns[0].id }));
      }
      setListings(m.listings ?? []);
    } catch {
      setError("We couldn't load the exchange data.");
    }
  }, []);

  useEffect(() => {
    load();
    fetch("/api/ads/placements")
      .then((r) => r.json())
      .then((d) => {
        const rows = (d.placements ?? []).filter((x: { active: boolean }) => x.active);
        setPlacements(rows);
        if (rows[0]) setListingForm((f) => ({ ...f, placement_key: rows[0].key }));
      })
      .catch(() => undefined);
  }, [load]);

  const createDeal = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/programmatic", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...dealForm, floor_price: dealForm.floor_price }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "create_failed");
      setNotice("Deal created as a draft.");
      load();
    } catch {
      setError("The deal couldn't be created. Choose a partner and one of your legacy campaigns.");
    } finally {
      setSaving(false);
    }
  };

  const createListing = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/marketplace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: listingForm.title,
          placement_keys: [listingForm.placement_key],
          price_model: "cpm",
          floor_price: listingForm.floor_price,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "create_failed");
      setNotice("Listing created as a draft — activate it to publish the inventory.");
      setListingForm({ ...listingForm, title: "" });
      load();
    } catch {
      setError("The listing couldn't be created.");
    } finally {
      setSaving(false);
    }
  };

  const setListingStatus = async (id: string, status: string) => {
    await fetch("/api/ads/marketplace", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, status }),
    }).catch(() => undefined);
    load();
  };

  const setDealStatus = async (id: string, status: string) => {
    await fetch("/api/ads/programmatic", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, status }),
    }).catch(() => undefined);
    load();
  };

  return (
    <div className="space-y-8">
      {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}

      <section>
        <h2 className="mb-3 text-base font-semibold text-neutral-900">Exchange partners</h2>
        {partners.length === 0 ? (
          <EmptyState
            title="No exchange partners registered"
            description="Partners are the SSPs and exchanges the platform integrates with. None are registered yet — programmatic deals open once a partner is on the platform."
          />
        ) : (
          <DataTable
            columns={[
              { key: "name", label: "Partner", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
              { key: "protocol", label: "Protocol", render: (v: string | null) => v ?? "—" },
              { key: "endpoint", label: "Endpoint", render: (v: string | null) => <span className="text-xs text-neutral-500">{v ?? "—"}</span> },
              { key: "revenue_share", label: "Revenue share", render: (v: number | null) => (v == null ? "—" : `${v}%`) },
              { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
            ]}
            data={partners}
          />
        )}
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold text-neutral-900">Your programmatic deals</h2>
        <p className="mb-4 max-w-3xl text-sm text-neutral-500">
          Programmatic deals are a legacy surface: they bind your pre-v2 campaigns to exchange
          partners. Campaigns created in the current Ad Center sell through the Direct Ad
          Marketplace listings on this page instead.
        </p>
        <div className="mb-4 grid gap-4 rounded-xl border border-neutral-200 bg-white p-5 md:grid-cols-4 md:items-end">
          <FormField label="Partner">
            <select className={inputCls} value={dealForm.partner_id} onChange={(e) => setDealForm({ ...dealForm, partner_id: e.target.value })}>
              <option value="">Choose a partner…</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Campaign (legacy)">
            <select className={inputCls} value={dealForm.campaign_id} onChange={(e) => setDealForm({ ...dealForm, campaign_id: e.target.value })}>
              {legacyCampaigns.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Deal type">
            <select className={inputCls} value={dealForm.deal_type} onChange={(e) => setDealForm({ ...dealForm, deal_type: e.target.value })}>
              <option value="preferred">Preferred deal</option>
              <option value="programmatic_guaranteed">Programmatic guaranteed</option>
              <option value="open_auction">Open auction</option>
              <option value="private_marketplace">Private marketplace</option>
            </select>
          </FormField>
          <Button onClick={createDeal} disabled={saving || !dealForm.partner_id || !dealForm.campaign_id}>
            Create deal
          </Button>
        </div>
        {deals.length === 0 ? (
          <EmptyState title="No deals yet" description="Deals bind one of your legacy campaigns to an exchange partner at a floor price." />
        ) : (
          <DataTable
            columns={[
              { key: "partner_name", label: "Partner", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
              { key: "campaign_name", label: "Campaign" },
              { key: "deal_type", label: "Type", render: (v: string) => v.replace(/_/g, " ") },
              { key: "floor_price", label: "Floor (CPM cents)", render: (v: number | null) => (v == null ? "—" : money(v / 100)) },
              { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
              {
                key: "actions",
                label: "",
                render: (_: unknown, row: Deal) =>
                  row.status !== "active" ? (
                    <button className="text-xs font-medium text-emerald-600 hover:underline" onClick={() => setDealStatus(row.id, "active")}>Activate</button>
                  ) : (
                    <button className="text-xs font-medium text-neutral-500 hover:underline" onClick={() => setDealStatus(row.id, "paused")}>Pause</button>
                  ),
              },
            ]}
            data={deals}
          />
        )}
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold text-neutral-900">Marketplace listings</h2>
        <div className="mb-4 grid gap-4 rounded-xl border border-neutral-200 bg-white p-5 md:grid-cols-4 md:items-end">
          <FormField label="Listing title">
            <input className={inputCls} value={listingForm.title} onChange={(e) => setListingForm({ ...listingForm, title: e.target.value })} placeholder="Shop grid — Memphis" />
          </FormField>
          <FormField label="Placement">
            <select className={inputCls} value={listingForm.placement_key} onChange={(e) => setListingForm({ ...listingForm, placement_key: e.target.value })}>
              {placements.map((p) => (
                <option key={p.key} value={p.key}>{p.name ?? p.key}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Floor price (CPM cents)">
            <input className={inputCls} type="number" min={0} value={listingForm.floor_price} onChange={(e) => setListingForm({ ...listingForm, floor_price: Number(e.target.value) })} />
          </FormField>
          <Button onClick={createListing} disabled={saving || !listingForm.title || !listingForm.placement_key}>
            Publish listing
          </Button>
        </div>
        {listings.length === 0 ? (
          <EmptyState title="No listings on the marketplace" description="Advertisers publish inventory here at a floor price; other accounts can buy against it." />
        ) : (
          <DataTable
            columns={[
              { key: "title", label: "Listing", render: (v: string, row: Listing) => (
                <span>
                  <span className="font-medium text-neutral-900">{v}</span>
                  {row.mine && <span className="ml-2 rounded-full bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700">Yours</span>}
                </span>
              ) },
              { key: "placement_keys", label: "Placements", render: (v: string[]) => (v ?? []).join(", ") },
              { key: "floor_price", label: "Floor", render: (v: number | null) => (v == null ? "—" : `${money(v / 100)} CPM`) },
              { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
              {
                key: "actions",
                label: "",
                render: (_: unknown, row: Listing) =>
                  row.mine ? (
                    row.status !== "active" ? (
                      <button className="text-xs font-medium text-emerald-600 hover:underline" onClick={() => setListingStatus(row.id, "active")}>Activate</button>
                    ) : (
                      <button className="text-xs font-medium text-neutral-500 hover:underline" onClick={() => setListingStatus(row.id, "paused")}>Pause</button>
                    )
                  ) : (
                    <span className="text-xs text-neutral-400">Listed by another account</span>
                  ),
              },
            ]}
            data={listings}
          />
        )}
      </section>
    </div>
  );
}
