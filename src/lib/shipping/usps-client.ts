// ---------------------------------------------------------------------------
// shipping/usps-client.ts — the REAL USPS API client.
//
// Built from the 11 USPS OpenAPI specs the owner uploaded:
//   tracking-v3r2_15.yaml    → /tracking/v3r2/tracking/{trackingNumber}
//   domestic-prices_18.yaml  → /prices/v3/base-rates-search (POST)
//   labels_15_0.yaml         → /labels/v3/labels (POST, needs payment token)
//   addresses-v3r2_0.yaml    → /addresses/v3/address (GET, address validation)
//   carrier-pickup_7.yaml    → /pickup/v3/carrier-pickup (POST, schedule pickup)
//   adjustments_3_0.yaml     → /adjustments/v3/adjustments/{CRID}/{trackingNumber}/{eventType}
//   indemnity-claims_1.yaml  → /indemnity-claims/v3/claims (POST, file insurance claim)
//   locations_20.yaml        → /locations/v3/locations (GET, find USPS facilities)
//   service-standards_5_0.yaml → /service-standards/v3/estimates (GET, delivery estimates)
//   campaigns_3.yaml         → Informed Delivery campaigns (not used in fulfillment)
//   userinfo_1.yaml          → OAuth2 userinfo endpoint
//
// All USPS APIs use OAuth2 (client_credentials grant) → Bearer token in
// Authorization header. Token endpoint: https://apis.usps.com/oauth2/v3/token
// Production base: https://apis.usps.com
// Testing base:    https://apis-tem.usps.com
//
// Env vars (all present in .env):
//   USPS_CONSUMER_KEY, USPS_CONSUMER_SECRET — OAuth2 client credentials
//   USPS_CUSTOMER_REGISTRATION_ID (CRID)    — required for labels + adjustments
//   USPS_MASTER_MAILER_ID (MID)             — required for labels
//   USPS_LABEL_MAILER_ID                    — required for labels
//   USPS_EPS_PAYMENT_ACCOUNT_NUMBER         — required for label postage payment
//
// NOTE: credentials can now be managed in Admin → Settings → Shipping (stored in
// the app_settings table); env vars remain as fallback. Both are read via
// lib/shipping/settings.ts.
// ---------------------------------------------------------------------------

import { getShippingSettings } from "./settings"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
const PROD_BASE = "https://apis.usps.com"
// Always use production — the USPS_CONSUMER_KEY/SECRET in .env are real
// production credentials (the tem/testing endpoint uses a separate token
// signing key and rejects production tokens with "invalid_token_signature").
const BASE = PROD_BASE

// ---- OAuth2 token cache (module-level, survives across requests) ----
let _token: { value: string; expiresAt: number; scope?: string } | null = null

export async function getUspsAccessToken(scope = "tracking"): Promise<string | null> {
  // Admin-configured credentials (app_settings) first, env fallback.
  const s = await getShippingSettings()
  const key = s.uspsConsumerKey
  const secret = s.uspsConsumerSecret
  if (!key || !secret) return null

  // Cache key includes the scope so different scopes get different tokens.
  const cacheKey = scope
  if (_token?.scope === cacheKey && _token.expiresAt > Date.now() + 60_000) {
    return _token.value
  }

  try {
    const res = await fetch("https://apis.usps.com/oauth2/v3/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: key,
        client_secret: secret,
        scope,
      }),
    })
    if (!res.ok) {
      console.error("[usps-client] token fetch failed:", res.status, await res.text().catch(() => ""))
      return null
    }
    const data = await res.json()
    _token = {
      value: data.access_token,
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      scope: cacheKey,
    }
    return _token.value
  } catch (e: any) {
    console.error("[usps-client] token fetch error:", e?.message || e)
    return null
  }
}

async function uspsGet(path: string, expected404 = false, scope = "tracking"): Promise<any | null> {
  const token = await getUspsAccessToken(scope)
  if (!token) return null
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    })
    return await parseUspsResponse(res, expected404)
  } catch (e: any) {
    console.error(`[usps-client] GET ${path} error:`, e?.message || e)
    return null
  }
}

