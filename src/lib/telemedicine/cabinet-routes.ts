import { NextRequest, NextResponse } from "next/server"
import type pg from "pg"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveCabinetVet,
  resolveCabinetOwner,
  getCabinetGrant,
  getCabinetGateState,
  getLiveUnlock,
  setCabinetPin,
  attemptCabinetUnlock,
  verifyCabinetUnlockChallenge,
  revokeUnlock,
  beginTotpEnrollment,
  confirmTotpEnrollment,
  listCabinetConsults,
  listCabinetFiles,
  uploadCabinetFile,
  signCabinetFile,
  levelAtLeast,
  CABINET_UNLOCK_TTL_MINUTES,
  type CabinetActor,
  type CabinetAccessLevel,
} from "@/lib/telemedicine/cabinet"

// ============================================================================
// cabinet-routes.ts — the file cabinet's HTTP handlers, shared verbatim by
// the two audiences (vet: /api/telemed/cabinet/**; pet owner:
// /api/customer/telemedicine/cabinet/**). Only the ACTOR RESOLUTION
// differs; the gate (privilege → PIN → authenticator) is one code path,
// so the two doors can never drift apart.
//
// Gate order on every handler, no exceptions:
//   session → telemed participant → cabinet privilege → (for the acts
//   inside the cabinet) a live unlock → (for download) a fresh
//   authenticator pass inside the lib.
// Refusals are honest states, never fake doors: the body's `gate` /
// `error` names the gate that refused and the face explains it in the
// gate's own terms.
// ============================================================================

export type CabinetAudience = "vet" | "owner"

const err = (status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status })

const serverError = () =>
  err(500, { error: "Something went wrong. Please try again." })

async function actorOrResponse(audience: CabinetAudience): Promise<
  { actor: CabinetActor } | { response: NextResponse }
> {
  const resolution =
    audience === "vet" ? await resolveCabinetVet() : await resolveCabinetOwner()
  if (resolution.kind === "no_session") {
    return { response: err(401, { error: "Sign in required." }) }
  }
  if (resolution.kind === "unavailable") return { response: serverError() }
  if (resolution.kind === "not_participant") {
    return {
      response: err(403, {
        error:
          audience === "vet"
            ? "This account is not a telemedicine veterinarian."
            : "This account does not have a telemedicine record.",
        gate: "not_participant",
      }),
    }
  }
  return { actor: resolution.actor }
}

type GateCheck =
  | { grant: NonNullable<Awaited<ReturnType<typeof getCabinetGrant>>> }
  | { response: NextResponse }

async function privilegeOrResponse(
  client: pg.Client,
  actor: CabinetActor,
  required: CabinetAccessLevel,
): Promise<GateCheck> {
  const grant = await getCabinetGrant(client, actor.tenantId, actor.authUserId)
  if (!grant) {
    return {
      response: err(403, {
        error: "cabinet_privilege_required",
        gate: "no_privilege",
        message:
          "File cabinet access is a separate permission. Your portal access does not include the cabinet — an administrator grants it separately.",
      }),
    }
  }
  if (!levelAtLeast(grant.accessLevel, required)) {
    return {
      response: err(403, {
        error: "cabinet_privilege_insufficient",
        gate: "no_privilege",
        required,
        message: `This act needs cabinet access level "${required}".`,
      }),
    }
  }
  return { grant }
}

async function unlockOrResponse(
  client: pg.Client,
  actor: CabinetActor,
  req: NextRequest,
): Promise<{ unlock: NonNullable<Awaited<ReturnType<typeof getLiveUnlock>>> } | { response: NextResponse }> {
  const unlock = await getLiveUnlock(
    client,
    actor,
    req.headers.get("x-cabinet-unlock"),
  )
  if (!unlock) {
    return {
      response: err(401, {
        error: "cabinet_locked",
        gate: "locked",
        message: "The cabinet is locked. Enter your 4-digit PIN to open it.",
      }),
    }
  }
  return { unlock }
}

