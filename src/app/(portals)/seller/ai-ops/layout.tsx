"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import { Bot, FileWarning, Activity } from "lucide-react"

const TABS = [
  { id: "disclosures", label: "Disclosures", href: "/seller/ai-ops/disclosures", icon: FileWarning },
  { id: "agent-registry", label: "Agent Registry", href: "/seller/ai-ops/agent-registry", icon: Bot },
  { id: "usage", label: "Usage", href: "/seller/ai-ops/usage", icon: Activity },
]

export default function AiOpsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="AI Ops"
      description="The AI that touches your store: what must be disclosed, which agents exist, and what you've used."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
