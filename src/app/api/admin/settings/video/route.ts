import { NextRequest, NextResponse } from "next/server"
import { requireModuleApi } from "@/lib/admin/modules"
import { resolveTenantId } from "@/lib/admin-api"
import { withPg } from "@/lib/crm/enterprise"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import {
  requestIp,
  requestUserAgent,
  writeTelemedAudit,
} from "@/lib/telemedicine/audit"
import {
  clearVideoSettings,
  getVideoSettingsState,
  saveVideoSettingsDetailed,
  VIDEO_PROVIDERS,
  type SaveVideoSettingsInput,
  type VideoProvider,
  type VideoSettingsState,
} from "@/lib/telemedicine/video"
import {
  DEFAULT_CONSULT_FEE_CENTS,
  getConsultFeeState,
  isValidConsultFeeCents,
  setConsultFeeCents,
  type ConsultFeeState,
} from "@/lib/telemedicine/pricing"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/admin/settings/video — §2.4.1's admin plug for telemedicine video.
//
// GET returns the tenant's settings STATE only: provider, enabled,
// whether the active provider's credential set is complete, and a
// last-4 mask per credential field (the franchise email-settings
// precedent). Credential VALUES are never returned by this route.
//
// PUT saves the provider choice, the enabled switch, and any non-blank
// credential fields. Blank credential fields keep the stored values.
// DELETE removes the tenant's whole video settings row.
//
// Consult pricing rides this surface too (owner ruling 2026-10-16):
// GET returns the tenant's consult-fee state under `pricing`, and a PUT
// body may carry consultFeeCents (whole cents) to set the admin's price
// for new bookings, or null to clear it back to the default. The fee
// itself lives in telemedicine/pricing.ts (app_settings pattern,
// per-tenant); booking stamps it onto each new session record.
//
// Both mutations write telemed_audit_log through the telemedicine
// trail's own writer. Their details carry provider + enabled + field
// NAMES only — never a credential value and never a mask.
// ============================================================================

const badRequest = (error: string) =>
  NextResponse.json({ ok: false, error }, { status: 400 })

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function credentialGroup(
  body: Record<string, unknown>,
  key: "zoom" | "google",
): { group?: Record<string, unknown> } | { error: string } {
  const value = body[key]
  if (value === undefined) return {}
  if (!isRecord(value)) return { error: `${key} must be an object when provided.` }
  return { group: value }
}

type CredentialFields =
  | { values: Record<string, string | undefined> }
  | { error: string }

function readCredentialGroup(
  group: Record<string, unknown> | undefined,
  fields: string[],
): CredentialFields {
  if (!group) return { values: {} }
  const values: Record<string, string | undefined> = {}
  for (const field of fields) {
    const value = group[field]
    if (value !== undefined && typeof value !== "string") {
      return { error: `${field} must be a string when provided.` }
    }
    values[field] = value as string | undefined
  }
  return { values }
}

function parseSaveInput(
  body: unknown,
  tenantId: string,
): { input: SaveVideoSettingsInput } | { error: string } {
  if (!isRecord(body)) return { error: "Request body must be a JSON object." }

  const input: SaveVideoSettingsInput = { tenantId }
  if (body.provider !== undefined) {
    if (
      body.provider !== null &&
      !VIDEO_PROVIDERS.includes(body.provider as VideoProvider)
    ) {
      return { error: "provider must be zoom, google_meet, or null." }
    }
    input.provider = body.provider as VideoProvider | null
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") {
      return { error: "enabled must be true or false." }
    }
    input.enabled = body.enabled
  }

  const zoomGroup = credentialGroup(body, "zoom")
  if ("error" in zoomGroup) return zoomGroup
  const googleGroup = credentialGroup(body, "google")
  if ("error" in googleGroup) return googleGroup

  const zoomRead = readCredentialGroup(zoomGroup.group, [
    "accountId",
    "clientId",
    "clientSecret",
    "webhookSecretToken",
  ])
  if ("error" in zoomRead) return zoomRead
  const googleRead = readCredentialGroup(googleGroup.group, [
    "clientId",
    "clientSecret",
    "refreshToken",
  ])
  if ("error" in googleRead) return googleRead

  if (zoomGroup.group) {
    input.zoom = {
      accountId: zoomRead.values.accountId,
      clientId: zoomRead.values.clientId,
      clientSecret: zoomRead.values.clientSecret,
      webhookSecretToken: zoomRead.values.webhookSecretToken,
    }
  }
  if (googleGroup.group) {
    input.google = {
      clientId: googleRead.values.clientId,
      clientSecret: googleRead.values.clientSecret,
      refreshToken: googleRead.values.refreshToken,
    }
  }
  return { input }
}