// ---------------------------------------------------------------------------
// GET — the gate state (+ the actor's consults; + files when unlocked).
// ---------------------------------------------------------------------------

export async function cabinetState(req: NextRequest, audience: CabinetAudience) {
  const a = await actorOrResponse(audience)
  if ("response" in a) return a.response
  const { actor } = a
  const result = await withPg(async (client) => {
    const grant = await getCabinetGrant(client, actor.tenantId, actor.authUserId)
    if (!grant) return { kind: "no_privilege" as const }
    const gate = await getCabinetGateState(client, actor)
    const unlock = await getLiveUnlock(
      client,
      actor,
      req.headers.get("x-cabinet-unlock"),
    )
    const consults = await listCabinetConsults(client, actor)
    const files = unlock ? await listCabinetFiles(client, actor) : null
    return { kind: "ok" as const, grant, gate, unlock, consults, files }
  })
  if (!result) return serverError()
  if (result.kind === "no_privilege") {
    return NextResponse.json({
      gate: "no_privilege",
      privilege: null,
      pinSet: false,
      totpEnrolled: false,
      consults: [],
    })
  }
  const gateName = result.unlock
    ? "unlocked"
    : result.gate.pinLockedUntil
      ? "pin_locked_out"
      : !result.gate.pinSet
        ? "pin_setup_required"
        : !result.gate.totpEnrolled
          ? "totp_enrollment_required"
          : "locked"
  return NextResponse.json({
    gate: gateName,
    privilege: result.grant.accessLevel,
    pinSet: result.gate.pinSet,
    totpEnrolled: result.gate.totpEnrolled,
    pinLockedUntil: result.gate.pinLockedUntil,
    unlockExpiresAt: result.unlock?.expires_at ?? null,
    unlockTtlMinutes: CABINET_UNLOCK_TTL_MINUTES,
    consults: result.consults,
    files: result.files,
  })
}

// ---------------------------------------------------------------------------
// PIN set/change.
// ---------------------------------------------------------------------------

export async function cabinetSetPin(req: NextRequest, audience: CabinetAudience) {
  const a = await actorOrResponse(audience)
  if ("response" in a) return a.response
  const { actor } = a
  const body = (await req.json().catch(() => null)) as
    | { pin?: string; currentPin?: string | null }
    | null
  const pin = body?.pin
  const currentPin = body?.currentPin ?? null
  if (!pin) return err(400, { error: "invalid_pin_format" })
  const result = await withPg(async (client) => {
    const gate = await privilegeOrResponse(client, actor, "read")
    if ("response" in gate) return gate
    const set = await setCabinetPin(client, actor, {
      pin,
      currentPin,
      req,
    })
    return { kind: "done" as const, set }
  })
  if (!result) return serverError()
  if ("response" in result) return result.response
  const { set } = result
  if (!set.ok) {
    const status =
      set.error === "pin_locked_out"
        ? 423
        : set.error === "incorrect_current_pin"
          ? 401
          : 400
    return err(status, { error: set.error, pinLockedUntil: set.pinLockedUntil ?? null })
  }
  return NextResponse.json({ ok: true, changed: set.changed })
}

// ---------------------------------------------------------------------------
// Unlock step 1 (PIN) + step 2 (new-device authenticator) + re-lock.
// ---------------------------------------------------------------------------

export async function cabinetUnlock(req: NextRequest, audience: CabinetAudience) {
  const a = await actorOrResponse(audience)
  if ("response" in a) return a.response
  const { actor } = a
  const body = (await req.json().catch(() => null)) as
    | { pin?: string; deviceId?: string }
    | null
  const deviceId = body?.deviceId
  if (!deviceId || typeof deviceId !== "string") {
    return err(400, { error: "device_required" })
  }
  const result = await withPg(async (client) => {
    const gate = await privilegeOrResponse(client, actor, "read")
    if ("response" in gate) return gate
    return {
      kind: "done" as const,
      step: await attemptCabinetUnlock(client, actor, {
        pin: body?.pin ?? "",
        deviceId,
        req,
      }),
    }
  })
  if (!result) return serverError()
  if ("response" in result) return result.response
  const { step } = result
  if (step.status === "unlocked") {
    return NextResponse.json({
      status: "unlocked",
      unlockToken: step.token,
      expiresAt: step.expiresAt,
    })
  }
  if (step.status === "totp_required") {
    return NextResponse.json({
      status: "totp_required",
      reason: "new_device",
      challengeId: step.challengeId,
      challengeExpiresAt: step.challengeExpiresAt,
    })
  }
  const status =
    step.error === "pin_locked_out"
      ? 423
      : step.error === "incorrect_pin"
        ? 401
        : 409
  return err(status, {
    error: step.error,
    pinLockedUntil: step.pinLockedUntil ?? null,
    attemptsRemaining: step.attemptsRemaining ?? null,
  })
}