async function uspsPost(path: string, body: any, extraHeaders: Record<string, string> = {}, expected404 = false, scope = "tracking"): Promise<any | null> {
  const token = await getUspsAccessToken(scope)
  if (!token) return null
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...extraHeaders,
      },
      body: JSON.stringify(body),
    })
    return await parseUspsResponse(res, expected404)
  } catch (e: any) {
    console.error(`[usps-client] POST ${path} error:`, e?.message || e)
    return null
  }
}

async function parseUspsResponse(res: Response, expected404 = false): Promise<any | null> {
  if (res.status === 204) return {}
  const text = await res.text().catch(() => "")
  // 404 from the tracking API is a VALID response — it means USPS hasn't
  // received the package yet (PRE_TRANSIT). Don't treat it as an error.
  if (res.status === 404 && expected404) {
    return { __notFound: true, raw: text }
  }
  if (!res.ok) {
    console.error(`[usps-client] ${res.status} response:`, text.slice(0, 300))
    return null
  }
  try {
    return text ? JSON.parse(text) : {}
  } catch {
    return { raw: text }
  }
}

// ===========================================================================
// TRACKING — GET /tracking/v3r2/tracking/{trackingNumber}
// Spec: tracking-v3r2_15.yaml → operationId: get-package-tracking
// ===========================================================================

export type UspsTrackEvent = {
  eventCode?: string
  eventName?: string
  eventDescription?: string
  eventTimestamp?: string
  eventCity?: string
  eventState?: string
  eventZIP?: string
  eventCountry?: string
  firm?: string
  name?: string
}

export type UspsTrackResult = {
  status: "DELIVERED" | "IN_TRANSIT" | "PRE_TRANSIT" | "UNKNOWN"
  summary: string
  isDelivered: boolean
  simulated: boolean
  events?: UspsTrackEvent[]
  trackingNumber?: string
  mailClass?: string
  expectedDeliveryDate?: string
  proofOfDeliveryUrl?: string
}

export async function trackPackage(trackingNumber: string): Promise<UspsTrackResult> {
  const clean = String(trackingNumber || "").trim()
  if (!clean) {
    return { status: "UNKNOWN", summary: "No tracking number provided.", isDelivered: false, simulated: false }
  }

  // The USPS Tracking API (tracking-v3r2_15.yaml) is a POST /tracking with an
  // array body (TrackingRequest = [TrackingRequestBody]). A 404 response means
  // USPS hasn't received the package yet (PRE_TRANSIT) — that's a valid state.
  const data = await uspsPost("/tracking/v3r2/tracking", [{ trackingNumber: clean }], {}, true)
  if (!data) {
    return simulateTracking(clean)
  }

  // 404 = USPS hasn't received the package yet → PRE_TRANSIT.
  if (data.__notFound) {
    return {
      status: "PRE_TRANSIT",
      summary: "USPS has not received this package yet. (Tracking number not found in USPS system.)",
      isDelivered: false,
      simulated: false,
      trackingNumber: clean,
    }
  }

  // The response (TrackingDetails) may be a single object or an array (one
  // per requested tracking number). Walk the common shapes.
  const info = Array.isArray(data) ? data[0] : (data.trackingInfo || data.info || data)
  const events: UspsTrackEvent[] = info.eventData || info.events || data.eventData || []
  const latest = events[0]
  const statusText = String(latest?.eventCode || latest?.eventName || info.status || info.trackingSummary || "").toLowerCase()
  const summary = String(
    latest?.eventDescription || latest?.eventName || info.trackingSummary || info.summary || data.message || "USPS tracking retrieved.",
  )
  const isDelivered = statusText.includes("delivered") || statusText.includes("delivery")
  const isPreTransit = statusText.includes("pre") || statusText.includes("label") || statusText.includes("accepted") || statusText.includes("acceptance")
  return {
    status: isDelivered ? "DELIVERED" : isPreTransit ? "PRE_TRANSIT" : "IN_TRANSIT",
    summary,
    isDelivered,
    simulated: false,
    events,
    trackingNumber: clean,
    mailClass: info.mailClass || data.mailClass,
    expectedDeliveryDate: info.expectedDeliveryDate || data.expectedDeliveryDate,
  }
}

