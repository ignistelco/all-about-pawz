import "server-only"

// PayPal Checkout (Orders v2) — server side.
//
// THE credential gate is this module: every PayPal surface (config,
// quick checkout, the custom checkout method, the webhook) resolves
// its credentials through resolvePaypalConfig() — ONE definition.
// Sources, in the platform's settings posture (app_settings wins, env
// is the fallback — the shipping settings pattern):
//   app_settings: paypal.client_id / paypal.client_secret /
//                 paypal.webhook_id / paypal.env /
//                 paypal.checkout_enabled
//   env:          PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET /
//                 PAYPAL_WEBHOOK_ID / PAYPAL_ENV = "live" | "sandbox"
// EXCEPTION: paypal.checkout_enabled (the shopper gate) reads
// app_settings ONLY and fails closed — no row, or a row other than
// "true", means shoppers are never offered PayPal. The env var of the
// same name is not consulted for the gate.
// Values are NEVER hardcoded; the owner's PayPal app credentials
// (creds file, "PayPal API" section: Platform Partner App /
// Client_ID / Secret_key / Webhook URL / Webhook_ID) are placed into
// one of those two stores. Until credentials exist, enabled is false,
// /api/paypal/config tells the client to disable the PayPal option
// with its reason, and the order routes 503 — the integration is
// complete and activates the moment the keys land.

import { pgQuery } from "@/lib/pg"
import { cached } from "@/lib/cache"

export type PaypalConfig = {
  clientId: string
  secret: string
  env: "live" | "sandbox"
  base: string
  enabled: boolean
  checkoutEnabled: boolean
  webhookId: string
}

/** The env-only snapshot (synchronous base of the resolved gate). */
export function paypalConfig(): PaypalConfig {
  const clientId = process.env.PAYPAL_CLIENT_ID || ""
  const secret = process.env.PAYPAL_CLIENT_SECRET || ""
  const env = (process.env.PAYPAL_ENV || "live").toLowerCase() === "sandbox" ? "sandbox" : "live"
  return {
    clientId,
    secret,
    env,
    base: env === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com",
    enabled: Boolean(clientId && secret),
    // Shopper-facing gate — FAIL-CLOSED (owner ruling): the live
    // merchant account is restricted (PayPal answers
    // PAYEE_ACCOUNT_RESTRICTED), so a shopper-started PayPal order
    // fails AFTER the shopper has chosen PayPal. The ONLY authority
    // for the shopper surfaces is the app_settings row
    // paypal.checkout_enabled, read in resolvePaypalConfig below:
    // the row must exist and equal "true". A missing row means OFF —
    // this env-only snapshot therefore reports false, and the env var
    // PAYPAL_CHECKOUT_ENABLED no longer turns shopper surfaces on.
    // The webhook and capture routes stay armed on `enabled` so
    // in-flight events keep reconciling either way.
    checkoutEnabled: false,
    webhookId: process.env.PAYPAL_WEBHOOK_ID || "",
  }
}

const PAYPAL_SETTINGS_KEYS = [
  "paypal.client_id",
  "paypal.client_secret",
  "paypal.webhook_id",
  "paypal.env",
  "paypal.checkout_enabled",
] as const

/** The resolved gate: app_settings overlay the env snapshot (cached
 *  5 min, the shipping-settings pattern) for CREDENTIALS. The shopper
 *  gate (checkoutEnabled) fails closed: it is true only when the
 *  app_settings row paypal.checkout_enabled exists and equals "true";
 *  a missing row, a false row, or a DB failure all mean PayPal is not
 *  offered to shoppers. */
