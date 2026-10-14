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
  AttachmentError, getAttachment, mintDownload, requestRescan,
} from "@/lib/support/attachments";
import {
  SUPPORT_MODULE_CODE,
  staffIdentity,
  visibilitySql,
} from "@/lib/employee/support";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/employee/modules/support/[id]/attachments/[attachmentId] — one
// attachment on the employee Support surface.
//   GET  → mint a download: a short-lived signed URL, ONLY when the
//          attachment's scan is clean (the tree's rule — downloads
//          stay blocked until clean). The mint lands on the ticket's
//          event stream. A non-clean scan is a 403 that names the
//          state — an attachment awaiting its scan says so, it never
//          pretends to be downloadable.
//   POST → { action: 'rescan' } — a failed scan goes back to pending
//          and the scanner seam is offered the file again. Any other
//          state is a 409: clean and infected verdicts are final.
//
// GATE: 'support' at read (GET) / write (POST) through the employee
// module gate; the ticket inside the caller's tenant and §18
// visibility reach, exactly as the ticket detail route resolves it.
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
  console.error("[employee/modules/support/[id]/attachments/[attachmentId]] failed:", msg);
  return NextResponse.json({ ok: false, error: "Attachment request failed" }, { status: 500 });
}

/** Tenant + visibility reach: the ticket as THIS caller may see it. */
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

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string; attachmentId: string }> },
) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const { id, attachmentId } = await ctx.params;

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const ticket = await visibleTicket(c, tenant, id, gate);
      if (!ticket) return notFound();
      const me = await staffIdentity(c, tenant, gate.staffId);

      const attachment = await getAttachment(c, tenant, ticket.id, attachmentId);
      if (!attachment) return NextResponse.json({ ok: false, error: "Attachment not found" }, { status: 404 });
      const dl = await mintDownload(c, tenant, {
        attachment,
        actorLabel: me.name ?? me.email ?? null,
        actorStaffId: gate.staffId,
        actorKind: "staff",
      });
      return NextResponse.json({ ok: true, ...dl });
    });
    return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string; attachmentId: string }> },
) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const { id, attachmentId } = await ctx.params;
  const payload = await req.json().catch(() => null);
  if (payload?.action !== "rescan") {
    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  }

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      const ticket = await visibleTicket(c, tenant, id, gate);
      if (!ticket) return notFound();
      const me = await staffIdentity(c, tenant, gate.staffId);

      const attachment = await requestRescan(c, tenant, ticket.id, attachmentId, {
        staffId: gate.staffId,
        label: me.name ?? me.email ?? null,
      });
      return NextResponse.json({ ok: true, attachment });
    });
    return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 });
  } catch (e) {
    return fail(e);
  }
}
