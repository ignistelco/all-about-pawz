import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin/gate";
import { resolveTenantId } from "@/lib/admin-api";
import { sessionForPortal } from "@/lib/portal-session-scope";
import { withPg } from "@/lib/crm/enterprise";
import { fetchCommitmentLensInput } from "@/lib/booking/lens-input";
import {
  LENS_AUDIENCES,
  isLensAudience,
  loadCommitmentLensRows,
  projectCommitment,
  renderLensLabel,
  type LensAudience,
} from "@/lib/booking/lenses";

// ============================================================================
// GET /api/commitments/[id]/lens?audience=owner|provider|operator|manager|
//     platform|partner|agent
// One commitment row rendered through one audience's lens — the M2
// acceptance surface: one row, four+ labels, each payload missing exactly
// what the other audiences do not get (hidden fields are ABSENT, not
// nulled). Admin callers may request any audience; a signed-in customer
// may request only their own appointment through the owner lens.
// Vet honesty: a vet-confirmed consult still projects its scheduled word
// (status stays booked); confirmedByVetAt rides as a separate fact on
// the projection whenever it is set, never as a state word — there is no
// 'confirmed' state in the lens tables.
// ============================================================================

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid commitment id." }, { status: 400 });
  }
  const audienceParam = new URL(req.url).searchParams.get("audience") || "owner";
  if (!isLensAudience(audienceParam)) {
    return NextResponse.json(
      { error: `Unknown audience. One of: ${LENS_AUDIENCES.join(", ")}` },
      { status: 400 },
    );
  }
  const audience = audienceParam as LensAudience;

  const adminGate = await requireAdminApi();
  const isAdmin = adminGate === null;
  if (!isAdmin) {
    // Non-admin: only the owning customer, only the owner lens.
    if (audience !== "owner") {
      return NextResponse.json({ error: "Admin sign-in required." }, { status: 401 });
    }
    const { user } = await sessionForPortal("customer");
    if (!user) {
      return NextResponse.json({ error: "not_signed_in", code: "NO_SESSION" }, { status: 401 });
    }
    const email = String(user.email || "").toLowerCase();
    const owns = await withPg(async (client) => {
      const r = await client.query(
        `SELECT 1 FROM public.crm_appointments a
          LEFT JOIN public.crm_customers c ON c.id = a.customer_id
          WHERE a.id = $1::uuid AND lower(c.email) = $2
          LIMIT 1`,
        [id, email],
      );
      if (r.rows.length > 0) return true;
      // Fallback: the app bookings view carries the booking email; the
      // view shape is legacy, so a shape mismatch fails open to false
      // (never to a 500) and the crm check above stays authoritative.
      try {
        const b = await client.query(
          `SELECT 1 FROM public.bookings
            WHERE id = $1::uuid AND lower(email) = $2 LIMIT 1`,
          [id, email],
        );
        return b.rows.length > 0;
      } catch {
        return false;
      }
    });
    if (owns === null) {
      return NextResponse.json({ error: "Database unavailable." }, { status: 503 });
    }
    if (!owns) return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // Admin rows are tenant-scoped, but most live rows predate tenant
  // stamping (tenant_id NULL) — retry unstamped when the scoped read
  // misses, mirroring adminGet's noTenant fallback.
  const input =
    (await fetchCommitmentLensInput(id, isAdmin ? resolveTenantId(req) : null))
    ?? (isAdmin ? await fetchCommitmentLensInput(id, null) : null);
  if (!input) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const lensRows = await loadCommitmentLensRows();
  const projection = projectCommitment(input, audience, lensRows);
  const body: Record<string, unknown> = { projection };
  if (isAdmin) {
    // Every audience's word for this row's state, in one call — the
    // acceptance check ("four responses, one row") without four calls.
    const labels: Record<string, string> = {};
    for (const aud of LENS_AUDIENCES) {
      labels[aud] = renderLensLabel(aud, projection.state, {
        startsAt: input.startsAt,
        checkedInAt: input.checkedInAt,
        petName: String(input.petNames || "").split(",")[0]?.trim() || null,
        noShowCountThisMonth: input.noShowCountThisMonth,
      }, lensRows);
    }
    body.labels = labels;
  }
  const res = NextResponse.json(body);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}
