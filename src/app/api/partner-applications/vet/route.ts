import { NextRequest, NextResponse } from "next/server"
import { partnerAppRateLimited } from "@/lib/partner-applications"
import { requestIp, requestUserAgent } from "@/lib/telemedicine/audit"
import { submitVetApplication } from "@/lib/partner-wizard/vet-submit"

// POST /api/partner-applications/vet — public veterinary-partner intake.
// Thin wrapper since Crew C: the insert + VCPR attestation verdict +
// conversion live in lib/partner-wizard/vet-submit.ts, shared verbatim
// with the 10-step wizard's final submit. Behavior unchanged (incl.
// the 42703 fallback and honest 503 when the table is missing).
export const dynamic = "force-dynamic"
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (partnerAppRateLimited(ip)) return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 })
  const b = await req.json().catch(() => null)
  const r = await submitVetApplication(b, { ipAddress: requestIp(req), userAgent: requestUserAgent(req) })
  return NextResponse.json(r.body, { status: r.httpStatus })
}
