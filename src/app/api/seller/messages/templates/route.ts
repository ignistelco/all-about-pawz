import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// /api/seller/messages/templates (§10.1, quick action J.2) — the
// seller's OWN email/message templates in public.seller_email_templates
// (live store, recorded by migration 20261134). Rows with seller_id
// NULL are platform-provided templates: readable by every seller,
// never writable from here. GET lists platform + own templates; POST
// creates an own template; PATCH / DELETE touch own rows only —
// another seller's id, or a platform row's id, answers 404.

const COLS = "id, seller_id, name, subject, body, template_type, is_active, created_at, updated_at";

function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const out = await withPg(async (c) => {
      const res = await c.query(
        `SELECT ${COLS} FROM public.seller_email_templates
          WHERE tenant_id = $1 AND (seller_id = $2::uuid OR seller_id IS NULL)
          ORDER BY (seller_id IS NULL) DESC, name ASC`,
        [tenant, sellerId],
      );
      return { templates: res.rows };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load templates" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const name = clean(body.name, 120);
    const subject = clean(body.subject, 300);
    const text = clean(body.body, 10000);
    const templateType = clean(body.template_type, 60) || "buyer_message";
    if (!name) return NextResponse.json({ error: "name is required" }, { status: 400 });
    if (!text) return NextResponse.json({ error: "body is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      const ins = await c.query(
        `INSERT INTO public.seller_email_templates
           (tenant_id, seller_id, name, subject, body, template_type, is_active)
         VALUES ($1, $2::uuid, $3, $4, $5, $6, true)
         RETURNING ${COLS}`,
        [tenant, sellerId, name, subject || null, text, templateType],
      );
      const template = ins.rows[0] as Record<string, unknown>;
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "message_template.created",
        entityType: "seller_email_template",
        entityId: String(template.id),
        afterState: { name, template_type: templateType },
        ipAddress: requestIp(req),
      });
      return { template };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({ ok: true, template: out.template }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to create template" },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

    const sets: string[] = [];
    const params: unknown[] = [];
    if (typeof body.name === "string" && body.name.trim()) {
      params.push(clean(body.name, 120)); sets.push(`name = $${params.length}`);
    }
    if (body.subject !== undefined) {
      params.push(clean(body.subject, 300) || null); sets.push(`subject = $${params.length}`);
    }
    if (typeof body.body === "string" && body.body.trim()) {
      params.push(clean(body.body, 10000)); sets.push(`body = $${params.length}`);
    }
    if (typeof body.template_type === "string" && body.template_type.trim()) {
      params.push(clean(body.template_type, 60)); sets.push(`template_type = $${params.length}`);
    }
    if (typeof body.is_active === "boolean") {
      params.push(body.is_active); sets.push(`is_active = $${params.length}`);
    }
    if (!sets.length) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
    params.push(id, tenant, sellerId);

    const out = await withPg(async (c) => {
      const res = await c.query(
        `UPDATE public.seller_email_templates SET ${sets.join(", ")}, updated_at = now()
          WHERE id = $${params.length - 2}::uuid AND tenant_id = $${params.length - 1}
            AND seller_id = $${params.length}::uuid
          RETURNING ${COLS}`,
        params,
      );
      const template = res.rows[0] as Record<string, unknown> | undefined;
      if (!template) return { notFound: true as const };
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "message_template.updated",
        entityType: "seller_email_template",
        entityId: id,
        afterState: { fields: sets.map((s) => s.split(" ")[0]) },
        ipAddress: requestIp(req),
      });
      return { template };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("notFound" in out) return NextResponse.json({ error: "Template not found" }, { status: 404 });
    return NextResponse.json({ ok: true, template: out.template });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update template" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      const res = await c.query(
        `DELETE FROM public.seller_email_templates
          WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
          RETURNING id, name`,
        [id, tenant, sellerId],
      );
      const template = res.rows[0] as Record<string, unknown> | undefined;
      if (!template) return { notFound: true as const };
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "message_template.deleted",
        entityType: "seller_email_template",
        entityId: id,
        beforeState: { name: template.name },
        ipAddress: requestIp(req),
      });
      return { deleted: true as const };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("notFound" in out) return NextResponse.json({ error: "Template not found" }, { status: 404 });
    return NextResponse.json({ ok: true, deleted: id });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to delete template" },
      { status: 500 },
    );
  }
}
