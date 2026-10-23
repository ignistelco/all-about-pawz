"use client";

import { CampaignActionPage } from "@/components/ads/campaign-action";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <CampaignActionPage params={params} action="duplicate" />;
}
