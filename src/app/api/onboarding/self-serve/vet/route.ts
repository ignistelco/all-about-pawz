import { NextRequest, NextResponse } from "next/server"
import { sessionUserFromRequest } from "../../_lib"
import { pgQuery } from "@/lib/pg"
import {
  completeSelfServeVet,
  getSelfServeVetProfileByUser,
  getVetCasePaths,
  type SelfServeVetInput,
} from "@/lib/onboarding/self-serve-vet"

/** The onboarding case, read for the door (ownership is the caller's
 *  session check against user_id). Moved here from the deleted seller
 *  onboarding engine — the vet door is its only remaining caller. */
async function getOnboardingCase(caseId: string): Promise<any | null> {
  const rows = await pgQuery<any>(
    `SELECT id::text AS id, tenant_id::text AS tenant_id, user_id::text AS user_id,
            applicant_email, type, state, metadata, created_at
       FROM public.onboarding_cases WHERE id = $1::uuid LIMIT 1`,
    [caseId],
  ).catch(() => [] as any[]);
  return rows[0] ?? null;
}

// /api/onboarding/self-serve/vet — the self-serve veterinarian door's
// API (owner rulings 2026-10-23: one engine, four doors; DONE = IN;
// signup is never blocked). The typed door (/onboarding?type=…) creates
// the case bound to the signed-in person; this route serves the
// self-serve flow on that case:
//
//   GET  ?caseId=…        flow state: the case, the submitted profile
//                         if completion already ran, and the per-state
//                         telemedicine paths (full vs referral).
//   POST { caseId, … }    completion — provisions the vet with NO
//                         admin action and NO review state (profile,
//                         capability classification, portal write set,
//                         identity grant, desk ticket).
//
// State coverage scopes ACTIVITIES only (a covered state lights up
// telemedicine; any other state is referral-only with those activities
// grayed). It never gates this signup. Ownership is enforced here,
// never trusted from the client: the case's user_id must equal the
// session's user.

export const dynamic = "force-dynamic"

async function ownCase(req: NextRequest, caseId: string) {
  const session = sessionUserFromRequest(req)
  if (!session) return { error: "Sign in first — your application starts once you're signed in.", status: 401 as const }
  if (!caseId) return { error: "Missing case", status: 400 as const }
  const kase = await getOnboardingCase(caseId)
  if (!kase) return { error: "Application not found", status: 404 as const }
  if (String(kase.user_id) !== session.id) {
    return { error: "This application belongs to a different account.", status: 403 as const }
  }
  if (String(kase.type) !== "veterinarian") {
    return { error: "This application isn't a veterinarian application.", status: 400 as const }
  }
  return { session, kase }
}

export async function GET(req: NextRequest) {
  const caseId = req.nextUrl.searchParams.get("caseId") || ""
  const gate = await ownCase(req, caseId)
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status })
  const { session, kase } = gate

  const profile = await getSelfServeVetProfileByUser(session.id)
  const mine = profile && String(profile.case_id || "") === caseId ? profile : null
  const paths = mine ? await getVetCasePaths(caseId) : []
  return NextResponse.json({
    ok: true,
    case: { id: kase.id, type: kase.type, email: session.email, name: session.name },
    completed: mine
      ? {
          fullName: mine.full_name,
          practiceName: mine.practice_name,
          states: mine.states,
          rates: mine.rates,
          vcprAttested: mine.vcpr_attested,
          ticketRef: mine.completion_ticket_ref,
          paths,
        }
      : null,
  })
}

function str(v: unknown, max = 200): string {
  return typeof v === "string" ? v.trim().slice(0, max) : ""
}
function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  const caseId = str(b.caseId, 60)
  const gate = await ownCase(req, caseId)
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status })
  const { session } = gate

  const fullName = str(b.fullName, 160)
  if (!fullName) return NextResponse.json({ error: "Enter your name." }, { status: 400 })

  const states = (Array.isArray(b.states) ? b.states : [])
    .map((s: any) => ({
      state: str(s?.state, 2).toUpperCase(),
      licenseNumber: str(s?.licenseNumber, 60) || null,
      expiresAt: str(s?.expiresAt, 10) || null,
    }))
    .filter((s: any) => /^[A-Z]{2}$/.test(s.state))
  // Telemedicine is opt-in by submitting licensed states; a vet who
  // submits states attests to them. Directory-only signup (no states)
  // completes too — nobody is blocked at this door.
  if (states.length > 0 && b.vcprAttested !== true) {
    return NextResponse.json(
      { error: "Attest that you're licensed in the states you listed and that your virtual-care answers are true — that's what turns your telemedicine activities on." },
      { status: 400 },
    )
  }
  for (const s of states) {
    if (!s.licenseNumber || !s.expiresAt) {
      return NextResponse.json(
        { error: `Add your license number and its expiration for ${s.state} — those are the records for your file.` },
        { status: 400 },
      )
    }
  }

  const input: SelfServeVetInput = {
    fullName,
    practiceName: str(b.practiceName, 160) || null,
    phone: str(b.phone, 40) || null,
    website: str(b.website, 200) || null,
    specialty: str(b.specialty, 120) || null,
    states,
    vcprAttested: b.vcprAttested === true,
    rates: {
      videoConsultDollars: num(b.rates?.videoConsultDollars),
      followUpDollars: num(b.rates?.followUpDollars),
      inPersonExamDollars: num(b.rates?.inPersonExamDollars),
    },
  }

  try {
    const result = await completeSelfServeVet({
      caseId,
      userId: session.id,
      email: session.email,
      input,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    console.error("[self-serve/vet POST]", e)
    return NextResponse.json(
      { error: "We couldn't finish your setup. Your answers are saved on this application — try again in a moment." },
      { status: 500 },
    )
  }
}
