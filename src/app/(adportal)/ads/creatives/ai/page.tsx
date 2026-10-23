"use client";

import { PageHeader } from "@/components/ads/ui";
import { AiStudio } from "@/components/ads/ai-studio";

// AI-Powered Creative Generation (Z5) — gateway-drafted variants,
// saved only when you choose one.
export default function AiCreativePage() {
  return (
    <div>
      <PageHeader
        title="AI Creative Generation"
        description="Describe the ad; the platform's AI drafts headline, body, and CTA variants you can save to the library."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Creatives", href: "/ads/creatives" },
          { label: "AI Generation" },
        ]}
      />
      <AiStudio />
    </div>
  );
}
