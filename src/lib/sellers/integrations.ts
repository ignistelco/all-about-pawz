// ---------------------------------------------------------------------------
// sellers/integrations.ts — shared gate + helpers for the §16 integration
// routes (/api/seller/integrations/*).
//
// Standing ruling (Sunny, 2026-10-14, enforced in /api/seller/api-access):
// API access is a seller-TYPE entitlement — manufacturer_brand and
// supplier sellers integrate; reseller and drop_shipper sellers use CSV.
// Every integrations route applies the identical gate and the identical
// 403 body, so no sub-surface can drift into a weaker check. Platform-
// issued keys only: there is deliberately NO self-serve key issuance.
//
// ONE NAMED EXCEPTION (2026-10-25): the data-processing route
// (/api/seller/integrations/data-processing) is a legal-compliance
// surface, not an integration feature — every seller who fulfils an
// order handles buyer personal data and owes the platform a data
// processing declaration + DPA acceptance, whatever their type. It
// happens to live under Settings → API Access in the IA, but the
// type entitlement governs API integration, not legal duties. That
// route therefore gates on the seller session alone
// (requireSellerSession below). Every other integrations route keeps
// requireApiAccess unchanged.
// ---------------------------------------------------------------------------

import { NextResponse } from "next/server";
import { sellerContext, sellerContextError, type SellerContext } from "@/lib/sellers/api-context";
import { sellerTypeAllowsModule } from "@/lib/sellers/nav";

/** Platform webhook event list. Aligned with the seller domain events the
 *  platform actually produces for a seller: order lifecycle (orders API),
 *  returns, payouts (payments), and listing review outcomes (governance). */
export const WEBHOOK_EVENTS = [
  "order.created",
  "order.shipped",
  "order.cancelled",
  "return.requested",
  "payout.sent",
  "listing.approved",
  "listing.suppressed",
] as const;

export const PROVIDER_TYPES = ["shipping", "accounting", "erp", "marketing", "other"] as const;

export const DATA_CATEGORIES = [
  "customer contact details",
  "order details",
  "pet information",
  "payment references",
] as const;

/** 42P01 = undefined_table: the integrations migrations (20261105 /
 *  20261106) have not been applied yet — answer honestly, never fake. */
export function isMissingTable(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  const msg = e instanceof Error ? e.message : String(e);
  return code === "42P01" || /relation .* does not exist/i.test(msg);
}

export function missingStore(migration: string) {
  return NextResponse.json(
    {
      error: `This integration store is not available yet — migration ${migration} has not been applied to the database.`,
      code: "integrations_store_missing",
    },
    { status: 503 },
  );
}

export type GateResult =
  | { ok: true; ctx: SellerContext }
  | { ok: false; res: NextResponse };

/** sellerContext alone — for surfaces every signed-in seller is entitled
 *  to regardless of type (see the data-processing exception above). */
export async function requireSellerSession(): Promise<GateResult> {
  const sc = await sellerContext();
  if (!sc.ok) {
    const err = sellerContextError(sc.reason);
    return { ok: false, res: NextResponse.json({ error: err.error }, { status: err.status }) };
  }
  return { ok: true, ctx: sc.ctx };
}

/** sellerContext + the api-access seller-type gate, identical 403 body. */
export async function requireApiAccess(): Promise<GateResult> {
  const sc = await sellerContext();
  if (!sc.ok) {
    const err = sellerContextError(sc.reason);
    return { ok: false, res: NextResponse.json({ error: err.error }, { status: err.status }) };
  }
  const sellerType = String((sc.ctx.seller as Record<string, unknown>).seller_type || "");
  if (!sellerTypeAllowsModule(sellerType, "api_access")) {
    return {
      ok: false,
      res: NextResponse.json(
        {
          error:
            "API access isn't available for your account type. Manufacturer and supplier accounts integrate through the API; reseller and drop shipper accounts manage their catalog with CSV upload (Catalog → Imports).",
          allowed: false,
          sellerType,
        },
        { status: 403 },
      ),
    };
  }
  return { ok: true, ctx: sc.ctx };
}

/** SSRF guard for webhook targets: https only, no loopback / RFC1918 /
 *  link-local hostnames. Returns an error message, or null when allowed. */
export function webhookUrlError(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "Enter a valid webhook URL";
  }
  if (u.protocol !== "https:") return "Webhook URL must use https";
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1" || host === "[::1]") {
    return "Webhook URL must not point at localhost";
  }
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 127 || a === 10 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) {
      return "Webhook URL must not point at a private or loopback address";
    }
  }
  return null;
}
