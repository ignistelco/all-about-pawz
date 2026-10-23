"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { DataTable, EmptyState, Button } from "@/components/ads/ui";
import { fetchCampaigns, patchCampaign, deleteCampaign, money, OBJECTIVE_LABELS, type CampaignRow } from "@/components/ads/ads-data";

// Release Pipeline / Pre-Release Campaigns (O3/P3) — the account's
// draft campaigns as a pipeline: what stage each pre-release campaign
// is at (needs a creative, needs an ad group, ready to launch) from
// the real campaigns list, with launch/delete actions through the
// campaigns API. Before this surface the drafts page listed invented
// rows.

function stage(c: CampaignRow): string {
  if ((c.creative_count ?? 0) === 0) return "Needs a creative";
  if ((c.group_count ?? 0) === 0) return "Needs an ad group";
  return "Ready to launch";
}

export function DraftsView() {
  const [drafts, setDrafts] = useState<CampaignRow[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const rows = await fetchCampaigns();
      setDrafts(rows.filter((c) => c.status === "draft"));
    } catch {
      setError("We couldn't load your draft campaigns.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const launch = async (id: string) => {
    setBusy(id);
    try {
      await patchCampaign(id, { status: "active" });
      setNotice("Campaign launched — it is now eligible to serve.");
      load();
    } catch {
      setError("The campaign couldn't be launched.");
    } finally {
      setBusy("");
    }
  };

  const remove = async (id: string) => {
    setBusy(id);
    try {
      await deleteCampaign(id);
      setNotice("Draft deleted.");
      load();
    } catch {
      setError("The draft couldn't be deleted.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      {drafts.length === 0 ? (
        <EmptyState
          title="No campaigns in pre-release"
          description="Campaigns you save as drafts wait here until they are ready to launch."
          action={{ label: "Create a campaign", href: "/ads/campaigns/create" }}
        />
      ) : (
        <DataTable
          columns={[
            { key: "name", label: "Campaign", render: (v: string, row: CampaignRow) => (
              <Link href={`/ads/campaigns/${row.id}`} className="font-medium text-neutral-900 hover:underline">{v}</Link>
            ) },
            { key: "objective", label: "Objective", render: (v: string) => OBJECTIVE_LABELS[v] ?? v },
            { key: "daily_budget", label: "Daily budget", render: (v: number | null) => (v ? money(v) : "—") },
            { key: "stage", label: "Pipeline stage", render: (_: unknown, row: CampaignRow) => stage(row) },
            { key: "created_at", label: "Created", render: (v: string) => new Date(v).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) },
            {
              key: "actions",
              label: "",
              render: (_: unknown, row: CampaignRow) => (
                <span className="flex gap-2">
                  <button
                    className="text-xs font-medium text-emerald-600 hover:underline disabled:opacity-50"
                    disabled={busy === row.id || stage(row) !== "Ready to launch"}
                    onClick={() => launch(row.id)}
                  >
                    Launch
                  </button>
                  <button className="text-xs font-medium text-red-500 hover:underline" disabled={busy === row.id} onClick={() => remove(row.id)}>
                    Delete
                  </button>
                </span>
              ),
            },
          ]}
          data={drafts}
        />
      )}
      <div className="mt-4">
        <Link href="/ads/campaigns">
          <Button variant="secondary">All campaigns</Button>
        </Link>
      </div>
    </div>
  );
}