export async function cabinetUnlockVerify(
  req: NextRequest,
  audience: CabinetAudience,
) {
  const a = await actorOrResponse(audience)
  if ("response" in a) return a.response
  const { actor } = a
  const body = (await req.json().catch(() => null)) as
    | { challengeId?: string; code?: string }
    | null
  const challengeId = body?.challengeId
  const code = body?.code
  if (!challengeId || !code) {
    return err(400, { error: "challenge_and_code_required" })
  }
  const result = await withPg(async (client) => {
    const gate = await privilegeOrResponse(client, actor, "read")
    if ("response" in gate) return gate
    return {
      kind: "done" as const,
      step: await verifyCabinetUnlockChallenge(client, actor, {
        challengeId,
        code,
        req,
      }),
    }
  })
  if (!result) return serverError()
  if ("response" in result) return result.response
  const { step } = result
  if (step.status === "unlocked") {
    return NextResponse.json({
      status: "unlocked",
      unlockToken: step.token,
      expiresAt: step.expiresAt,
    })
  }
  const status =
    step.error === "challenge_not_found"
      ? 404
      : step.error === "challenge_expired"
        ? 410
        : 401
  return err(status, { error: step.error })
}

export async function cabinetLock(req: NextRequest, audience: CabinetAudience) {
  const a = await actorOrResponse(audience)
  if ("response" in a) return a.response
  const { actor } = a
  const result = await withPg(async (client) =>
    revokeUnlock(client, actor, req.headers.get("x-cabinet-unlock"), req),
  )
  if (result === null) return serverError()
  return NextResponse.json({ ok: true, wasUnlocked: result })
}

// ---------------------------------------------------------------------------
// Authenticator enrollment.
// ---------------------------------------------------------------------------

export async function cabinetTotpEnroll(
  req: NextRequest,
  audience: CabinetAudience,
) {
  const a = await actorOrResponse(audience)
  if ("response" in a) return a.response
  const { actor } = a
  const result = await withPg(async (client) => {
    const gate = await privilegeOrResponse(client, actor, "read")
    if ("response" in gate) return gate
    return { kind: "done" as const, begin: await beginTotpEnrollment(client, actor) }
  })
  if (!result) return serverError()
  if ("response" in result) return result.response
  const { begin } = result
  if (!begin.ok) return err(409, { error: begin.error })
  // The secret is returned exactly once — this enrollment display.
  return NextResponse.json({ secret: begin.secret, otpauthUri: begin.otpauthUri })
}

export async function cabinetTotpConfirm(
  req: NextRequest,
  audience: CabinetAudience,
) {
  const a = await actorOrResponse(audience)
  if ("response" in a) return a.response
  const { actor } = a
  const body = (await req.json().catch(() => null)) as { code?: string } | null
  const confirmCode = body?.code
  if (!confirmCode) return err(400, { error: "code_required" })
  const result = await withPg(async (client) => {
    const gate = await privilegeOrResponse(client, actor, "read")
    if ("response" in gate) return gate
    return {
      kind: "done" as const,
      confirm: await confirmTotpEnrollment(client, actor, {
        code: confirmCode,
        req,
      }),
    }
  })
  if (!result) return serverError()
  if ("response" in result) return result.response
  const { confirm } = result
  if (!confirm.ok) {
    return err(confirm.error === "invalid_code" ? 401 : 409, {
      error: confirm.error,
    })
  }
  return NextResponse.json({ ok: true })
}

