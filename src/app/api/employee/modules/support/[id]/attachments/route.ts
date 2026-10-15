import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import { getTicketById } from "@/lib/support/tickets";
import {
  AttachmentError, createAttachment, listAttachments,
} from "@/lib/support/attachments";
import {
  SUPPORT_MODULE_CODE,
  staffIdentity,
  visibilitySql,
} from "@/lib/employee/support";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/employee/modules/support/[id]/attachments — §7 attachments on
// the employee Support surface, the third face of ONE store (the admin
// desk and the customer portal are the other two; an attachment
// uploaded here is the desk's row, and vice versa).
//   GET  → every attachment on the ticket (internal included), with
//          its scan state — the staff read (lib listAttachments).
//   POST → multipart { file, visibility? } — one file per call,
//          through the shared lib (src/lib/support/attachments.ts),
//          which enforces the tree's rules server-side: per-file and
//          per-ticket caps and the blocked-extension list, each
//          refusal naming its rule. The row lands scan_status
//          'pending' — the scanner seam (a named, unwired seam in the
//          lib) decides when it can ever download; nothing here fakes
//          a scanned state.
//
// GATE: 'support' at read (GET) / write (POST) through the employee
// module gate — the same levels this surface's other reads and writes
// require. The ticket must sit in the caller's tenant AND within the
// caller's §18 visibility reach — anything else is a 404, exactly as
// the ticket detail route answers.
//
// Visibility: staff choose per file ('public' reaches the requester's
// thread; 'internal' never does). Omitted → 'internal', the column's
// own default — the safe direction, as on the desk.
// ============================================================================

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Support area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

const notFound = () => NextResponse.json({ error: "Ticket not found" }, { status: 404 });

function fail(e: unknown) {
  if (e instanceof AttachmentError) {
    return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
  }
  const msg = e instanceof Error ? e.message : String(e);
  console.error("[employee/modules/support/[id]/attachments] failed:", msg);
  return NextResponse.json({ ok: false, error: "Attachment request failed" }, { status: 500 });
}

async function ctxId(ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return id;
}

/** Tenant + visibility reach: the ticket as THIS caller may see it —
 * the ticket detail route's own pattern, un-widened. */
async function visibleTicket(c: any, tenant: string, id: string, gate: any) {
  const params: unknown[] = [tenant];
  const vis = visibilitySql("t", params, gate);
  params.push(id);
  const r = await c.query(
    `SELECT t.id::text AS id FROM public.support_tickets t
      WHERE t.tenant_id = $1 AND ${vis} AND t.id = $${params.length}::uuid LIMIT 1`,
    params,
  );
  if (!r.rows[0]) return null;
  return getTicketById(c, tenant, id);
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const id = await ctxId(ctx);

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const ticket = await visibleTicket(c, tenant, id, gate);
      if (!ticket) return notFound();

      const attachments = await listAttachments(c, tenant, ticket.id);
      return NextResponse.json({ attachments });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const id = await ctxId(ctx);
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ ok: false, error: "Multipart form required" }, { status: 400 });
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: "A file is required" }, { status: 400 });
  }
  const visibility = String(form.get("visibility") || "internal") === "public" ? "public" : "internal";

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      const ticket = await visibleTicket(c, tenant, id, gate);
      if (!ticket) return notFound();
      const me = await staffIdentity(c, tenant, gate.staffId);

      const bytes = new Uint8Array(await file.arrayBuffer());
      const attachment = await createAttachment(c, tenant, {
        ticket,
        filename: file.name || "attachment",
        declaredMime: file.type || null,
        bytes,
        visibility,
        uploadedByStaffId: gate.staffId,
        actorLabel: me.name ?? me.email ?? null,
        actorKind: "staff",
        via: "employee_support",
      });
      return NextResponse.json({ ok: true, attachment }, { status: 201 });
    });
    return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 });
  } catch (e) {
    return fail(e);
  }
}
