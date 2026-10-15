import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  PRESENTATION_FIELDS,
  REFUSED_PRESENTATION_FIELDS,
  getOwnPresentation,
  resolveTelemedVet,
  rxSessionUser,
  updateOwnPresentation,
  type PresentationPatch,
} from "@/lib/telemedicine/sell-list"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §14.1 — the vet's own public profile / storefront
// presentation. GET reads the vet's roster presentation + the derived
// credentialing state (presents publicly only when VERIFIED + active).
// PATCH edits ONLY the presentation fields (bio, photoUrl, specialties,
// timezone): name/credentialing/money fields are refused outright —
// they belong to credentialing (§1.3) and the money modules, never to
// self-service. Identity: the pawz-auth session's auth user id →
// veterinarians.user_id (the roster record).

async function vetOrResponse() {
  const user = await rxSessionUser()
  if (!user) {
    return {
      response: NextResponse.json({ error: "Sign in required." }, { status: 401 }),
    }
  }
  return { user }
}

const NOT_A_VET = NextResponse.json(
  { error: "This account is not a telemedicine veterinarian." },
  { status: 403 },
)

export async function GET() {
  const { user, response } = await vetOrResponse()
  if (response) return response
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const presentation = await getOwnPresentation(client, vet)
    return { kind: "ok" as const, presentation }
  })
  if (!result || result.kind === "not_a_vet" || !result.presentation) {
    return result && result.kind === "not_a_vet"
      ? NOT_A_VET
      : NextResponse.json(
          { error: "Something went wrong. Please try again." },
          { status: 500 },
        )
  }
  return NextResponse.json({ presentation: result.presentation })
}

export async function PATCH(req: NextRequest) {
  const { user, response } = await vetOrResponse()
  if (response) return response
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  for (const field of REFUSED_PRESENTATION_FIELDS) {
    if (body && body[field] !== undefined) {
      return NextResponse.json(
        {
          error: `${field} isn't edited here — your name, credentialing and payment details are managed through credentialing, not your public profile.`,
        },
        { status: 400 },
      )
    }
  }
  const patch: PresentationPatch = {}
  if (body?.bio !== undefined) {
    if (body.bio !== null && typeof body.bio !== "string") {
      return NextResponse.json(
        { error: "Your bio must be text." },
        { status: 400 },
      )
    }
    const bio = body.bio === null ? null : body.bio.trim()
    if (bio !== null && bio.length > 2000) {
      return NextResponse.json(
        { error: "Keep your bio under 2,000 characters." },
        { status: 400 },
      )
    }
    patch.bio = bio === "" ? null : bio
  }
  if (body?.photoUrl !== undefined) {
    if (body.photoUrl !== null && typeof body.photoUrl !== "string") {
      return NextResponse.json(
        { error: "Your photo must be a link." },
        { status: 400 },
      )
    }
    const url = body.photoUrl === null ? null : body.photoUrl.trim()
    if (
      url !== null &&
      (url.length > 500 ||
        !(
          url.startsWith("https://") ||
          url.startsWith("http://") ||
          url.startsWith("/")
        ))
    ) {
      return NextResponse.json(
        { error: "Your photo link must be a web address." },
        { status: 400 },
      )
    }
    patch.photoUrl = url === "" ? null : url
  }
  if (body?.specialties !== undefined) {
    if (!Array.isArray(body.specialties)) {
      return NextResponse.json(
        { error: "Specialties must be a list." },
        { status: 400 },
      )
    }
    const cleaned: string[] = []
    for (const raw of body.specialties) {
      if (typeof raw !== "string") {
        return NextResponse.json(
          { error: "Each specialty must be text." },
          { status: 400 },
        )
      }
      const s = raw.trim()
      if (!s) continue
      if (s.length > 60) {
        return NextResponse.json(
          { error: "Keep each specialty under 60 characters." },
          { status: 400 },
        )
      }
      if (!cleaned.includes(s)) cleaned.push(s)
    }
    if (cleaned.length > 12) {
      return NextResponse.json(
        { error: "List at most 12 specialties." },
        { status: 400 },
      )
    }
    patch.specialties = cleaned
  }
  if (body?.timezone !== undefined) {
    if (
      typeof body.timezone !== "string" ||
      body.timezone.trim().length > 64 ||
      !(
        body.timezone.trim() === "UTC" ||
        /^[A-Za-z_]+\/[A-Za-z_/]+$/.test(body.timezone.trim())
      )
    ) {
      return NextResponse.json(
        { error: "Say your timezone as an IANA name, e.g. America/Chicago." },
        { status: 400 },
      )
    }
    patch.timezone = body.timezone.trim()
  }
  if (!PRESENTATION_FIELDS.some((f) => patch[f] !== undefined)) {
    return NextResponse.json(
      {
        error:
          "Say what to change: bio, photoUrl, specialties or timezone.",
      },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const updated = await updateOwnPresentation(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      patch,
    )
    return { kind: "done" as const, updated }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_a_vet") return NOT_A_VET
  if (!result.updated.ok) {
    return NextResponse.json(
      { error: "Your profile couldn't be updated." },
      { status: 500 },
    )
  }
  return NextResponse.json({ presentation: result.updated.presentation })
}
