// ============================================================================
// telemedicine/pricing.ts — the ADMIN-SET consult fee (owner ruling,
// 2026-10-16): consult pricing is set by the admin (the client) after
// her own market research. The fee is an admin-controlled setting, not
// a hardcoded price and not a schema default the business cannot move.
//
// THE SETTING (app_settings pattern, per-tenant):
//   key  telemed.consult_fee_cents:<tenant_id>   (the tenant's own row)
//   key  telemed.consult_fee_cents               (platform-wide fallback)
//   value: integer cents as jsonb.
// Until the admin sets a value, DEFAULT_CONSULT_FEE_CENTS (7500 — the
// $75 the schema used to default to) applies, so nothing breaks and
// nothing changes price on its own.
//
// THE SINGLE SOURCE: booking (customer.ts bookConsult) reads this
// setting and stamps the session's gross_consult_fee_cents at creation.
// Every display and every split downstream reads the SESSION RECORD —
// the record is the receipt of the price in force when the consult was
// booked. Changing the setting reprices future bookings only; it never
// rewrites a booked consult's fee. There is no second fee source.
//
// Fail-soft by design (the app-settings.ts doctrine): any read error,
// absent row, or malformed value resolves to the default. A settings
// outage must never take booking down or invent a price.
// ============================================================================

type PgClientLike = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: Record<string, unknown>[] }>
}

export const CONSULT_FEE_SETTING_KEY = "telemed.consult_fee_cents"

/** The pre-setting price: the schema's old DEFAULT 7500 ($75). */
export const DEFAULT_CONSULT_FEE_CENTS = 7500

/** Sanity bounds for an admin-entered fee: $1.00 – $10,000.00. */
export const CONSULT_FEE_MIN_CENTS = 100
export const CONSULT_FEE_MAX_CENTS = 1_000_000

export function consultFeeSettingKeyForTenant(tenantId: string): string {
  return `${CONSULT_FEE_SETTING_KEY}:${tenantId}`
}

export function isValidConsultFeeCents(v: unknown): v is number {
  return (
    typeof v === "number" &&
    Number.isInteger(v) &&
    v >= CONSULT_FEE_MIN_CENTS &&
    v <= CONSULT_FEE_MAX_CENTS
  )
}

/** Defensive coercion of a stored jsonb value (number or numeric string). */
function coerceFeeCents(value: unknown): number | null {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN
  return isValidConsultFeeCents(n) ? n : null
}

export interface ConsultFeeState {
  /** The fee in force for a new booking, in cents. */
  feeCents: number
  /** True when an admin has set the fee (tenant or platform row). */
  isSet: boolean
  /** Where the fee in force came from. */
  source: "tenant" | "platform" | "default"
}

/**
 * The consult fee state for a tenant: the tenant's own setting wins,
 * then the platform-wide setting, then the default. Never throws.
 */
export async function getConsultFeeState(
  client: PgClientLike,
  tenantId: string,
): Promise<ConsultFeeState> {
  try {
    const res = await client.query(
      `SELECT key, value FROM public.app_settings WHERE key = ANY($1::text[])`,
      [[consultFeeSettingKeyForTenant(tenantId), CONSULT_FEE_SETTING_KEY]],
    )
    let platform: number | null = null
    for (const row of res.rows) {
      const fee = coerceFeeCents(row.value)
      if (fee == null) continue
      if (String(row.key) === consultFeeSettingKeyForTenant(tenantId)) {
        return { feeCents: fee, isSet: true, source: "tenant" }
      }
      platform = fee
    }
    if (platform != null) {
      return { feeCents: platform, isSet: true, source: "platform" }
    }
  } catch {
    // Fail-soft: the default applies (see header).
  }
  return {
    feeCents: DEFAULT_CONSULT_FEE_CENTS,
    isSet: false,
    source: "default",
  }
}

/** The fee in force for a new booking under this tenant, in cents. */
export async function getConsultFeeCents(
  client: PgClientLike,
  tenantId: string,
): Promise<number> {
  return (await getConsultFeeState(client, tenantId)).feeCents
}

/**
 * Set (or clear, with null) the tenant's consult fee. The write is the
 * app_settings pattern: UPDATE the tenant's row, INSERT when absent.
 * Clearing deletes the tenant row so the platform/default price resumes.
 * Throws on an invalid fee — the admin surface validates first and
 * reports; a bad price is never stored.
 */
export async function setConsultFeeCents(
  client: PgClientLike,
  tenantId: string,
  feeCents: number | null,
): Promise<ConsultFeeState> {
  const key = consultFeeSettingKeyForTenant(tenantId)
  if (feeCents === null) {
    await client.query(`DELETE FROM public.app_settings WHERE key = $1`, [key])
    return getConsultFeeState(client, tenantId)
  }
  if (!isValidConsultFeeCents(feeCents)) {
    throw new Error(
      `Consult fee must be a whole number of cents between ${CONSULT_FEE_MIN_CENTS} and ${CONSULT_FEE_MAX_CENTS}.`,
    )
  }
  const jsonVal = JSON.stringify(feeCents)
  const updated = await client.query(
    `UPDATE public.app_settings
        SET value = $2::jsonb,
            description = 'Telemedicine consult fee (cents) — admin-set per tenant',
            updated_at = now()
      WHERE key = $1
      RETURNING key`,
    [key, jsonVal],
  )
  if (updated.rows.length === 0) {
    await client.query(
      `INSERT INTO public.app_settings (key, value, description, updated_at)
       VALUES ($1, $2::jsonb, 'Telemedicine consult fee (cents) — admin-set per tenant', now())`,
      [key, jsonVal],
    )
  }
  return getConsultFeeState(client, tenantId)
}