export async function resolvePaypalConfig(): Promise<PaypalConfig> {
  return cached("paypal:config", 5 * 60 * 1000, async () => {
    const base = paypalConfig()
    try {
      const rows = await pgQuery<{ key: string; value: unknown }>(
        `SELECT key, value FROM app_settings WHERE key = ANY($1::text[])`,
        [PAYPAL_SETTINGS_KEYS as unknown as string[]],
      )
      const byKey = new Map(rows.map((r) => [r.key, r.value]))
      const str = (k: string): string | null => {
        const v = byKey.get(k)
        if (v == null) return null
        const s = (typeof v === "string" ? v : String(v)).trim()
        return s ? s : null
      }
      const clientId = str("paypal.client_id") || base.clientId
      const secret = str("paypal.client_secret") || base.secret
      const envRaw = (str("paypal.env") || base.env).toLowerCase()
      const env = envRaw === "sandbox" ? "sandbox" : "live"
      const checkoutRaw = str("paypal.checkout_enabled")
      return {
        clientId,
        secret,
        env,
        base: env === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com",
        enabled: Boolean(clientId && secret),
        // Fail-closed: ONLY an explicit "true" row opens the shopper
        // gate. Missing row = OFF (never the env fallback).
        checkoutEnabled: checkoutRaw === "true",
        webhookId: str("paypal.webhook_id") || base.webhookId,
      } satisfies PaypalConfig
    } catch {
      // DB failure: credentials degrade to the env snapshot, but the
      // shopper gate stays closed.
      return { ...base, checkoutEnabled: false }
    }
  })
}

let tokenCache: { token: string; expiresAt: number; key: string } | null = null

