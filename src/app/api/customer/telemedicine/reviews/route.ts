import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { telemedSession } from "@/lib/telemedicine/session"
import {
  findReviewableSession,
  getOwnVetReview,
  getVetRatingSummary,
  submitVetReview,
} from "@/lib/telemedicine/sell-list"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §14.5 — the owner's side of vet ratings & reviews
// (clinical.vet_reviews, migration 20261177). GET ?vetId= answers
// the storefront's review panel: the vet's rating summary, the
// review this owner already left (if any), and the completed
// session a new review would attach to (if any). POST records the
// review — one per completed consultation, enforced in SQL by the
// store's UNIQUE (tenant, session) and re-verified in the write.

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const SERVER_ERROR = NextResponse.json(
  { error: "Something went wrong. Please try again." },
  { status: 500 },
)

export async function GET(req: NextRequest) {
  const { identity, user } = await telemedSession()
  if (!identity || !user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const vetId = req.nextUrl.searchParams.get("vetId") || ""
  if (!UUID_RE.test(vetId)) {
    return NextResponse.json(
      { error: "That veterinarian wasn't found." },
      { status: 404 },
    )
  }
  if (!identity.crmCustomerId) {
    return NextResponse.json({
      summary: null,
      myReview: null,
      reviewableSessionId: null,
    })
  }
  try {
    const payload = await withPg(async (client) => {
      const [summary, myReview, reviewable] = await Promise.all([
        getVetRatingSummary(client, vetId),
        getOwnVetReview(client, identity.crmCustomerId!, vetId),
        findReviewableSession(client, identity.crmCustomerId!, vetId),
      ])
      return {
        summary,
        myReview,
        reviewableSessionId: reviewable?.sessionId ?? null,
      }
    })
    if (!payload) return SERVER_ERROR
    return NextResponse.json(payload)
  } catch {
    return SERVER_ERROR
  }
}

export async function POST(req: NextRequest) {
  const { identity, user } = await telemedSession()
  if (!identity || !user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!identity.crmCustomerId) {
    return NextResponse.json(
      { error: "We couldn't find your customer record." },
      { status: 400 },
    )
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const vetId = typeof body?.vetId === "string" ? body.vetId : ""
  if (!UUID_RE.test(vetId)) {
    return NextResponse.json(
      { error: "That veterinarian wasn't found." },
      { status: 404 },
    )
  }
  const rating = Number(body?.rating)
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json(
      { error: "Give the visit a rating from 1 to 5 stars." },
      { status: 400 },
    )
  }
  const reviewText =
    typeof body?.reviewText === "string" && body.reviewText.trim()
      ? body.reviewText.trim().slice(0, 2000)
      : null
  try {
    const result = await withPg(async (client) => {
      const reviewable = await findReviewableSession(
        client,
        identity.crmCustomerId!,
        vetId,
      )
      if (!reviewable) return { kind: "none" as const }
      const submitted = await submitVetReview(
        client,
        {
          vetId,
          crmCustomerId: identity.crmCustomerId!,
          sessionId: reviewable.sessionId,
          rating,
          reviewText,
          actorAuthUserId: user.authUserId ?? null,
        },
        req,
      )
      return { kind: "done" as const, submitted }
    })
    if (!result) return SERVER_ERROR
    if (result.kind === "none" || !result.submitted.ok) {
      return NextResponse.json(
        {
          error:
            "Reviews open after a completed consult with this veterinarian — and each consult can be reviewed once.",
        },
        { status: 409 },
      )
    }
    return NextResponse.json({ review: result.submitted.review }, { status: 201 })
  } catch {
    return SERVER_ERROR
  }
}