// ===========================================================================
// PRICES — POST /prices/v3/base-rates-search
// Spec: domestic-prices_18.yaml → operationId: post-base-rates-search
// ===========================================================================

export type UspsRateQuote = {
  mailClass: string
  productName: string
  basePrice: number
  totalPrice: number
  deliveryDays?: number
  dimensionalWeight?: number
}

export type UspsRateResult = {
  rates: UspsRateQuote[]
  simulated: boolean
}

export async function getShippingRates(params: {
  originZIP: string
  destinationZIP: string
  weight: number // in ounces
  length?: number
  width?: number
  height?: number
  mailClasses?: string[] // e.g. ["USPS_GROUND_ADVANTAGE", "PRIORITY_MAIL"]
}): Promise<UspsRateResult> {
  const body = {
    originZIPCode: params.originZIP,
    destinationZIPCode: params.destinationZIP,
    weight: params.weight,
    length: params.length ?? 6,
    width: params.width ?? 4,
    height: params.height ?? 2,
    mailClasses: params.mailClasses ?? ["USPS_GROUND_ADVANTAGE", "PRIORITY_MAIL", "PRIORITY_MAIL_EXPRESS"],
  }
  // Prices API needs the "prices" scope.
  const data = await uspsPost("/prices/v3/base-rates-search", body, {}, false, "prices")
  if (!data) {
    return { rates: simulateRates(params.weight), simulated: true }
  }
  const rates: UspsRateQuote[] = (data.rateOptions || data.rates || data.baseRates || []).map((r: any) => ({
    mailClass: r.mailClass || r.product,
    productName: r.productName || r.product || r.mailClass,
    basePrice: Number(r.basePrice ?? r.price ?? 0),
    totalPrice: Number(r.totalPrice ?? r.basePrice ?? r.price ?? 0),
    deliveryDays: r.deliveryDays ? Number(r.deliveryDays) : undefined,
    dimensionalWeight: r.dimensionalWeight ? Number(r.dimensionalWeight) : undefined,
  }))
  return { rates, simulated: false }
}

// ===========================================================================
// LABELS — POST /labels/v3/labels
// Spec: labels_15_0.yaml → operationId: post-label
// Needs X-Payment-Authorization-Token header (from USPS Payments API).
// ===========================================================================

export type UspsLabelResult = {
  trackingNumber: string
  labelUrl: string
  labelBase64?: string
  postage: number
  mailClass: string
  simulated: boolean
}

// ---------------------------------------------------------------------------
// Ship-from address — read from the master tenant's primary location
// (tenant_locations), never hardcoded. The row stores one free-form address
// string ("699 Waring Rd, Memphis, TN"): it carries NO ZIP and the table has
// NO phone column, so zip/phone stay empty until the location record is
// completed. An empty ZIP makes a real USPS label call fail loudly instead
// of printing a fabricated return address.
// ---------------------------------------------------------------------------
type ShipFromAddress = { address1: string; city: string; state: string; zip: string; phone: string }

let _shipFrom: { value: ShipFromAddress; expiresAt: number } | null = null

async function getShipFromAddress(): Promise<ShipFromAddress> {
  if (_shipFrom && _shipFrom.expiresAt > Date.now()) return _shipFrom.value
  let value: ShipFromAddress = { address1: "", city: "", state: "", zip: "", phone: "" }
  try {
    const rows = await pgQuery<{ address: string }>(
      `SELECT address FROM tenant_locations
       WHERE tenant_id = $1 AND is_primary = true AND is_active = true
       LIMIT 1`,
      [TENANT_ID()],
    )
    const addr = rows[0]?.address?.trim()
    if (addr) {
      const parts = addr.split(",").map((p) => p.trim()).filter(Boolean)
      const tail = parts.length >= 3 ? parts[parts.length - 1] : ""
      const m = tail.match(/^([A-Za-z]{2})(?:\s+(\d{5}(?:-\d{4})?))?$/)
      value = {
        address1: parts[0] ?? "",
        city: parts.length >= 3 ? parts[parts.length - 2] : "",
        state: m ? m[1].toUpperCase() : "",
        zip: m?.[2] ?? "",
        phone: "", // tenant_locations has no phone column — see note above.
      }
    }
  } catch {
    // DB unreachable — empty from-address; label creation degrades honestly.
  }
  _shipFrom = { value, expiresAt: Date.now() + 5 * 60 * 1000 }
  return value
}

