"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeader, DataTable, EmptyState, Button } from "@/components/ads/ui";

// Audiences (Z1) — the account's saved audiences from ad_audiences,
// each carrying the targeting the serve pipe reads when a campaign
// selects it. Before BL-5 this page rendered four invented audiences
// ("Past Purchasers", "Broad US 18-55"...) and no audience row could
// ever exist.

interface Audience {
  id: string;
  name: string;
  targeting: Record<string, any> | null;
  created_at: string;
}

function targetingSummary(t: Record<string, any> | null): string {
  if (!t) return "—";
  const parts: string[] = [];
  if (Array.isArray(t.locations) && t.locations.length) parts.push(t.locations.join(", "));
  if (Array.isArray(t.devices) && t.devices.length) parts.push(t.devices.join(", "));
  if (Array.isArray(t.languages) && t.languages.length) parts.push(t.languages.join(", "));
  if (t.age_range) parts.push(String(t.age_range));
  if (t.gender) parts.push(String(t.gender));
  return parts.length ? parts.join(" · ") : "No targeting — matches everyone";
}

export default function AudiencesPage() {
  const [audiences, setAudiences] = useState<Audience[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/ads/audiences");
        if (!res.ok) throw new Error("load_failed");
        const data = await res.json();
        setAudiences(data.audiences ?? []);
      } catch {
        setError("We couldn't load your audiences — check your connection and refresh.");
      }
    })();
  }, []);

  return (
    <div>
      <PageHeader
        title="Audiences"
        description="Saved targeting sets, reusable across campaigns."
        actions={<Link href="/ads/audiences/create"><Button>Create Audience</Button></Link>}
      />

      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {audiences.length === 0 ? (
        <EmptyState
          title="No audiences yet"
          description="Create a saved audience to reuse the same targeting across campaigns — campaigns pick it up at creation."
          action={<Link href="/ads/audiences/create" className="text-sm font-medium text-neutral-900 underline">Create your first audience</Link>}
        />
      ) : (
        <DataTable
          columns={[
            { key: "name", label: "Audience", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
            { key: "targetingSummary", label: "Targeting" },
            {
              key: "created_at", label: "Created",
              render: (v: string) =>
                new Date(v).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
            },
          ]}
          data={audiences.map((a) => ({
            id: a.id,
            name: a.name,
            targetingSummary: targetingSummary(a.targeting),
            created_at: a.created_at,
          }))}
        />
      )}
    </div>
  );
}
