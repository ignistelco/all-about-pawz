// Seller Success Hub playbooks — Tree A: /seller/success/[playbook].
// The named programs are the platform's designed set (the same eleven
// the Success Hub has always listed). Each playbook maps to the live
// surface and data that operates it, so the playbook page can show
// the seller's real standing in the program, not just advice.

export type PlaybookKind =
  | "wfs"
  | "restock-wfs"
  | "restock-sf"
  | "favorites"
  | "match-price"
  | "buy-box"
  | "autoprice"
  | "sem"
  | "genai"
  | "flash-deals"
  | "reviews"

export interface Playbook {
  id: string
  name: string
  desc: string
  kind: PlaybookKind
  href: string
  hrefLabel: string
}

export const PLAYBOOKS: Playbook[] = [
  {
    id: "fulfill-with-pawz",
    name: "Fulfill with Pawz",
    desc: "Let Pawz handle storage, packing, and shipping for faster delivery and better buy-box placement.",
    kind: "wfs",
    href: "/seller/inventory/wfs-inbound",
    hrefLabel: "Open WFS inbound",
  },
  {
    id: "restock-wfs",
    name: "Restock WFS",
    desc: "Keep Pawz fulfillment centers stocked so your offers stay eligible for fast-shipping badges.",
    kind: "restock-wfs",
    href: "/seller/inventory/replenishment",
    hrefLabel: "Open replenishment",
  },
  {
    id: "restock-seller-fulfilled",
    name: "Restock Seller-Fulfilled",
    desc: "Replenish your own inventory before stock runs out to avoid lost sales and ranking drops.",
    kind: "restock-sf",
    href: "/seller/inventory/low-stock",
    hrefLabel: "Open low stock",
  },
  {
    id: "customer-favorites",
    name: "Customer Favorites",
    desc: "Highlight top-rated products to buyers browsing bestsellers and curated collections.",
    kind: "favorites",
    href: "/seller/analytics/success-hub/customer-favorites",
    hrefLabel: "Open Customer Favorites",
  },
  {
    id: "match-price",
    name: "Match Price",
    desc: "Stay competitive by aligning your prices with the lowest competing offers on shared listings.",
    kind: "match-price",
    href: "/seller/pricing/buy-box",
    hrefLabel: "Open Buy Box",
  },
  {
    id: "match-buy-box",
    name: "Match Buy Box",
    desc: "Position your offers to win the buy box with competitive pricing, fast shipping, and strong seller metrics.",
    kind: "buy-box",
    href: "/seller/pricing/buy-box",
    hrefLabel: "Open Buy Box",
  },
  {
    id: "AutoPrice",
    name: "AutoPrice",
    desc: "Automatically adjust prices within guardrails you set to stay competitive around the clock.",
    kind: "autoprice",
    href: "/seller/pricing/autoprice",
    hrefLabel: "Open AutoPrice",
  },
  {
    id: "sem",
    name: "Sponsored Placement (SEM)",
    desc: "Promote your products in search results and on product pages with sponsored placements.",
    kind: "sem",
    href: "/seller/advertising/business",
    hrefLabel: "Open Advertising",
  },
  {
    id: "genai-edit",
    name: "GenAI Listing Editor",
    desc: "Use AI-assisted tools to improve titles, descriptions, and imagery across your catalog.",
    kind: "genai",
    href: "/seller/ai-ops/usage",
    hrefLabel: "Open AI usage",
  },
  {
    id: "flash-deals",
    name: "Flash Deals",
    desc: "Run time-limited discounts that get featured placement during promotional events.",
    kind: "flash-deals",
    href: "/seller/promotions/flash-deals",
    hrefLabel: "Open Flash Deals",
  },
  {
    id: "review-incentives",
    name: "Review Incentives",
    desc: "Encourage authentic buyer reviews with post-purchase follow-up programs that stay within policy.",
    kind: "reviews",
    href: "/seller/analytics/success-hub/review-incentives",
    hrefLabel: "Open Review Incentives",
  },
]

export function getPlaybook(id: string): Playbook | undefined {
  return PLAYBOOKS.find((p) => p.id === id)
}