function configuredCredentialFields(state: VideoSettingsState): string[] {
  const fields: string[] = []
  if (state.zoom.accountId.configured) fields.push("zoom_account_id")
  if (state.zoom.clientId.configured) fields.push("zoom_client_id")
  if (state.zoom.clientSecret.configured) fields.push("zoom_client_secret")
  if (state.zoom.webhookSecretToken.configured) fields.push("zoom_webhook_secret_token")
  if (state.google.clientId.configured) fields.push("google_client_id")
  if (state.google.clientSecret.configured) fields.push("google_client_secret")
  if (state.google.refreshToken.configured) fields.push("google_refresh_token")
  return fields
}

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("administration", "read")
  if (gate) return gate

  const tenantId = resolveTenantId(req)
  const result = await withPg(async (client) => {
    const settings = await getVideoSettingsState(client, tenantId)
    if (!settings) return null
    // Consult pricing rides this surface (owner ruling 2026-10-16: the
    // fee is the admin's setting): the fee in force for new bookings,
    // whether an admin has set it, and the built-in default it falls
    // back to until set.
    const pricing = await getConsultFeeState(client, tenantId)
    return { settings, pricing }
  })
  if (!result) {
    return NextResponse.json(
      { ok: false, error: "Database unavailable." },
      { status: 503 },
    )
  }
  return NextResponse.json({
    ok: true,
    settings: result.settings,
    pricing: {
      consultFeeCents: result.pricing.feeCents,
      consultFeeIsSet: result.pricing.isSet,
      consultFeeSource: result.pricing.source,
      defaultConsultFeeCents: DEFAULT_CONSULT_FEE_CENTS,
    },
  })
}

export async function PUT(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write")
  if (gate) return gate

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return badRequest("Invalid request body.")
  }
  const tenantId = resolveTenantId(req)
  const parsed = parseSaveInput(body, tenantId)
  if ("error" in parsed) return badRequest(parsed.error)

  // Consult pricing (optional in this body; absent = unchanged):
  //   number → set the tenant's consult fee (validated whole cents)
  //   null   → clear it, so the default price applies again
  const feeField = isRecord(body) ? body.consultFeeCents : undefined
  if (
    feeField !== undefined &&
    feeField !== null &&
    !isValidConsultFeeCents(feeField)
  ) {
    return badRequest(
      "consultFeeCents must be a whole number of cents between 100 and 1000000, or null to clear it.",
    )
  }

  const actorId = await getActorIdFromRequest(req).catch(() => null)
  const result = await withPg(async (client) => {
    const saved = await saveVideoSettingsDetailed(client, parsed.input)
    await writeTelemedAudit(client, {
      tenantId,
      actorId,
      actorType: "admin",
      action: "video_settings.updated",
      reason: "Telemedicine video provider settings updated",
      details: {
        provider: saved.state.provider,
        enabled: saved.state.enabled,
        changedFields: saved.changedFields,
      },
      ipAddress: requestIp(req),
      userAgent: requestUserAgent(req),
    })
    let pricing: ConsultFeeState
    if (feeField !== undefined) {
      const before = await getConsultFeeState(client, tenantId)
      pricing = await setConsultFeeCents(
        client,
        tenantId,
        feeField === null ? null : Number(feeField),
      )
      await writeTelemedAudit(client, {
        tenantId,
        actorId,
        actorType: "admin",
        action: "consult_pricing.updated",
        reason:
          feeField === null
            ? "Consult fee cleared — the default price applies to new bookings"
            : "Consult fee updated — applies to new bookings only",
        details: {
          previousFeeCents: before.feeCents,
          previousSource: before.source,
          feeCents: pricing.feeCents,
          source: pricing.source,
        },
        ipAddress: requestIp(req),
        userAgent: requestUserAgent(req),
      })
    } else {
      pricing = await getConsultFeeState(client, tenantId)
    }
    return { settings: saved.state, pricing }
  })
  if (!result) {
    return NextResponse.json(
      { ok: false, error: "Database unavailable." },
      { status: 503 },
    )
  }
  return NextResponse.json({
    ok: true,
    settings: result.settings,
    pricing: {
      consultFeeCents: result.pricing.feeCents,
      consultFeeIsSet: result.pricing.isSet,
      consultFeeSource: result.pricing.source,
      defaultConsultFeeCents: DEFAULT_CONSULT_FEE_CENTS,
    },
  })
}

export async function DELETE(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write")
  if (gate) return gate

  const tenantId = resolveTenantId(req)
  const actorId = await getActorIdFromRequest(req).catch(() => null)
  const result = await withPg(async (client) => {
    const before = await getVideoSettingsState(client, tenantId)
    const cleared = await clearVideoSettings(client, tenantId)
    if (cleared) {
      await writeTelemedAudit(client, {
        tenantId,
        actorId,
        actorType: "admin",
        action: "video_settings.cleared",
        reason: "Telemedicine video provider settings cleared",
        details: {
          provider: before.provider,
          enabled: before.enabled,
          clearedFields: configuredCredentialFields(before),
        },
        ipAddress: requestIp(req),
        userAgent: requestUserAgent(req),
      })
    }
    return { cleared, settings: await getVideoSettingsState(client, tenantId) }
  })
  if (!result) {
    return NextResponse.json(
      { ok: false, error: "Database unavailable." },
      { status: 503 },
    )
  }
  return NextResponse.json({ ok: true, cleared: result.cleared, settings: result.settings })
}
