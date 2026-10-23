"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, Button, FormField, StatusBadge } from "@/components/ads/ui";
import { count } from "@/components/ads/ads-data";

// Catalog Manager (AC1/AC2) — the account's catalog sources over
// ad_catalog_feeds. Onboarding offers the three setup methods the tree
// names: add products manually, connect a hosted feed, or connect a
// Shopify store. Each becomes a real feed row with its own sync
// record (status, item count, last sync).

interface Feed {
  id: string;
  name: string;
  source: string;
  status: string;
  item_count: number;
  last_sync_at: string | null;
  settings: Record<string, unknown>;
  created_at: string;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

const SOURCE_LABELS: Record<string, string> = {
  manual: "Manually added products",
  feed_url: "Hosted product feed",
  shopify: "Shopify store",
};

export function CatalogFeedsManager() {
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ name: "", source: "manual", feed_url: "", store_domain: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/catalog-feeds");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      setFeeds(data.feeds ?? []);
    } catch {
      setError("We couldn't load your catalogs.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const settings: Record<string, unknown> = {};
      if (form.source === "feed_url") settings.feed_url = form.feed_url;
      if (form.source === "shopify") settings.store_domain = form.store_domain;
      const res = await fetch("/api/ads/catalog-feeds", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: form.name, source: form.source, settings }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "create_failed");
      setNotice("Catalog created as a draft. Activate it when the source is ready to sync.");
      setForm({ name: "", source: "manual", feed_url: "", store_domain: "" });
      load();
    } catch {
      setError(
        form.source === "feed_url"
          ? "The catalog couldn't be created — a feed URL is required for the hosted-feed method."
          : form.source === "shopify"
            ? "The catalog couldn't be created — a store domain is required for the Shopify method."
            : "The catalog couldn't be created.",
      );
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (id: string, status: string) => {
    await fetch("/api/ads/catalog-feeds", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, status }),
    }).catch(() => undefined);
    load();
  };

  const remove = async (id: string) => {
    await fetch(`/api/ads/catalog-feeds?id=${id}`, { method: "DELETE" }).catch(() => undefined);
    load();
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-4 text-base font-semibold text-neutral-900">Add a catalog</h2>
          <div className="space-y-4">
            <FormField label="Catalog name">
              <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Grooming products" />
            </FormField>
            <FormField label="Setup method">
              <select className={inputCls} value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>
                {Object.entries(SOURCE_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </FormField>
            {form.source === "feed_url" && (
              <FormField label="Feed URL" description="A hosted CSV/TSV product feed the platform can poll.">
                <input className={inputCls} value={form.feed_url} onChange={(e) => setForm({ ...form, feed_url: e.target.value })} placeholder="https://…/products.csv" />
              </FormField>
            )}
            {form.source === "shopify" && (
              <FormField label="Store domain" description="Your Shopify store domain; product data syncs from the store.">
                <input className={inputCls} value={form.store_domain} onChange={(e) => setForm({ ...form, store_domain: e.target.value })} placeholder="your-store.myshopify.com" />
              </FormField>
            )}
            {form.source === "manual" && (
              <p className="text-sm text-neutral-500">
                Manual catalogs take products one at a time from the catalog products page after the
                catalog exists.
              </p>
            )}
            <Button onClick={create} disabled={saving || !form.name}>
              {saving ? "Creating…" : "Create catalog"}
            </Button>
          </div>
        </div>
        <div>
          {feeds.length === 0 ? (
            <EmptyState
              title="No catalogs yet"
              description="Catalog ads draw products from a catalog. Create one with any of the three setup methods."
            />
          ) : (
            <DataTable
              columns={[
                { key: "name", label: "Catalog", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
                { key: "source", label: "Method", render: (v: string) => SOURCE_LABELS[v] ?? v },
                { key: "item_count", label: "Items", render: (v: number) => count(v) },
                { key: "last_sync_at", label: "Last sync", render: (v: string | null) => (v ? new Date(v).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "Never") },
                { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
                {
                  key: "actions",
                  label: "",
                  render: (_: unknown, row: Feed) => (
                    <span className="flex gap-2">
                      {row.status !== "active" ? (
                        <button className="text-xs font-medium text-emerald-600 hover:underline" onClick={() => setStatus(row.id, "active")}>Activate</button>
                      ) : (
                        <button className="text-xs font-medium text-neutral-500 hover:underline" onClick={() => setStatus(row.id, "paused")}>Pause</button>
                      )}
                      <button className="text-xs font-medium text-red-500 hover:underline" onClick={() => remove(row.id)}>Delete</button>
                    </span>
                  ),
                },
              ]}
              data={feeds}
            />
          )}
        </div>
      </div>
    </div>
  );
}
