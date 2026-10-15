import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/vet/modules — the telemedicine portal's DB-driven nav source.
//
// The /vet shell (Master Tree B.12/B.13) builds its navigation from the
// resolved role plus what the grant stores actually hold for this user:
//   portal_users                → the provisioned role (vet | pharmacy)
//   portal_module_permissions   → module grants (module_key, level)
//   portal_action_permissions   → action gates (vet.start_session,
//                                 pharmacy.dispense, …) as assigned in
//                                 Admin → Settings → Users
//   vet_profiles/pharmacy_profiles → the user's own partner record
// An ungranted module is simply absent — the additive model, same as
// /api/employee/modules. Admins (owner bypass) resolve with no portal
// row and see the full shell. Nothing here invents access: with no
// portal_users row and no admin scope, the request is refused.
// ============================================================================

const TELEMED_SCOPES = ["vet", "pharmacy", "admin"];

export async function GET(req: NextRequest) {
  const cookieStore = await cookies();
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  const user = payload ? sessionFromPayload(payload) : null;
  if (!user?.authUserId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }
  if (!TELEMED_SCOPES.includes(user.scope)) {
    return NextResponse.json({ error: "Telemedicine portal access is not granted to this account." }, { status: 403 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const pu = await client.query(
        `SELECT id::text AS id, role_type, portal, tenant_id::text AS tenant_id, display_name
           FROM public.portal_users
          WHERE user_id = $1::uuid AND is_active = true
          LIMIT 1`,
        [user.authUserId],
      );
      const portalUser = pu.rows[0] || null;

      // Owner / platform admin without a portal row: full shell, no grants.
      if (!portalUser) {
        if (user.scope === "admin") {
          return NextResponse.json({
            role: "admin",
            scope: user.scope,
            portalUser: null,
            profile: null,
            modules: [],
            actions: [],
          });
        }
        return NextResponse.json(
          { error: "No telemedicine portal assignment found for this account." },
          { status: 403 },
        );
      }

      const role = String(portalUser.role_type || user.scope);
      const mods = await client.query(
        `SELECT module_key, permission_level
           FROM public.portal_module_permissions
          WHERE portal_user_id = $1::uuid
          ORDER BY module_key`,
        [portalUser.id],
      );
      const acts = await client.query(
        `SELECT action_key, is_allowed
           FROM public.portal_action_permissions
          WHERE portal_user_id = $1::uuid
          ORDER BY action_key`,
        [portalUser.id],
      );

      let profile: Record<string, unknown> | null = null;
      if (role === "vet") {
        const p = await client.query(
          `SELECT license_number, license_state, license_expires_at, specialty, clinic_name, status
             FROM clinical.vet_profiles WHERE portal_user_id = $1::uuid LIMIT 1`,
          [portalUser.id],
        );
        profile = p.rows[0] || null;
      } else if (role === "pharmacy") {
        const p = await client.query(
          `SELECT license_number, license_state, license_expires_at, pharmacy_name, dea_number_on_file, status
             FROM clinical.pharmacy_profiles WHERE portal_user_id = $1::uuid LIMIT 1`,
          [portalUser.id],
        );
        profile = p.rows[0] || null;
      }

      return NextResponse.json({
        role,
        scope: user.scope,
        tenantId: portalUser.tenant_id || tenant,
        portalUser: {
          id: portalUser.id,
          roleType: portalUser.role_type,
          portal: portalUser.portal,
          displayName: portalUser.display_name,
        },
        profile,
        modules: mods.rows.map((r: any) => ({ key: String(r.module_key), level: String(r.permission_level) })),
        actions: acts.rows.map((r: any) => ({ key: String(r.action_key), allowed: Boolean(r.is_allowed) })),
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[vet/modules GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load telemedicine modules" }, { status: 500 });
  }
}
