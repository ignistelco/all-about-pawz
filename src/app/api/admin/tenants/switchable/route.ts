import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin/gate";
import { TENANT_ID, withPg } from "@/lib/crm/enterprise";
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth";

/* GET /api/admin/tenants/switchable
 *
 * Tenants the current admin caller may switch to in the tenant switcher.
 *  - Master owner (is_owner, or legacy admin with no portal_users row): all tenants, master first.
 *  - franchise_owner: every tenant they own (portal_users rows with role franchise_owner).
 *  - franchise_employee / others: their own tenant only.
 *
 * Response: { data: [{ id, name, slug, tenant_type, parent_tenant_id, is_master }], current_tenant_id }
 */

async function tableExists(client: any, table: string): Promise<boolean> {
  const r = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1 LIMIT 1`,
    [table],
  );
  return r.rowCount > 0;
}

export async function GET(req: NextRequest) {
  const gate = await requireAdminApi();
  if (gate) return gate;

  try {
    const data = await withPg(async (client) => {
      const hasTenants = await tableExists(client, "tenants");
      if (!hasTenants) {
        return { tenants: [], current: TENANT_ID(), note: "tenants table missing" };
      }
      const hasPortalUsers = await tableExists(client, "portal_users");

      // Identify the caller: pawz session cookie -> portal_users row.
      let caller: any = null;
      if (hasPortalUsers) {
        try {
          const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
          const payload: any = verifySessionToken(token);
          const authUserId = payload?.authUserId || payload?.sub || null;
          const email = payload?.email || null;
          if (authUserId || email) {
            const r = await client.query(
              `SELECT id::text AS id, user_id::text AS user_id, role_type, tenant_id::text AS tenant_id,
                      is_owner, is_active
                 FROM public.portal_users
                WHERE is_active IS DISTINCT FROM false
                  AND (user_id::text = $1 OR email ILIKE $2)
                ORDER BY is_owner DESC
                LIMIT 10`,
              [authUserId || "", email || ""],
            );
            caller = r.rows;
          }
        } catch {
          caller = null;
        }
      }

      const masterRow = await client.query(
        `SELECT id::text AS id FROM public.tenants WHERE slug='all-about-pawz' LIMIT 1`,
      );
      const masterId: string | null = masterRow.rows[0]?.id || null;

      let tenantRows: any[] = [];
      if (!caller || caller.length === 0) {
        // Legacy admin (no portal_users row yet): full access, master first.
        const r = await client.query(
          `SELECT id::text AS id, name, slug, tenant_type, parent_tenant_id::text AS parent_tenant_id
             FROM public.tenants
            ORDER BY CASE WHEN slug='all-about-pawz' THEN 0 ELSE 1 END, name
            LIMIT 100`,
        );
        tenantRows = r.rows;
      } else {
        const isOwner = caller.some((c: any) => c.is_owner);
        const roles = new Set(caller.map((c: any) => String(c.role_type || "")));
        const tenantIds = [...new Set(caller.map((c: any) => c.tenant_id).filter(Boolean))];
        const onMaster = caller.some(
          (c: any) => !c.tenant_id || (masterId && c.tenant_id === masterId),
        );

        if (isOwner || (onMaster && (roles.has("owner") || roles.has("internal_employee")))) {
          const r = await client.query(
            `SELECT id::text AS id, name, slug, tenant_type, parent_tenant_id::text AS parent_tenant_id
               FROM public.tenants
              ORDER BY CASE WHEN slug='all-about-pawz' THEN 0 ELSE 1 END, name
              LIMIT 100`,
          );
          tenantRows = r.rows;
        } else if (roles.has("franchise_owner")) {
          // All tenants this user owns (may own several).
          const r = await client.query(
            `SELECT id::text AS id, name, slug, tenant_type, parent_tenant_id::text AS parent_tenant_id
               FROM public.tenants WHERE id = ANY($1::uuid[]) ORDER BY name LIMIT 50`,
            [tenantIds],
          );
          tenantRows = r.rows;
        } else {
          const r = await client.query(
            `SELECT id::text AS id, name, slug, tenant_type, parent_tenant_id::text AS parent_tenant_id
               FROM public.tenants WHERE id = ANY($1::uuid[]) ORDER BY name LIMIT 50`,
            [tenantIds],
          );
          tenantRows = r.rows;
        }
      }

      const tenants = tenantRows.map((t: any) => ({
        ...t,
        is_master: t.slug === "all-about-pawz" || (masterId && t.id === masterId),
      }));

      // Current active tenant comes from the switcher cookie; default master/env.
      let current = TENANT_ID();
      try {
        const c = req.cookies.get("pawz_active_tenant")?.value;
        if (c && /^[0-9a-f-]{36}$/i.test(c) && tenants.some((t: any) => t.id === c)) current = c;
      } catch {
        /* ignore */
      }

      return { tenants, current_tenant_id: current };
    });

    if (!data) return NextResponse.json({ error: "Database unavailable" }, { status: 502 });
    return NextResponse.json({ data: data.tenants, current_tenant_id: data.current_tenant_id });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "switchable failed" }, { status: 500 });
  }
}
