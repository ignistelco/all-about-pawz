import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { withPg, TENANT_ID } from "@/lib/crm/enterprise";
import { authedEmail, authedSeller } from "@/app/api/seller/returns/route";
import { featureFlagsForAudience } from "@/lib/admin/feature-flags";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth";

export const dynamic = "force-dynamic";

// GET /api/seller/shell — everything the seller portal SHELL needs to render
// itself from the database: the seller's own record (status drives nav
// visibility per the onboarding model — applicants get a shell with no
// marketplace visibility until activated), onboarding progress, capability
// grants (Pro / advertise / bulk import), the tenant's K5 feature flags
// for the seller audience (resolved with the global fallback — the flag
// consumer the K5 leaf names: a flag an admin records for sellers now
// reaches this portal's bootstrap), and live counts for badges.
// Session-scoped: the seller is resolved from the session email, never
// from a client-supplied id.
export async function GET() {
  try {
    const email = await authedEmail();
    if (!email) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    const store = await cookies();
    const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value) as
      | { sub?: string }
      | null;
    const userId = payload?.sub || null;
    const tenant = TENANT_ID();

    const out = await withPg(async (c) => {
      // K5 flags are tenant-scoped, not seller-scoped: they resolve for
      // applicants and team members exactly as for the owner.
      const featureFlags = await featureFlagsForAudience(c, tenant, "seller");
      let sellerId = await authedSeller(c, tenant, email);
      let team: { role: string; isOwner: boolean } | null = sellerId
        ? { role: "owner", isOwner: true }
        : null;
      if (!sellerId) {
        // Team member: an ACTIVE seller_users row reaches the owner's store.
        const m = await c.query(
          `SELECT seller_id, role FROM public.seller_users
            WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) AND status = 'active'
            ORDER BY created_at ASC LIMIT 1`,
          [tenant, email],
        );
        if (m.rows[0]) {
          sellerId = String(m.rows[0].seller_id);
          team = { role: String(m.rows[0].role), isOwner: false };
        }
      }
      if (!sellerId) {
        return {
          seller: null,
          team: null,
          onboarding: [] as unknown[],
          capabilities: null,
          categoryPermissions: [] as unknown[],
          counts: null,
          featureFlags,
        };
      }

      const [sellerRes, onboardingRes, capRes, catRes, countsRes] = await Promise.all([
        c.query(
          `SELECT id, seller_type, legal_name, display_name, slug, email, phone,
                  website, tax_id_last4, commission_rate, status, approved_at,
                  created_at
             FROM public.sellers
            WHERE id = $1::uuid AND tenant_id = $2
            LIMIT 1`,
          [sellerId, tenant],
        ),
        c.query(
          `SELECT step, status, updated_at
             FROM public.seller_onboarding_state
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY updated_at ASC`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT is_pro, pro_since, pro_tier, can_advertise, can_bulk_import, status
             FROM public.seller_capabilities
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            LIMIT 1`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT category_key, is_allowed, requires_pro
             FROM public.seller_category_permissions
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY category_key ASC`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT
             (SELECT COUNT(*)::int FROM public.seller_violations
               WHERE tenant_id = $1 AND seller_id = $2::uuid
                 AND status NOT IN ('resolved', 'closed', 'dismissed')) AS open_violations,
             (SELECT COUNT(*)::int FROM public.seller_appeals
               WHERE tenant_id = $1 AND seller_id = $2::uuid AND status = 'pending') AS pending_appeals,
             (SELECT COUNT(*)::int FROM public.seller_notifications
               WHERE tenant_id = $1 AND seller_id = $2::uuid AND is_read = false) AS unread_notifications,
             (SELECT COUNT(*)::int FROM public.commerce_catalog_items
               WHERE metadata->>'seller_id' = $3) AS listings,
             (SELECT COUNT(*)::int FROM public.commerce_orders
               WHERE metadata->>'seller_id' = $3) AS orders`,
          [tenant, sellerId, sellerId],
        ),
      ]);

      const counts = (countsRes.rows[0] || {}) as Record<string, number>;
      // K1 (Sunny's Ad Center model): the advertiser row IS the
      // advertising upgrade — a seller whose identity holds an active
      // advertiser account has can_advertise, no admin checkbox and no
      // subscription gate. The seller_capabilities flag remains as the
      // admin-granted path; either one opens the section.
      let capabilities = capRes.rows[0] || null;
      if (userId && !capabilities?.can_advertise) {
        const adv = await c.query(
          `SELECT 1 FROM public.ad_advertisers
            WHERE user_id = $1 AND status = 'active' LIMIT 1`,
          [userId],
        );
        if (adv.rows[0]) {
          capabilities = capabilities
            ? { ...capabilities, can_advertise: true }
            : { can_advertise: true };
        }
      }
      return {
        team,
        seller: sellerRes.rows[0] || null,
        onboarding: onboardingRes.rows,
        capabilities,
        categoryPermissions: catRes.rows,
        featureFlags,
        counts: {
          openViolations: counts.open_violations ?? 0,
          pendingAppeals: counts.pending_appeals ?? 0,
          unreadNotifications: counts.unread_notifications ?? 0,
          listings: counts.listings ?? 0,
          orders: counts.orders ?? 0,
        },
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load seller shell" },
      { status: 500 },
    );
  }
}