// ---------------------------------------------------------------------------
// Files: upload (inside the unlock) · view (inside the unlock) ·
// download (inside the unlock + a fresh authenticator pass).
// ---------------------------------------------------------------------------

export async function cabinetUpload(req: NextRequest, audience: CabinetAudience) {
  const a = await actorOrResponse(audience)
  if ("response" in a) return a.response
  const { actor } = a
  const form = await req.formData().catch(() => null)
  const sessionId = form?.get("sessionId")
  const file = form?.get("file")
  if (typeof sessionId !== "string" || !(file instanceof File)) {
    return err(400, { error: "session_and_file_required" })
  }
  const bytes = Buffer.from(await file.arrayBuffer())
  const result = await withPg(async (client) => {
    const gate = await privilegeOrResponse(client, actor, "write")
    if ("response" in gate) return gate
    const unlock = await unlockOrResponse(client, actor, req)
    if ("response" in unlock) return unlock
    return {
      kind: "done" as const,
      upload: await uploadCabinetFile(client, actor, {
        sessionId,
        fileName: file.name,
        mimeType: file.type || null,
        bytes,
        req,
      }),
    }
  })
  if (!result) return serverError()
  if ("response" in result) return result.response
  const { upload } = result
  if (!upload.ok) {
    const status =
      upload.error === "consult_not_found"
        ? 404
        : upload.error === "file_too_large"
          ? 413
          : upload.error === "storage_not_configured"
            ? 503
            : upload.error === "storage_upload_failed"
              ? 502
              : 415
    return err(status, { error: upload.error })
  }
  return NextResponse.json({ file: upload.file }, { status: 201 })
}

export async function cabinetView(
  req: NextRequest,
  audience: CabinetAudience,
  fileId: string,
) {
  const a = await actorOrResponse(audience)
  if ("response" in a) return a.response
  const { actor } = a
  const result = await withPg(async (client) => {
    const gate = await privilegeOrResponse(client, actor, "read")
    if ("response" in gate) return gate
    const unlock = await unlockOrResponse(client, actor, req)
    if ("response" in unlock) return unlock
    return {
      kind: "done" as const,
      sign: await signCabinetFile(client, actor, {
        fileId,
        mode: "view",
        req,
      }),
    }
  })
  if (!result) return serverError()
  if ("response" in result) return result.response
  const { sign } = result
  if (!sign.ok) {
    const status =
      sign.error === "file_not_found"
        ? 404
        : sign.error === "storage_not_configured"
          ? 503
          : 502
    return err(status, { error: sign.error })
  }
  return NextResponse.json({ url: sign.url, expiresIn: sign.expiresIn })
}

export async function cabinetDownload(
  req: NextRequest,
  audience: CabinetAudience,
  fileId: string,
) {
  const a = await actorOrResponse(audience)
  if ("response" in a) return a.response
  const { actor } = a
  const body = (await req.json().catch(() => null)) as { code?: string } | null
  const result = await withPg(async (client) => {
    const gate = await privilegeOrResponse(client, actor, "read")
    if ("response" in gate) return gate
    const unlock = await unlockOrResponse(client, actor, req)
    if ("response" in unlock) return unlock
    return {
      kind: "done" as const,
      sign: await signCabinetFile(client, actor, {
        fileId,
        mode: "download",
        code: body?.code ?? null,
        req,
      }),
    }
  })
  if (!result) return serverError()
  if ("response" in result) return result.response
  const { sign } = result
  if (!sign.ok) {
    const status =
      sign.error === "file_not_found"
        ? 404
        : sign.error === "totp_enrollment_required"
          ? 409
          : sign.error === "invalid_code"
            ? 401
            : sign.error === "storage_not_configured"
              ? 503
              : 502
    return err(status, { error: sign.error })
  }
  return NextResponse.json({ url: sign.url, expiresIn: sign.expiresIn })
}
