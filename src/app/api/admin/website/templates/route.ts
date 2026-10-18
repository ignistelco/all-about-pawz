// ---------------------------------------------------------------------------
// /api/admin/website/templates — S6 master template library API
// (franchise authoring spec, ~/workspace/your_files/aapawz-docs/
// franchise-authoring-spec.md, step S6).
//
// GET   -> { templates: SITE_TEMPLATES, tenants: [...] } — the code-side
//          template registry plus every tenant's current assignment and
//          domain, for the master admin's template library page.
// PATCH -> { tenantId, templateKey } — assign a registered template to a
//          tenant. Assignment is a MASTER prerogative: the caller's
//          session-resolved active tenant must be the master tenant or
//          the request is refused with 403. The caller's tenant binding
//          comes from the session (resolveActiveTenantId over the
//          caller's membership/role record) — never from the request
//          body; the body's tenantId names only the TARGET tenant.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { ADMIN_TENANT_ID } from "@/lib/admin-api";
import { resolveActiveTenantId } from "@/lib/admin/tenant-resolution";
import { platformAudit, withPg } from "@/lib/crm/enterprise";
import { SITE_TEMPLATES } from "@/lib/site-templates";
import { isKnownTemplateKey, loadTemplateLibrary } from "@/lib/site-templates-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type TenantAssignmentRow = {
  id: string;
  name: string;
  slug: string;
  tenant_type: string | null;
  template_key: string | null;
  custom_domain: string | null;
  primary_domain: string | null;
};

/** True when the tenants.template_key column exists (migration 20261099
 * may not be applied yet — reads must tolerate its absence). */
async function templateKeyColumnExists(client: any): Promise<boolean> {
  const r = await client.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'tenants' AND column_name = 'template_key'
      LIMIT 1`,
  );
  return r.rowCount > 0;
}

async function listTenants(client: any): Promise<TenantAssignmentRow[]> {
  const hasKey = await templateKeyColumnExists(client).catch(() => false);
  const cols = hasKey
    ? `id::text AS id, name, slug, tenant_type, template_key, custom_domain, primary_domain`
    : `id::text AS id, name, slug, tenant_type, NULL::text AS template_key, custom_domain, primary_domain`;
  try {
    const r = await client.query(
      `SELECT ${cols} FROM public.tenants
        ORDER BY CASE WHEN slug = 'all-about-pawz' THEN 0 ELSE 1 END, name
        LIMIT 200`,
    );
    return r.rows as TenantAssignmentRow[];
  } catch {
    // tenant_type may not exist on an older tenants table — retry without it.
    const r = await client.query(
      `SELECT id::text AS id, name, slug, NULL::text AS tenant_type,
              ${hasKey ? "template_key" : "NULL::text AS template_key"},
              custom_domain, primary_domain
         FROM public.tenants
        ORDER BY CASE WHEN slug = 'all-about-pawz' THEN 0 ELSE 1 END, name
        LIMIT 200`,
    );
    return r.rows as TenantAssignmentRow[];
  }
}

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("administration", "read");
  if (gate) return gate;

  const tenants = await withPg(async (client) => listTenants(client));
  if (!tenants) {
    return NextResponse.json(
      { error: "Database unavailable — tenant assignments could not be loaded." },
      { status: 503 },
    );
  }
  return NextResponse.json({
    templates: await loadTemplateLibrary(),
    tenants: tenants.map((t) => ({
      id: String(t.id),
      name: t.name,
      slug: t.slug,
      tenant_type: t.tenant_type ?? null,
      template_key: t.template_key ?? null,
      custom_domain: t.custom_domain ?? null,
      primary_domain: t.primary_domain ?? null,
    })),
  });
}

export async function PATCH(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const tenantId = String(body?.tenantId || "").trim();
  const templateKey = body?.templateKey;
  if (!UUID_RE.test(tenantId)) {
    return NextResponse.json({ error: "tenantId must be a tenant UUID" }, { status: 400 });
  }
  if (!(await isKnownTemplateKey(templateKey))) {
    return NextResponse.json(
      { error: `templateKey must be one of the registered templates: ${SITE_TEMPLATES.map((t) => t.key).join(", ")}, or a published custom template` },
      { status: 400 },
    );
  }

  const result = await withPg(async (client) => {
    // Master prerogative: the CALLER's session-resolved tenant (membership/
    // role-derived, never client-supplied) must be the master tenant.
    const callerTenant = await resolveActiveTenantId(client, req);
    if (callerTenant !== ADMIN_TENANT_ID()) {
      return { status: 403 as const, payload: { error: "Template assignment is a master-tenant prerogative." } };
    }

    if (!(await templateKeyColumnExists(client))) {
      return {
        status: 503 as const,
        payload: { error: "tenants.template_key does not exist yet — migration 20261099 has not been applied." },
      };
    }

    const updated = await client.query(
      `UPDATE public.tenants SET template_key = $1, updated_at = now()
        WHERE id = $2::uuid
        RETURNING id::text AS id, template_key`,
      [templateKey, tenantId],
    );
    if (!updated.rowCount) {
      return { status: 404 as const, payload: { error: "Tenant not found" } };
    }

    // Audit the assignment (platformAudit helper exists in
    // src/lib/crm/enterprise.ts). Audit failure must not undo the write.
    try {
      await platformAudit(client, {
        action: "website.template_assigned",
        targetType: "tenant",
        targetId: tenantId,
        actorRole: "admin",
        metadata: { templateKey },
      });
    } catch {
      /* audit is best-effort */
    }

    return {
      status: 200 as const,
      payload: { ok: true, tenantId, templateKey: updated.rows[0].template_key },
    };
  });

  if (!result) {
    return NextResponse.json({ error: "Database unavailable — assignment was not saved." }, { status: 503 });
  }
  return NextResponse.json(result.payload, { status: result.status });
}
