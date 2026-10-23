import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { telemedActor, writeTelemedAudit } from "@/lib/telemed/server";
import { pgQueryStrict } from "@/lib/pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// POST /api/admin/telemed/credentialing/pharmacy/[id] — decide a pharmacy
// partner application (clinical.pharmacy_partner_applications).
//
// The credentialing desk's GET has always READ pharmacy applications, and
// onboarding provisioning could approve one, but no admin decision
// endpoint existed for the application itself — the vet sibling
// (credentialing/vet/[id]) has carried approve_application /
// reject_application all along. This route mirrors that application
// track exactly for pharmacy: begin_review (new → in_review),
// approve_application (→ approved), reject_application (→ rejected, the
// reason appended to the application's notes), each stamped into the
// telemed audit trail. Provisioning the approved pharmacy's portal and
// profile remains the onboarding flow's job, as it is for vets.
// ============================================================================

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireModuleApi("telemed", "write");
  if (denied) return denied;
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid application id." }, { status: 400 });
  const tenant = resolveTenantId(req);
  const b = await req.json().catch(() => null);
  const action = typeof b?.action === "string" ? b.action : "";
  if (!action) return NextResponse.json({ error: "action is required." }, { status: 400 });

  try {
    const apps = await pgQueryStrict<{ id: string; pharmacy_name: string; status: string; notes: string | null }>(
      `SELECT id::text AS id, pharmacy_name, status, notes
         FROM clinical.pharmacy_partner_applications
        WHERE id = $1::uuid AND tenant_id = $2 LIMIT 1`,
      [id, tenant],
    );
    const app = apps[0];
    if (!app) return NextResponse.json({ error: "Application not found." }, { status: 404 });
    const actor = await telemedActor();

    const setStatus = async (status: string, auditAction: string, summary: string, notesAppend?: string) => {
      await pgQueryStrict(
        `UPDATE clinical.pharmacy_partner_applications
            SET status = $2,
                notes = CASE WHEN $4::text IS NULL THEN notes
                             ELSE COALESCE(notes || E'\n', '') || $4 END
          WHERE id = $1::uuid AND tenant_id = $3`,
        [id, status, tenant, notesAppend ?? null],
      );
      await writeTelemedAudit({
        tenant,
        entity: "pharmacy_partner_application",
        entityId: id,
        action: auditAction,
        summary,
        actor,
      });
      return NextResponse.json({ ok: true, id, status });
    };

    if (action === "begin_review") {
      if (app.status !== "new") {
        return NextResponse.json({ error: `Cannot begin review from status "${app.status}".` }, { status: 422 });
      }
      return setStatus("in_review", "telemed.pharmacy_review_started", `${app.pharmacy_name} pharmacy application review started.`);
    }
    if (action === "approve_application") {
      if (["approved", "rejected"].includes(app.status)) {
        return NextResponse.json({ error: `Application is already "${app.status}".` }, { status: 422 });
      }
      return setStatus("approved", "telemed.pharmacy_approved", `${app.pharmacy_name} approved as a pharmacy partner.`);
    }
    if (action === "reject_application") {
      const reason = typeof b?.reason === "string" ? b.reason.trim().slice(0, 500) : "";
      if (!reason) {
        return NextResponse.json({ error: "A reason is required to reject an application — it is recorded on the application." }, { status: 400 });
      }
      if (app.status === "rejected") {
        return NextResponse.json({ error: "Application is already rejected." }, { status: 422 });
      }
      return setStatus("rejected", "telemed.pharmacy_rejected", `${app.pharmacy_name} pharmacy application rejected: ${reason}`, `Rejected: ${reason}`);
    }
    return NextResponse.json({ error: `Unknown action "${action}".` }, { status: 400 });
  } catch (e) {
    console.error("[credentialing/pharmacy]", e);
    return NextResponse.json({ error: "Failed to decide the application." }, { status: 500 });
  }
}
