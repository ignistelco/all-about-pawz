import "server-only"

// PayPal Checkout (Orders v2) — server side.
// Credentials come from the environment ONLY (Jaizon supplies the keys):
//   PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_ENV = "live" | "sandbox"
// Until they are set, paypalEnabled() is false, /api/paypal/config tells
// the client to hide the PayPal option, and the order routes 503 — the
// integration is complete and activates the moment the keys land.

export function paypalConfig() {
  const clientId = process.env.PAYPAL_CLIENT_ID || ""
  const secret = process.env.PAYPAL_CLIENT_SECRET || ""
  const env = (process.env.PAYPAL_ENV || "live").toLowerCase() === "sandbox" ? "sandbox" : "live"
  return {
    clientId,
    secret,
    env,
    base: env === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com",
    enabled: Boolean(clientId && secret),
    // Shopper-facing kill switch (2026-10-22): the live merchant account
    // is restricted (PayPal answers PAYEE_ACCOUNT_RESTRICTED), so every
    // shopper-started PayPal order fails AFTER the shopper has chosen
    // PayPal — the button renders, the checkout errors. Credentials alone
    // no longer turn the shopper surfaces on: /api/paypal/config reports
    // enabled only when PAYPAL_CHECKOUT_ENABLED="true" is also set in the
    // environment. Set it when the account restriction lifts. The webhook
    // and capture routes stay armed on `enabled` so in-flight events keep
    // reconciling either way.
    checkoutEnabled: process.env.PAYPAL_CHECKOUT_ENABLED === "true",
  }
}

let tokenCache: { token: string; expiresAt: number } | null = null

export async function paypalAccessToken(): Promise<string> {
  const cfg = paypalConfig()
  if (!cfg.enabled) throw new Error("PayPal is not configured.")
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
  tokenCache = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 }
  return data.access_token
}

export async function createPaypalOrder(input: {
  amountCents: number
  description: string
  referenceId: string
}): Promise<{ id: string; status: string }> {
  const cfg = paypalConfig()
  const token = await paypalAccessToken()
  const res = await fetch(`${cfg.base}/v2/checkout/orders`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: input.referenceId,
          description: input.description.slice(0, 127),
          amount: { currency_code: "USD", value: (input.amountCents / 100).toFixed(2) },
        },
      ],
      application_context: { brand_name: "All About Pawz", user_action: "PAY_NOW" },
    }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`PayPal order create failed (${res.status})`)
  return { id: data.id, status: data.status }
}

export async function capturePaypalOrder(paypalOrderId: string): Promise<{
  status: string
  captureId: string | null
  amountCents: number | null
  payerEmail: string | null
}> {
  const cfg = paypalConfig()
  const token = await paypalAccessToken()
  const res = await fetch(`${cfg.base}/v2/checkout/orders/${paypalOrderId}/capture`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`PayPal capture failed (${res.status})`)
  const capture = data?.purchase_units?.[0]?.payments?.captures?.[0]
  const value = capture?.amount?.value ? Math.round(Number(capture.amount.value) * 100) : null
  return {
    status: data.status,
    captureId: capture?.id ?? null,
    amountCents: value,
    payerEmail: data?.payer?.email_address ?? null,
  }
}
