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
    if (!sellerId) return null;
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
    return seller ? { sellerId, seller } : null;
  });
  if (!found) return { ok: false, reason: "no-seller" };
  return { ok: true, ctx: { email, tenant, sellerId: found.sellerId, seller: found.seller } };
}

/** Standard error body for seller routes that require a linked seller. */
export function sellerContextError(reason: "unauthenticated" | "no-seller") {
  return reason === "unauthenticated"
    ? { error: "Not authenticated", status: 401 as const }
    : { error: "Seller not found", status: 404 as const };
}