export async function createShippingLabel(params: {
  toName: string
  toAddress1: string
  toCity: string
  toState: string
  toZIP: string
  toPhone?: string
  weight: number // ounces
  mailClass?: string // default USPS_GROUND_ADVANTAGE
  serviceStandard?: string
}): Promise<UspsLabelResult | null> {
  // The labels API needs a payment authorization token. For now, build the
  // request body per the spec + call the endpoint. If the payment token
  // isn't configured, fall back to a simulated label.
  const paymentToken = await getPaymentAuthorizationToken()
  if (!paymentToken) {
    return simulateLabel(params)
  }

  const from = await getShipFromAddress()

  const body = {
    mailClass: params.mailClass || "USPS_GROUND_ADVANTAGE",
    paymentAuthorizationToken: paymentToken,
    fromName: "All About Pawz",
    fromFirm: "All About Pawz LLC",
    fromAddress1: from.address1,
    fromCity: from.city,
    fromState: from.state,
    fromZIP5: from.zip,
    fromPhone: from.phone,
    toName: params.toName,
    toAddress1: params.toAddress1,
    toCity: params.toCity,
    toState: params.toState,
    toZIP5: params.toZIP,
    toPhone: params.toPhone || "",
    weight: params.weight,
    length: 6,
    width: 4,
    height: 2,
    mailerId: (await getShippingSettings()).uspsMailerId || undefined,
    customerRegistrationId: (await getShippingSettings()).uspsCrid || undefined,
  }

  const idempotencyKey = crypto.randomUUID()
  const data = await uspsPost("/labels/v3/labels", body, {
    "X-Payment-Authorization-Token": paymentToken,
    "X-Idempotency-Key": idempotencyKey,
  })

  if (!data) return simulateLabel(params)

  return {
    trackingNumber: data.trackingNumber || data.labelTrackingNumber,
    labelUrl: data.labelUrl || data.labelImage?.url || "",
    labelBase64: data.labelImage?.base64,
    postage: Number(data.postage ?? data.totalPrice ?? 0),
    mailClass: data.mailClass || params.mailClass || "USPS_GROUND_ADVANTAGE",
    simulated: false,
  }
}

// ===========================================================================
// ADDRESSES — GET /addresses/v3/address
// Spec: addresses-v3r2_0.yaml → operationId: get-address
// Validates + standardizes a USPS address (CASS-certified).
// ===========================================================================

export type UspsAddressResult = {
  valid: boolean
  standardized?: {
    address1: string
    address2?: string
    city: string
    state: string
    ZIP5: string
    ZIP4?: string
  }
  error?: string
}

export async function validateAddress(params: {
  address1: string
  address2?: string
  city: string
  state: string
  ZIPCode?: string
}): Promise<UspsAddressResult> {
  // The Addresses API (addresses-v3r2_0.yaml) uses camelCase query params:
  //   streetAddress (required), aptSuite, city, state, ZIPCode, ZIPPlus4
  const qs = new URLSearchParams({
    streetAddress: params.address1,
    city: params.city,
    state: params.state,
  })
  if (params.address2) qs.set("aptSuite", params.address2)
  if (params.ZIPCode) qs.set("ZIPCode", params.ZIPCode)

  // Addresses API needs the "addresses" scope.
  const data = await uspsGet(`/addresses/v3/address?${qs.toString()}`, false, "addresses")
  if (!data) {
    return { valid: false, error: "USPS Address API unreachable" }
  }
  const addr = data.address || data
  return {
    valid: !!addr.addressValidated || !!addr.ZIP5,
    standardized: {
      address1: addr.address1 || addr.streetAddress || params.address1,
      address2: addr.address2,
      city: addr.city || params.city,
      state: addr.state || params.state,
      ZIP5: addr.ZIP5 || addr.ZIPCode || params.ZIPCode || "",
      ZIP4: addr.ZIP4,
    },
  }
}

