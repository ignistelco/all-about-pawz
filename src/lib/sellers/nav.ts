// ---------------------------------------------------------------------------
// sellers/nav.ts — the seller portal's navigation model.
//
// The seller SHELL is generated from the database (GET /api/seller/shell):
// the seller's own record status drives ACCESS, per the platform
// onboarding model — an applicant has no marketplace access until the
// platform activates them; activation opens the full seller center;
// suspension narrows access to governance + account + communication so
// the seller can see and answer their record; a closed account keeps
// account + support only. Capability grants layer on top: Advertising
// opens only when seller_capabilities.can_advertise is set.
//
// NAVIGATION DOCTRINE (Sunny's standing rule, applied 2026-10-15): the
// canonical tree IS the navigation — every section RENDERS for every
// seller, and access is expressed as a LOCK with a plain-language
// reason, never by hiding the node. sellerVisibleSections below remains
// the ACCESS rule (what actually opens); sellerLockedSections derives
// the locks the sidebar renders from it.
//
// Section ids are DawgNavSection ids (the shared sidebar union); hrefs are
// the section roots inside /seller.
// ---------------------------------------------------------------------------

import type { DawgNavSection } from "@/lib/types";
import { roleAllowsSection, isTeamRole, TEAM_ROLE_LABELS } from "@/lib/sellers/team";

export interface SellerShellData {
  /** Team access: present when the session reaches the store through
   * seller_users (or is the owner). role drives section locks for
   * non-owner members — see src/lib/sellers/team.ts. */
  team?: { role: string; isOwner: boolean } | null;
  seller: {
    id: string;
    display_name?: string | null;
    legal_name?: string | null;
    slug?: string | null;
    email?: string | null;
    status?: string | null;
    seller_type?: string | null;
  } | null;
  onboarding: { step: string; status: string }[];
  capabilities: {
    is_pro?: boolean;
    pro_tier?: string | null;
    can_advertise?: boolean;
    can_bulk_import?: boolean;
    status?: string | null;
  } | null;
  counts: {
    openViolations: number;
    pendingAppeals: number;
    unreadNotifications: number;
    listings: number;
    orders: number;
  } | null;
}

/** Section id → route the sidebar navigates to. Hrefs follow Tree A —
 * the seller application's own map (products, settings, messages,
 * reports, advertising as first-class sections). */
export const SELLER_SECTION_HREFS: Partial<Record<DawgNavSection, string>> = {
  dashboard: "/seller/dashboard",
  onboarding: "/seller/onboarding/wizard",
  catalog: "/seller/products",
  inventory: "/seller/inventory/overview",
  orders: "/seller/orders/inbox",
  customers: "/seller/customers",
  returns: "/seller/returns/overview",
  shipping: "/seller/shipping/templates",
  payments: "/seller/payments/overview",
  tax: "/seller/tax/identity",
  pricing: "/seller/pricing/overview",
  promotions: "/seller/promotions/pricing",
  live: "/seller/live",
  social: "/seller/social",
  advertising: "/seller/advertising",
  analytics: "/seller/analytics/sales",
  performance: "/seller/performance/overview",
  reports: "/seller/reports",
  governance: "/seller/governance/violations",
  brands: "/seller/brands/registry",
  "ai-ops": "/seller/ai-ops/disclosures",
  communication: "/seller/messages/inbox",
  success: "/seller/success",
  account: "/seller/settings/profile",
  profile: "/seller/settings/profile",
  docs: "/seller/docs",
  settings: "/seller/settings/profile",
};

/** Every section the full (approved) seller center exposes, in nav order. */
export const SELLER_ALL_SECTIONS: DawgNavSection[] = [
  "dashboard",
  "catalog",
  "inventory",
  "orders",
  "customers",
  "returns",
  "shipping",
  "payments",
  "tax",
  "pricing",
  "promotions",
  "social",
  "advertising",
  "live",
  "analytics",
  "performance",
  "reports",
  "governance",
  "brands",
  "ai-ops",
  "communication",
  "success",
  "account",
  "docs",
];

/** Every section the sidebar RENDERS, in nav order — the full seller
 * tree (SELLER_ALL_SECTIONS plus onboarding, which an approved seller
 * keeps visible as their record of the application). Access is a lock
 * (sellerLockedSections), never a missing row. */
export const SELLER_NAV_SECTIONS: DawgNavSection[] = [
  "dashboard",
  "onboarding",
  ...SELLER_ALL_SECTIONS.filter((s) => s !== "dashboard"),
];

/**
 * The access rule, from the seller's resolved state:
 *  - no sellers row yet → onboarding + communication + account + docs
 *    (the shell exists so they can finish applying and reach support)
 *  - applied → onboarding, dashboard (status + checklist only),
 *    communication, account, docs — NO marketplace access
 *  - approved → the full seller center (advertising still capability-gated)
 *  - suspended → dashboard, governance, communication, account, docs
 *  - closed → account, communication, docs
 */
export function sellerVisibleSections(shell: SellerShellData | null): DawgNavSection[] {
  if (!shell || !shell.seller) {
    return ["onboarding", "communication", "account", "docs"];
  }
  const statusSections = sellerStatusSections(shell);
  // Team members: the status rule opens the store, their ROLE narrows it.
  if (shell.team && !shell.team.isOwner) {
    return statusSections.filter((s) => roleAllowsSection(shell.team!.role, s));
  }
  return statusSections;
}

