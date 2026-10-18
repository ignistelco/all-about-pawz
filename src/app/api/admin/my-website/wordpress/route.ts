import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { resolveActiveTenantId } from "@/lib/admin/tenant-resolution";
import { platformAudit, withPg } from "@/lib/crm/enterprise";
import {
  decryptWpPassword,
  encryptWpPassword,
  normalizeWpSiteUrl,
  testWordPressConnection,
} from "@/lib/wordpress";

/* /api/admin/my-website/wordpress — the franchise owner's WordPress
 * connection (Franchise Management Portal, owner spec 2026-10-17).
 *
 * A tenant's website comes one of two ways: a platform template, or
 * their own WordPress. This route manages the WordPress way. The
 * tenant binding is the SESSION's resolved active tenant — the exact
 * discipline of the parent My Website route: a body tenant id is
 * refused, so one tenant can never read or overwrite another's
 * connection.
 *
 *   GET    -> the connection state (never the password)
 *   POST   -> { siteUrl, username, appPassword } connects: the WP
 *             application-password handshake runs FIRST; only a
 *             verified connection is stored (password as a token-vault
 *             envelope), and the tenant's website_mode flips to
 *             'wordpress'. { action: "verify" } re-runs the handshake
 *             against the stored credentials.
 *   DELETE -> disconnect: the connection row is deleted and the
 *             website_mode returns to 'template'.
 *
 * Owner-gated dependency: encrypting the password needs the platform
 * token vault (TOKEN_ENCRYPTION_KEY, the same Vercel env the social
 * module's tokens use). Where it is not configured, connecting fails
 * with an explicit configuration message instead of storing anything.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function audit(client: any, action: string, targetId: string, metadata?: Record<string, unknown>) {
  try {
    await platformAudit(client, { action, targetType: "tenant_wordpress", targetId, actorRole: "admin", metadata });
  } catch {
    /* audit is best-effort */
  }
}

