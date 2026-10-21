// Browser-side PayPal helpers: the public config (GET /api/paypal/config)
// and the PayPal JS SDK loader (script tag keyed by the client-id from the
// config — @paypal/paypal-js is not a dependency of this app).
//
// Everything PayPal is config-gated: until PAYPAL_CLIENT_ID /
// PAYPAL_CLIENT_SECRET are set on the server, the config reports
// enabled:false and every PayPal surface stays hidden.

export type PaypalPublicConfig = { enabled: boolean; clientId: string | null }

let configPromise: Promise<PaypalPublicConfig> | null = null

export function fetchPaypalConfig(): Promise<PaypalPublicConfig> {
  if (!configPromise) {
    configPromise = fetch("/api/paypal/config")
      .then((r) => (r.ok ? r.json() : { enabled: false, clientId: null }))
      .catch(() => ({ enabled: false, clientId: null }))
  }
  return configPromise
}

declare global {
  interface Window {
    paypal?: any
  }
}

let sdkPromise: Promise<any> | null = null

export function loadPaypalSdk(clientId: string): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("PayPal SDK requires a browser."))
  if (window.paypal?.Buttons) return Promise.resolve(window.paypal)
  if (sdkPromise) return sdkPromise
  sdkPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-paypal-sdk]")
    if (existing) {
      existing.addEventListener("load", () => resolve(window.paypal))
      existing.addEventListener("error", () => reject(new Error("PayPal SDK failed to load.")))
      if (window.paypal?.Buttons) resolve(window.paypal)
      return
    }
    const script = document.createElement("script")
    script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=USD&intent=capture`
    script.async = true
    script.setAttribute("data-paypal-sdk", "true")
    script.onload = () => resolve(window.paypal)
    script.onerror = () => reject(new Error("PayPal SDK failed to load."))
    document.head.appendChild(script)
  })
  return sdkPromise
}