function sellerStatusSections(shell: SellerShellData): DawgNavSection[] {
  const status = String(shell.seller?.status || "applied").toLowerCase();
  switch (status) {
    case "approved": {
      const sections: DawgNavSection[] = SELLER_ALL_SECTIONS.filter(
        (s) => s !== "advertising",
      );
      if (shell.capabilities?.can_advertise) {
        const idx = sections.indexOf("promotions");
        sections.splice(idx >= 0 ? idx + 1 : sections.length, 0, "advertising");
      }
      return sections;
    }
    case "suspended":
      return ["dashboard", "governance", "communication", "account", "docs"];
    case "closed":
      return ["account", "communication", "docs"];
    case "applied":
    default:
      return ["dashboard", "onboarding", "communication", "account", "docs"];
  }
}

/**
 * The locks the sidebar renders: every rendered section the access rule
 * does NOT open, with the plain-language reason the seller reads. The
 * reason names the state the seller is actually in — an applicant is
 * told approval unlocks the marketplace, a suspended seller is told why
 * the narrowing happened, and the one capability lock (advertising)
 * names the grant that opens it.
 */
export function sellerLockedSections(
  shell: SellerShellData | null,
): Partial<Record<DawgNavSection, string>> {
  const open = new Set(sellerVisibleSections(shell));
  const status = String(shell?.seller?.status || "").toLowerCase();
  const reasonFor = (section: DawgNavSection): string => {
    if (shell?.team && !shell.team.isOwner && !roleAllowsSection(shell.team.role, section)) {
      const label = isTeamRole(shell.team.role) ? TEAM_ROLE_LABELS[shell.team.role] : shell.team.role;
      return `Your team role (${label}) doesn't include this section — ask your store owner if you need it.`;
    }
    if (status === "approved" && section === "advertising") {
      return "Advertising opens when you activate your free advertiser account in the Ad Center — it takes a minute and needs no approval.";
    }
    if (status === "suspended") {
      return "Unavailable while your account is suspended. Governance, Messages, and Account stay open so you can answer your record.";
    }
    if (status === "closed") {
      return "Your seller account is closed.";
    }
    return "Opens once your seller application is approved.";
  };
  const locks: Partial<Record<DawgNavSection, string>> = {};
  for (const section of SELLER_NAV_SECTIONS) {
    if (!open.has(section)) locks[section] = reasonFor(section);
  }
  return locks;
}

/**
 * Seller TYPE availability (Sunny's ruling, 2026-10-14): there is a
 * seller, and then there are seller TYPES — manufacturer_brand,
 * supplier, reseller, drop_shipper (Tree A's four; "marketplace" names
 * the platform model, never a type). Type drives module availability:
 *
 *   module        manufacturer  supplier  reseller  drop_shipper
 *   api_access        ✓           ✓         —          —
 *   csv_import        ✓           ✓         ✓          ✓
 *   (every other Tree A module: all four types — his text names no
 *    other restriction, and silence means available, never invented)
 *
 * The pairing: manufacturers and suppliers integrate through the API;
 * resellers and drop shippers manage their catalog by CSV upload (the
 * portal bulk import). CSV stays open to every type — his text assigns
 * it as the reseller/drop-shipper path, it does not withdraw it from
 * manufacturers/suppliers — and it remains separately gated by the
 * can_bulk_import capability grant (an onboarding seller imports as
 * part of onboarding; see /api/seller/imports). API access is the
 * differentiator, and it is enforced at the ROUTE level
 * (/api/seller/api-access refuses other types), not only in nav.
 */
export const SELLER_TYPE_MODULE_RULES: Record<string, readonly string[] | "all"> = {
  api_access: ["manufacturer_brand", "supplier"],
  csv_import: "all",
};

export function sellerTypeAllowsModule(
  sellerType: string | null | undefined,
  module: string,
): boolean {
  const rule = SELLER_TYPE_MODULE_RULES[module];
  if (!rule || rule === "all") return true;
  return rule.includes(String(sellerType || "").toLowerCase());
}

/** Sidebar badges from live counts (violations awaiting the seller,
 * unread platform notifications). Zero counts render no badge. */
export function sellerSectionBadges(
  shell: SellerShellData | null,
): Partial<Record<DawgNavSection, string>> {
  const badges: Partial<Record<DawgNavSection, string>> = {};
  if (!shell?.counts) return badges;
  if (shell.counts.openViolations > 0) {
    badges.governance = String(shell.counts.openViolations);
  }
  if (shell.counts.unreadNotifications > 0) {
    badges.communication = String(shell.counts.unreadNotifications);
  }
  return badges;
}

/** Onboarding completion from the seller's real step state. */
export function onboardingProgress(shell: SellerShellData | null, totalSteps: number) {
  const done = new Set(
    (shell?.onboarding || [])
      .filter((s) => s.status === "completed")
      .map((s) => s.step),
  );
  return { completedSteps: done, completedCount: done.size, totalSteps };
}
