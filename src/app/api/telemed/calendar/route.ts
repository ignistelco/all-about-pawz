import { NextResponse } from "next/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import {
  loadCommitmentLensRows,
  normalizeLensState,
  renderLensLabel,
} from "@/lib/booking/lenses"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/telemed/calendar — the vet's own appointment calendar: their
// booked consults (clinical.consultation_sessions, vet_id = roster id)
// plus their declared availability windows (clinical.vet_shifts), so a
// vet sees held consults against open windows on one surface. The
// workbench tables stay; this calendar is additive. Ownership is in
// SQL (vet_id = the caller's roster id) on both legs.
// ============================================================================

export async function GET() {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const data = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return null
    const [consults, shifts] = await Promise.all([
      client.query(
        `SELECT s.id, s.scheduled_at, s.status, s.chief_complaint,
                s.confirmed_by_vet_at, p.name AS pet_name
           FROM clinical.consultation_sessions s
           LEFT JOIN public.crm_pets p ON p.id = s.pet_id
          WHERE s.tenant_id = $1 AND s.vet_id = $2::uuid
          ORDER BY s.scheduled_at ASC NULLS LAST`,
        [TENANT_ID(), vet.id],
      ),
      client.query(
        `SELECT id, state_code, start_time, end_time, is_booked, consultation_id
           FROM clinical.vet_shifts
          WHERE tenant_id = $1 AND vet_id = $2::uuid
          ORDER BY start_time ASC`,
        [TENANT_ID(), vet.id],
      ),
    ])
    // M2: the vet's consult renders through the PROVIDER lens — and the
    // lens has no 'confirmed' state, on purpose. A vet confirm stamps
    // confirmed_by_vet_at while the status stays booked, so a confirmed
    // consult still reads its scheduled word ("10:00 Luna") with the
    // confirm carried as the separate confirmedByVetAt fact below — the
    // lens never invents a confirmed state. (Calendar Join hardcoding
    // joinable:false is portal hardening, not M2 — left as-is.)
    const lensRows = await loadCommitmentLensRows()
    const events = [
      ...consults.rows.map((r: any) => ({
        id: `consult-${String(r.id)}`,
        kind: "vet_consult" as const,
        title: `Consult — ${r.pet_name || "patient"}`,
        detail: r.chief_complaint ? String(r.chief_complaint) : null,
        startsAt: r.scheduled_at ? String(r.scheduled_at) : null,
        endsAt: null,
        status: String(r.status),
        lensState: normalizeLensState(r.status),
        lensLabel: renderLensLabel("provider", normalizeLensState(r.status), {
          startsAt: r.scheduled_at,
          petName: r.pet_name || null,
        }, lensRows),
        confirmedByVetAt: r.confirmed_by_vet_at ? String(r.confirmed_by_vet_at) : null,
        href: "/vet/sessions",
        meetingUrl: null,
        joinable: false,
      })),
      ...shifts.rows.map((r: any) => ({
        id: `shift-${String(r.id)}`,
        kind: "availability" as const,
        title: r.is_booked ? "Booked window" : `Available — ${String(r.state_code || "")}`,
        detail: r.consultation_id ? "Held by a consult" : "Open window",
        startsAt: String(r.start_time),
        endsAt: String(r.end_time),
        status: r.is_booked ? "booked" : "open",
        confirmedByVetAt: null,
        href: "/vet/availability",
        meetingUrl: null,
        joinable: false,
      })),
    ]
    events.sort((a, b) => String(a.startsAt || "").localeCompare(String(b.startsAt || "")))
    return { events }
  })
  if (!data) {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  const res = NextResponse.json(data)
  res.headers.set("Cache-Control", "no-store, max-age=0")
  return res
}