async function readState(client: any, tenantId: string) {
  const t = await client.query(
    `SELECT website_mode FROM public.tenants WHERE id = $1::uuid LIMIT 1`,
    [tenantId],
  );
  const c = await client.query(
    `SELECT site_url, username, status, site_name, wp_user_name, wp_user_slug,
            wp_roles, last_verified_at, last_error
       FROM public.tenant_wordpress_connections WHERE tenant_id = $1::uuid LIMIT 1`,
    [tenantId],
  );
  const row = c.rows[0];
  return {
    websiteMode: (t.rows[0]?.website_mode as string) || "template",
    connected: !!row && row.status !== "disconnected",
    connection: row
      ? {
          siteUrl: row.site_url,
          username: row.username,
          status: row.status,
          siteName: row.site_name,
          wpUserName: row.wp_user_name,
          wpUserSlug: row.wp_user_slug,
          wpRoles: row.wp_roles ?? [],
          lastVerifiedAt: row.last_verified_at,
          lastError: row.last_error,
        }
      : null,
  };
}

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;
  const out = await withPg(async (client) => {
    const tenantId = await resolveActiveTenantId(client, req);
    return NextResponse.json(await readState(client, tenantId));
  });
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
}

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (body && (body.tenantId !== undefined || body.tenant_id !== undefined)) {
    return NextResponse.json(
      { error: "Tenant binding comes from your session — do not send a tenant id." },
      { status: 400 },
    );
  }

  const out = await withPg(async (client) => {
    const tenantId = await resolveActiveTenantId(client, req);

    // --- Re-verify the stored connection -------------------------------
    if (body?.action === "verify") {
      const c = await client.query(
        `SELECT id::text AS id, site_url, username, password_ciphertext
           FROM public.tenant_wordpress_connections WHERE tenant_id = $1::uuid LIMIT 1`,
        [tenantId],
      );
      const row = c.rows[0];
      if (!row) return NextResponse.json({ error: "No WordPress connection to verify" }, { status: 404 });
      let password: string;
      try {
        password = decryptWpPassword(row.password_ciphertext);
      } catch {
        return NextResponse.json(
          { error: "The stored credential can't be read — the platform token vault is not configured. This is a platform configuration issue, not your WordPress." },
          { status: 503 },
        );
      }
      const hs = await testWordPressConnection(row.site_url, row.username, password);
      if (hs.ok) {
        await client.query(
          `UPDATE public.tenant_wordpress_connections
              SET status = 'connected', site_name = $2, wp_user_name = $3, wp_user_slug = $4,
                  wp_roles = $5::jsonb, last_verified_at = now(), last_error = NULL, updated_at = now()
            WHERE id = $1::uuid`,
          [row.id, hs.siteName, hs.user.name, hs.user.slug, JSON.stringify(hs.user.roles)],
        );
        await audit(client, "website.wordpress_verified", tenantId, { siteUrl: row.site_url });
      } else {
        await client.query(
          `UPDATE public.tenant_wordpress_connections
              SET status = 'error', last_error = $2, updated_at = now()
            WHERE id = $1::uuid`,
          [row.id, hs.error],
        );
      }
      const state = await readState(client, tenantId);
      return NextResponse.json({ ...state, verified: hs.ok, ...(hs.ok ? {} : { error: hs.error }) });
    }

    // --- Connect (first time or replacement) ----------------------------
    const siteUrl = normalizeWpSiteUrl(String(body?.siteUrl || ""));
    const username = String(body?.username || "").trim();
    const appPassword = String(body?.appPassword || "");
    if (!siteUrl) {
      return NextResponse.json(
        { error: "Enter your WordPress site's full address (https://…)." },
        { status: 400 },
      );
    }
    const hs = await testWordPressConnection(siteUrl, username, appPassword);
    if (!hs.ok) {
      // A failed handshake stores nothing — the owner fixes the cause
      // and retries; there is no half-connected state.
      return NextResponse.json({ error: hs.error }, { status: 400 });
    }
    let ciphertext: string;
    try {
      ciphertext = encryptWpPassword(appPassword);
    } catch {
      return NextResponse.json(
        { error: "The connection verified, but it can't be saved yet — the platform's credential vault is not configured. This is on the platform side; your WordPress is fine." },
        { status: 503 },
      );
    }
    await client.query(
      `INSERT INTO public.tenant_wordpress_connections
         (tenant_id, site_url, username, password_ciphertext, status, site_name,
          wp_user_name, wp_user_slug, wp_roles, last_verified_at, last_error)
       VALUES ($1::uuid, $2, $3, $4, 'connected', $5, $6, $7, $8::jsonb, now(), NULL)
       ON CONFLICT (tenant_id) DO UPDATE
         SET site_url = EXCLUDED.site_url, username = EXCLUDED.username,
             password_ciphertext = EXCLUDED.password_ciphertext, status = 'connected',
             site_name = EXCLUDED.site_name, wp_user_name = EXCLUDED.wp_user_name,
             wp_user_slug = EXCLUDED.wp_user_slug, wp_roles = EXCLUDED.wp_roles,
             last_verified_at = now(), last_error = NULL, updated_at = now()`,
      [tenantId, siteUrl, username, ciphertext, hs.siteName, hs.user.name, hs.user.slug, JSON.stringify(hs.user.roles)],
    );
    await client.query(
      `UPDATE public.tenants SET website_mode = 'wordpress', updated_at = now() WHERE id = $1::uuid`,
      [tenantId],
    );
    await audit(client, "website.wordpress_connected", tenantId, { siteUrl, username });
    return NextResponse.json({ ...(await readState(client, tenantId)), verified: true }, { status: 201 });
  });
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
}

export async function DELETE(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;
  const out = await withPg(async (client) => {
    const tenantId = await resolveActiveTenantId(client, req);
    await client.query(
      `DELETE FROM public.tenant_wordpress_connections WHERE tenant_id = $1::uuid`,
      [tenantId],
    );
    await client.query(
      `UPDATE public.tenants SET website_mode = 'template', updated_at = now() WHERE id = $1::uuid`,
      [tenantId],
    );
    await audit(client, "website.wordpress_disconnected", tenantId);
    return NextResponse.json(await readState(client, tenantId));
  });
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
}
