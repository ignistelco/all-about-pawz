import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin/gate";
import { TENANT_ID, withPg } from "@/lib/crm/enterprise";
import { sendEmail } from "@/lib/email";
import { esc, simpleEmail } from "@/lib/email/design";

/* POST /api/admin/franchise/signup — full franchise onboarding in one call.
 *
 * Body: {
 *   businessName, slug, ownerName, ownerEmail, ownerPhone?,
 *   address_line1?, address_line2?, city?, state?, postal_code?, phone?, email?,
 *   wordpress_url?, royalty_rate?, sendInvite?: boolean
 * }
 *
 * Creates:
 *   1. tenants row (tenant_type='franchise', parent = all-about-pawz master)
 *   2. franchise_locations row (business record, slug, WP url)
 *   3. franchise_agreements row (pending until signed)
 *   4. tenant_locations row (primary physical location)
 *   5. portal_users row (role_type='franchise_owner', is_owner=true)
 *   6. portal_permission_audit_log row
 *   7. Invite email to the owner (when sendInvite !== false and email present)
 */

async function tableExists(client: any, table: string): Promise<boolean> {
  const r = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1 LIMIT 1`,
    [table],
  );
  return r.rowCount > 0;
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export async function POST(req: NextRequest) {
  const gate = await requireAdminApi();
  if (gate) return gate;

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const businessName = String(body?.businessName || "").trim();
  const ownerName = String(body?.ownerName || "").trim();
  const ownerEmail = String(body?.ownerEmail || "").trim();
  if (!businessName) return NextResponse.json({ error: "businessName is required" }, { status: 400 });
  if (!ownerName) return NextResponse.json({ error: "ownerName is required" }, { status: 400 });
  if (!ownerEmail) return NextResponse.json({ error: "ownerEmail is required" }, { status: 400 });

  const slug = slugify(String(body?.slug || businessName));
  if (!slug) return NextResponse.json({ error: "Could not derive a URL slug from the business name" }, { status: 400 });

  try {
    const result = await withPg(async (client) => {
      if (!(await tableExists(client, "tenants"))) return { error: "tenants table missing" };
      if (!(await tableExists(client, "franchise_locations"))) {
        return { error: "franchise_locations table missing — run the franchise permissions schema first" };
      }

      // Master tenant.
      const master = await client.query(
        `SELECT id::text AS id FROM public.tenants WHERE slug='all-about-pawz' LIMIT 1`,
      );
      const masterId: string = master.rows[0]?.id || TENANT_ID();

      // Slug must be unique across tenants + franchise locations.
      const clash = await client.query(
        `SELECT 1 FROM public.tenants WHERE slug=$1
          UNION SELECT 1 FROM public.franchise_locations WHERE slug=$1 LIMIT 1`,
        [slug],
      );
      if ((clash.rowCount || 0) > 0) return { error: `Slug "${slug}" is already taken` };

      // 1. Franchise tenant.
      const t = await client.query(
        `INSERT INTO public.tenants (parent_tenant_id, tenant_type, name, slug, status)
         VALUES ($1::uuid, 'franchise', $2, $3, 'active')
         RETURNING id::text AS id`,
        [masterId, businessName, slug],
      );
      const tenantId: string = t.rows[0].id;

      // 2. Franchise business record.
      const fl = await client.query(
        `INSERT INTO public.franchise_locations
           (tenant_id, parent_tenant_id, business_name, slug,
            address_line1, address_line2, city, state, postal_code,
            phone, email, wordpress_url, status)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'active')
         RETURNING id::text AS id`,
        [
          tenantId,
          masterId,
          businessName,
          slug,
          String(body?.address_line1 || "") || null,
          String(body?.address_line2 || "") || null,
          String(body?.city || "") || null,
          String(body?.state || "") || null,
          String(body?.postal_code || "") || null,
          String(body?.phone || "") || null,
          String(body?.email || ownerEmail) || null,
          String(body?.wordpress_url || "") || null,
        ],
      );
      const franchiseLocationId: string = fl.rows[0].id;

      // 3. Agreement (pending signature).
      let agreementId: string | null = null;
      if (await tableExists(client, "franchise_agreements")) {
        const ag = await client.query(
          `INSERT INTO public.franchise_agreements
             (tenant_id, parent_tenant_id, agreement_type, status, royalty_rate, fee_schedule)
           VALUES ($1::uuid, $2::uuid, 'franchise', 'pending', $3, '{}'::jsonb)
           RETURNING id::text AS id`,
          [tenantId, masterId, body?.royalty_rate ?? null],
        );
        agreementId = ag.rows[0]?.id || null;
      }

      // 4. Primary physical location on the franchise tenant.
      let locationId: string | null = null;
      if (await tableExists(client, "tenant_locations")) {
        const address = {
          line1: String(body?.address_line1 || ""),
          line2: String(body?.address_line2 || ""),
          city: String(body?.city || ""),
          state: String(body?.state || ""),
          postal_code: String(body?.postal_code || ""),
          phone: String(body?.phone || ""),
          email: String(body?.email || ownerEmail),
        };
        const loc = await client.query(
          `INSERT INTO public.tenant_locations
             (tenant_id, name, address, timezone, is_primary, is_active)
           VALUES ($1::uuid, $2, $3::jsonb, 'America/Chicago', true, true)
           RETURNING id::text AS id`,
          [tenantId, `${businessName} — Main`, JSON.stringify(address)],
        );
        locationId = loc.rows[0]?.id || null;
      }

      // 5. Franchise owner portal user (mini-owner of their tenant).
      let portalUserId: string | null = null;
      if (await tableExists(client, "portal_users")) {
        const pu = await client.query(
          `INSERT INTO public.portal_users
             (tenant_id, role_type, portal, display_name, email, phone, is_owner, is_active)
           VALUES ($1::uuid, 'franchise_owner', 'admin', $2, $3, $4, true, true)
           RETURNING id::text AS id`,
          [tenantId, ownerName, ownerEmail, String(body?.ownerPhone || "") || null],
        );
        portalUserId = pu.rows[0]?.id || null;

        // Link owner to the franchise record.
        await client.query(
          `UPDATE public.franchise_locations SET owner_portal_user_id=$1::uuid WHERE id=$2::uuid`,
          [portalUserId, franchiseLocationId],
        );

        // 6. Audit.
        if (await tableExists(client, "portal_permission_audit_log")) {
          await client.query(
            `INSERT INTO public.portal_permission_audit_log
               (tenant_id, portal_user_id, action, details)
             VALUES ($1::uuid, $2::uuid, 'franchise_signup',
                     $3::jsonb)`,
            [
              masterId,
              portalUserId,
              JSON.stringify({ businessName, slug, tenant_id: tenantId }),
            ],
          ).catch(() => {});
        }
      }

      return { tenantId, franchiseLocationId, agreementId, locationId, portalUserId, slug };
    });

    if (!result) return NextResponse.json({ error: "Database unavailable" }, { status: 502 });
    if ((result as any).error) return NextResponse.json({ error: (result as any).error }, { status: 400 });

    // 7. Invite email (fire-and-forget; signup succeeds even if email fails).
    let emailSent = false;
    if (body?.sendInvite !== false && ownerEmail) {
      try {
        const r = await sendEmail({
          to: ownerEmail,
          template: "franchise-invite",
          subject: `Welcome to All About Pawz — ${businessName} franchise onboarding`,
          html: simpleEmail({
            preheader: `Your ${businessName} franchise shop is set up.`,
            eyebrowText: "Franchise onboarding",
            heading: `Welcome, ${ownerName}!`,
            paragraphs: [
              `Your <strong>${esc(businessName)}</strong> franchise shop is set up on the All About Pawz platform.`,
              "Your shop admin portal uses the same tools as our corporate stores — CRM, appointments, accounting, and inventory — scoped to your business.",
              "<strong>Next steps:</strong>",
              `1. Sign in to your shop admin portal and complete your business profile.<br/>2. Add your locations, staff, and services.<br/>3. Connect your storefront website${body?.wordpress_url ? ` (${esc(body.wordpress_url)})` : ""} to your shop.`,
            ],
            cta: { href: "https://www.aapawz.com/admin", label: "Open your admin portal" },
            note: "— The All About Pawz team",
          }),
        });
        emailSent = !!r.ok;
      } catch {
        emailSent = false;
      }
    }

    return NextResponse.json(
      {
        data: {
          tenant_id: (result as any).tenantId,
          franchise_location_id: (result as any).franchiseLocationId,
          agreement_id: (result as any).agreementId,
          location_id: (result as any).locationId,
          portal_user_id: (result as any).portalUserId,
          slug: (result as any).slug,
          email_sent: emailSent,
        },
      },
      { status: 201 },
    );
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "franchise signup failed" }, { status: 500 });
  }
}