export async function paypalAccessToken(cfgIn?: PaypalConfig): Promise<string> {
  const cfg = cfgIn ?? (await resolvePaypalConfig())
  if (!cfg.enabled) throw new Error("PayPal is not configured.")
  const cacheKey = `${cfg.env}:${cfg.clientId}`
  if (tokenCache && tokenCache.key !== cacheKey) tokenCache = null
  if (tokenCache && tokenCache.expiresAt > Date.now() + 30_000) return tokenCache.token
  const res = await fetch(`${cfg.base}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  })
  if (!res.ok) throw new Error(`PayPal auth failed (${res.status})`)
  const data = (await res.json()) as { access_token: string; expires_in: number }
  tokenCache = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000, key: cacheKey }
  return data.access_token
}

export type PaypalOrderUnitInput = {
  referenceId: string
  description?: string
  amountCents: number
  /** Breakdown — when present it must sum EXACTLY to amountCents
   *  (PayPal rejects the create otherwise):
   *  itemTotal + shipping − discount = amount. Tax is NOT a breakdown
   *  line here: shop prices are tax-inclusive, and a tax_total line
   *  would ADD to the charge. */
  breakdown?: { itemTotalCents: number; shippingCents: number; discountCents: number }
}

export async function createPaypalOrder(input: {
  amountCents: number
  description: string
  referenceId: string
  /** Multi-unit create (the custom checkout's per-seller breakdown).
   *  When present it replaces the single default unit; the units'
   *  amounts must sum to amountCents. */
  units?: PaypalOrderUnitInput[]
  /** Redirect-flow targets (the custom checkout method). When set,
   *  PayPal returns the buyer to returnUrl after approval and to
   *  cancelUrl on cancel — the full redirect the research mandates,
   *  labeled as such on the page. */
  returnUrl?: string
  cancelUrl?: string
  /** The quote's delivery address, pinned as the order's ship-to so
   *  the address the shipping was RATED on is the address PayPal
   *  shows — one address truth, never the buyer's PayPal-file
   *  address silently repricing the order. */
  shipping?: {
    name: string
    addressLine1: string
    addressLine2?: string
    city: string
    state: string
    postalCode: string
  } | null
}): Promise<{ id: string; status: string; approveUrl: string | null }> {
  const cfg = await resolvePaypalConfig()
  const token = await paypalAccessToken(cfg)
  const units = input.units?.length
    ? input.units
    : [{ referenceId: input.referenceId, amountCents: input.amountCents }]
  const res = await fetch(`${cfg.base}/v2/checkout/orders`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: units.map((u) => ({
        reference_id: u.referenceId,
        ...(u.description ? { description: u.description.slice(0, 127) } : {}),
        ...(input.description && !u.description ? { description: input.description.slice(0, 127) } : {}),
        amount: {
          currency_code: "USD",
          value: (u.amountCents / 100).toFixed(2),
          ...(u.breakdown
            ? {
                breakdown: {
                  item_total: { currency_code: "USD", value: (u.breakdown.itemTotalCents / 100).toFixed(2) },
                  shipping: { currency_code: "USD", value: (u.breakdown.shippingCents / 100).toFixed(2) },
                  discount: { currency_code: "USD", value: (u.breakdown.discountCents / 100).toFixed(2) },
                },
              }
            : {}),
        },
        ...(input.shipping
          ? {
              shipping: {
                name: { full_name: input.shipping.name.slice(0, 300) },
                address: {
                  address_line_1: input.shipping.addressLine1,
                  ...(input.shipping.addressLine2 ? { address_line_2: input.shipping.addressLine2 } : {}),
                  admin_area_2: input.shipping.city,
                  admin_area_1: input.shipping.state,
                  postal_code: input.shipping.postalCode,
                  country_code: "US",
                },
              },
            }
          : {}),
      })),
      application_context: {
        brand_name: "All About Pawz",
        user_action: "PAY_NOW",
        ...(input.returnUrl ? { return_url: input.returnUrl } : {}),
        ...(input.cancelUrl ? { cancel_url: input.cancelUrl } : {}),
        ...(input.shipping ? { shipping_preference: "SET_TO_PROVIDED_ADDRESS" } : {}),
      },
    }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`PayPal order create failed (${res.status})`)
  const approve = Array.isArray(data?.links)
    ? data.links.find((l: any) => l?.rel === "approve" || l?.rel === "payer-action")
    : null
  return { id: data.id, status: data.status, approveUrl: approve?.href ?? null }
}

export async function capturePaypalOrder(paypalOrderId: string): Promise<{
  status: string
  captureId: string | null
  amountCents: number | null
  currency: string | null
  payerEmail: string | null
}> {
  const cfg = await resolvePaypalConfig()
  const token = await paypalAccessToken(cfg)
  const res = await fetch(`${cfg.base}/v2/checkout/orders/${paypalOrderId}/capture`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`PayPal capture failed (${res.status})`)
  const read = readPaypalOrder(data)
  return {
    status: read.status,
    captureId: read.captures[0]?.id ?? null,
    amountCents: read.capturedCents,
    currency: read.captureCurrency,
    payerEmail: read.payerEmail,
  }
}

export type PaypalOrderRead = {
  id: string
  status: string
  captures: { id: string; status: string; amountCents: number | null; currency: string | null }[]
  /** Sum of COMPLETED captures across ALL purchase units. */
  capturedCents: number | null
  captureCurrency: string | null
  capturePending: boolean
  captureDeclined: boolean
  payerEmail: string | null
  approveUrl: string | null
}

/** Normalize a PayPal order payload (from GET or capture) into the
 *  facts the verification core decides on. Amounts parse through
 *  exact string math — never float multiplication. */
export function readPaypalOrder(data: any): PaypalOrderRead {
  const captures: PaypalOrderRead["captures"] = []
  for (const unit of Array.isArray(data?.purchase_units) ? data.purchase_units : []) {
    for (const cap of Array.isArray(unit?.payments?.captures) ? unit.payments.captures : []) {
      const raw = cap?.amount?.value
      const cents =
        typeof raw === "string" && /^\d+(\.\d{1,2})?$/.test(raw.trim())
          ? Number(raw.trim().split(".")[0]) * 100 +
            Number(((raw.trim().split(".")[1] || "") + "00").slice(0, 2))
          : null
      captures.push({
        id: String(cap?.id || ""),
        status: String(cap?.status || ""),
        amountCents: cents,
        currency: cap?.amount?.currency_code ? String(cap.amount.currency_code) : null,
      })
    }
  }
  const completed = captures.filter((c) => c.status === "COMPLETED")
  return {
    id: String(data?.id || ""),
    status: String(data?.status || ""),
    captures,
    capturedCents: completed.length
      ? completed.reduce((n, c) => n + (c.amountCents ?? 0), 0)
      : null,
    captureCurrency: completed[0]?.currency ?? null,
    capturePending: captures.some((c) => c.status === "PENDING"),
    captureDeclined: captures.some((c) => c.status === "DECLINED" || c.status === "DENIED"),
    payerEmail: data?.payer?.email_address ?? null,
    approveUrl: Array.isArray(data?.links)
      ? (data.links.find((l: any) => l?.rel === "approve" || l?.rel === "payer-action")?.href ?? null)
      : null,
  }
}

/** Server-side order read — the ONLY source of PayPal payment truth
 *  for the return route, the status read, and webhook reconciliation
 *  (the browser's return params locate the order; this read decides
 *  what it means). */
export async function getPaypalOrder(paypalOrderId: string): Promise<PaypalOrderRead> {
  const cfg = await resolvePaypalConfig()
  const token = await paypalAccessToken(cfg)
  const res = await fetch(`${cfg.base}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`, {
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`PayPal order read failed (${res.status})`)
  return readPaypalOrder(data)
}
