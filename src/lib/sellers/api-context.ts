// ---------------------------------------------------------------------------
// sellers/api-context.ts — shared session → seller resolution for the
// /api/seller/* routes.
//
// Every seller API is scoped the same way (established by the returns /
// shipping / support routes): the session cookie resolves to an email via
// verifySessionToken, and the seller is the public.sellers row whose email
// matches under the active tenant. A seller only ever sees their OWN rows —
// client-supplied seller ids are never trusted. This helper is that pattern
// in one place so new seller routes can't drift from it.
// ---------------------------------------------------------------------------

import { withPg, TENANT_ID } from "@/lib/crm/enterprise";
import {
  authedEmail,
  authedSeller,
  sellerScopedRows,
} from "@/app/api/seller/returns/route";

/**
 * sellerScopedRows (returns route) answers { exists, rows }; seller routes
 * here only need the rows — the tables they read are known to exist in the
 * designed schema, and an absent table reads as an honest empty list.
 */
export async function scopedRows(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  c: any,
  table: string,
  sellerId: string,
  orderBy?: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any[]> {
  const res = await sellerScopedRows(c, table, sellerId, orderBy);
  return res.rows;
}

export interface SellerContext {
  email: string;
  tenant: string;
  sellerId: string;
  seller: Record<string, unknown>;
  /** How this session reaches the seller: the owner personally, or a
   * team member (seller_users, status 'active') acting in the owner's
   * store with a role from src/lib/sellers/team.ts. */
  access:
    | { kind: "owner" }
    | { kind: "team"; role: string; sellerUserId: string };
}

/**
 * Resolve the signed-in seller. Returns null when there is no session;
 * returns { sellerId: "" } shape via `missing: true` when the session is
 * valid but no sellers row matches (an applicant who hasn't been created
 * as a seller yet, or a staff account) — routes decide how to answer.
 */
export async function sellerContext(): Promise<
  | { ok: true; ctx: SellerContext }
  | { ok: false; reason: "unauthenticated" | "no-seller" }
> {
  const email = await authedEmail();
  if (!email) return { ok: false, reason: "unauthenticated" };
  const tenant = TENANT_ID();
  const found = await withPg(async (c) => {
    const sellerId = await authedSeller(c, tenant, email);
    if (sellerId) {
      const { rows } = await c.query(
        `SELECT id, tenant_id, seller_type, legal_name, display_name, slug,
                email, phone, website, tax_id_last4, commission_rate, status,
                approved_at, created_at, updated_at
           FROM public.sellers
          WHERE id = $1::uuid AND tenant_id = $2
          LIMIT 1`,
        [sellerId, tenant],
      );
      const seller = rows[0] as Record<string, unknown> | undefined;
      return seller
        ? { sellerId, seller, access: { kind: "owner" } as const }
        : null;
    }
    // Team membership: an ACTIVE seller_users row for this email grants
    // scoped access to that owner's store, with the row's role.
    const team = await c.query(
      `SELECT id, seller_id, role FROM public.seller_users
        WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) AND status = 'active'
        ORDER BY created_at ASC
        LIMIT 1`,
      [tenant, email],
    );
    const membership = team.rows[0] as
      | { id: string; seller_id: string; role: string }
      | undefined;
    if (!membership) return null;
    const { rows } = await c.query(
      `SELECT id, tenant_id, seller_type, legal_name, display_name, slug,
              email, phone, website, tax_id_last4, commission_rate, status,
              approved_at, created_at, updated_at
         FROM public.sellers
        WHERE id = $1::uuid AND tenant_id = $2
        LIMIT 1`,
      [membership.seller_id, tenant],
    );
    const seller = rows[0] as Record<string, unknown> | undefined;
    if (!seller) return null;
    return {
      sellerId: membership.seller_id,
      seller,
      access: {
        kind: "team",
        role: membership.role,
        sellerUserId: membership.id,
      } as const,
    };
  });
  if (!found) return { ok: false, reason: "no-seller" };
  return {
    ok: true,
    ctx: {
      email,
      tenant,
      sellerId: found.sellerId,
      seller: found.seller,
      access: found.access,
    },
  };
}

/**
 * Section guard for /api/seller routes: owners pass; team members pass
 * only when their role (src/lib/sellers/team.ts) opens the section.
 * Returns a 403 NextResponse to return early, or null to proceed.
 * Usage: const denied = await sellerSectionGuard("payments");
 *        if (denied) return denied;
 */
export async function sellerSectionGuard(
  section: import("@/lib/types").DawgNavSection,
): Promise<import("next/server").NextResponse | null> {
  const { NextResponse } = await import("next/server");
  const res = await sellerContext();
  if (!res.ok) {
    const err = sellerContextError(res.reason);
    return NextResponse.json({ error: err.error }, { status: err.status });
  }
  if (res.ctx.access.kind === "owner") return null;
  const { roleAllowsSection, TEAM_ROLE_LABELS, isTeamRole } = await import(
    "@/lib/sellers/team"
  );
  if (roleAllowsSection(res.ctx.access.role, section)) return null;
  const label = isTeamRole(res.ctx.access.role)
    ? TEAM_ROLE_LABELS[res.ctx.access.role]
    : res.ctx.access.role;
  return NextResponse.json(
    {
      error: `Your team role (${label}) doesn't include this section. Ask your store owner if you need access.`,
      code: "role_section_denied",
      section,
      role: res.ctx.access.role,
    },
    { status: 403 },
  );
}

/** Standard error body for seller routes that require a linked seller. */
export function sellerContextError(reason: "unauthenticated" | "no-seller") {
  return reason === "unauthenticated"
    ? { error: "Not authenticated", status: 401 as const }
    : { error: "Seller not found", status: 404 as const };
}
