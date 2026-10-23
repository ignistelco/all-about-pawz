"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ads/ui";
import {
  deleteCampaign, duplicateCampaign, fetchCampaignDetail, patchCampaign,
} from "@/components/ads/ads-data";

// Shared body for the campaign action pages (pause / resume / delete /
// duplicate). Each was an empty shell — a heading and no action at all.
// Now each loads the real campaign, confirms against its real name and
// status, runs the lifecycle API, and returns to the campaign list.

export type CampaignAction = "pause" | "resume" | "delete" | "duplicate";

const COPY: Record<CampaignAction, { title: string; blurb: string; confirm: string; danger?: boolean }> = {
  pause: {
    title: "Pause Campaign",
    blurb: "Pause delivery for this campaign. It stops serving immediately; its data and settings are kept.",
    confirm: "Pause campaign",
  },
  resume: {
    title: "Resume Campaign",
    blurb: "Resume delivery for this campaign. It starts serving again on its placements right away.",
    confirm: "Resume campaign",
  },
  delete: {
    title: "Delete Campaign",
    blurb: "Permanently delete this campaign, its ad groups, creatives, and delivery history. Billing records already charged are kept. This cannot be undone.",
    confirm: "Delete permanently",
    danger: true,
  },
  duplicate: {
    title: "Duplicate Campaign",
    blurb: "Create a copy of this campaign — groups, creatives, targeting, and caps included — as a new draft with spend reset.",
    confirm: "Duplicate campaign",
  },
};

export function CampaignActionPage({
  params,
  action,
}: {
  params: Promise<{ id: string }>;
  action: CampaignAction;
}) {
  const { id } = use(params);
  const router = useRouter();
  const copy = COPY[action];
  const [name, setName] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchCampaignDetail(id)
      .then((d) => {
        setName(d.campaign.name);
        setStatus(d.campaign.status);
      })
      .catch(() => setError("This campaign couldn't be loaded — it may have been deleted, or it belongs to another account."));
  }, [id]);

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      if (action === "pause") await patchCampaign(id, { status: "paused" });
      else if (action === "resume") await patchCampaign(id, { status: "active" });
      else if (action === "delete") await deleteCampaign(id);
      else if (action === "duplicate") {
        const newId = await duplicateCampaign(id);
        router.push(`/ads/campaigns/${newId}`);
        return;
      }
      router.push("/ads/campaigns");
    } catch {
      setError("That action didn't go through — try again.");
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-900">{copy.title}</h1>
        <p className="mt-1 text-sm text-neutral-500">{copy.blurb}</p>
      </div>
      <div className="max-w-xl rounded-xl border border-neutral-100 bg-white p-6">
        {name ? (
          <p className="text-sm text-neutral-700">
            Campaign: <span className="font-medium text-neutral-900">{name}</span>
            <span className="text-neutral-400"> · currently {status}</span>
          </p>
        ) : (
          !error && <p className="text-sm text-neutral-400">Loading campaign…</p>
        )}
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="mt-6 flex justify-end gap-3">
          <Link href={`/ads/campaigns/${id}`}>
            <Button variant="secondary">Cancel</Button>
          </Link>
          <Button
            onClick={run}
            disabled={busy || !name}
            className={copy.danger ? "bg-red-600 hover:bg-red-500" : ""}
          >
            {busy ? "Working…" : copy.confirm}
          </Button>
        </div>
      </div>
    </div>
  );
}