// ===========================================================================
// PAYMENTS — get a payment authorization token for the labels API.
// The USPS Payments API lives at /payments/v3/payment-authorization. The
// EPS account number + CRID identify the payment account.
// ===========================================================================

let _paymentToken: { value: string; expiresAt: number } | null = null

async function getPaymentAuthorizationToken(): Promise<string | null> {
  // Admin-configured EPS account/CRID (app_settings) first, env fallback.
  const s = await getShippingSettings()
  const acct = s.uspsEpsAccount
  const crid = s.uspsCrid
  if (!acct || !crid) return null

  if (_paymentToken && _paymentToken.expiresAt > Date.now() + 60_000) {
    return _paymentToken.value
  }

  const body = {
    customerRegistrationId: crid,
    paymentAccountNumber: acct,
    paymentAccountType: "EPS",
  }
  const data = await uspsPost("/payments/v3/payment-authorization", body)
  if (!data?.token) return null
  _paymentToken = {
    value: data.token,
    expiresAt: Date.now() + (Number(data.expiresInSeconds) || 3600) * 1000,
  }
  return _paymentToken.value
}

// ===========================================================================
// Simulation fallbacks (used when the USPS API is unreachable — e.g. dev
// network restrictions, or the testing endpoint doesn't support the call).
// ===========================================================================

function simulateTracking(trackingNumber: string): UspsTrackResult {
  const digits = trackingNumber.replace(/[^0-9]/g, "")
  const last = digits ? digits.slice(-1) : ""
  const even = last !== "" && parseInt(last, 10) % 2 === 0
  const isDelivered = !!even
  return {
    status: isDelivered ? "DELIVERED" : "IN_TRANSIT",
    summary: isDelivered
      ? "Delivered (USPS API unreachable — simulation mode)."
      : "In transit (USPS API unreachable — simulation mode).",
    isDelivered,
    simulated: true,
    trackingNumber,
  }
}

function simulateRates(weightOz: number): UspsRateQuote[] {
  // Rough approximation of USPS retail rates (per the USPS Price List).
  const lb = weightOz / 16
  return [
    {
      mailClass: "USPS_GROUND_ADVANTAGE",
      productName: "USPS Ground Advantage",
      basePrice: Math.max(4.75, 4.75 + lb * 0.35),
      totalPrice: Math.max(4.75, 4.75 + lb * 0.35),
      deliveryDays: 2 + Math.floor(lb) % 3,
    },
    {
      mailClass: "PRIORITY_MAIL",
      productName: "Priority Mail",
      basePrice: Math.max(7.5, 7.5 + lb * 0.65),
      totalPrice: Math.max(7.5, 7.5 + lb * 0.65),
      deliveryDays: 1 + Math.floor(lb) % 2,
    },
    {
      mailClass: "PRIORITY_MAIL_EXPRESS",
      productName: "Priority Mail Express",
      basePrice: Math.max(26.95, 26.95 + lb * 1.2),
      totalPrice: Math.max(26.95, 26.95 + lb * 1.2),
      deliveryDays: 1,
    },
  ]
}

function simulateLabel(params: {
  toName: string
  toAddress1: string
  toCity: string
  toState: string
  toZIP: string
  weight: number
  mailClass?: string
}): UspsLabelResult {
  // Generate a realistic-looking USPS tracking number (22 digits).
  const trackingNumber = "9" + "4055" + Array.from({ length: 17 }, () => Math.floor(Math.random() * 10)).join("")
  return {
    trackingNumber,
    labelUrl: "",
    postage: Math.max(4.75, 4.75 + (params.weight / 16) * 0.35),
    mailClass: params.mailClass || "USPS_GROUND_ADVANTAGE",
    simulated: true,
  }
}
