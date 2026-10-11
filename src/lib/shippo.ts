// Shippo rate quotes. The key is read from SHIPPO_API_KEY (live) or SHIPPO_TEST_API (test),
// so going live is an env swap — no code change.

const BASE = "https://api.goshippo.com"

export const shippoKey = () => process.env.SHIPPO_API_KEY || process.env.SHIPPO_TEST_API || ""
export const shippoIsTest = () => !process.env.SHIPPO_API_KEY

export type ShippoRate = { provider: string; service: string; cents: number; days: number | null }

const ORIGIN = {
  name: "All About Pawz",
  street1: process.env.SHIP_FROM_STREET || "699 Waring Rd",
  city: process.env.SHIP_FROM_CITY || "Memphis",
  state: process.env.SHIP_FROM_STATE || "TN",
  zip: process.env.SHIP_FROM_ZIP || "38117",
  country: "US",
}

export async function shippoRates(input: { toZip: string; weightLb: number; lengthIn?: number; widthIn?: number; heightIn?: number }): Promise<ShippoRate[]> {
  const key = shippoKey()
  if (!key) throw new Error("shippo_not_configured")
  const res = await fetch(`${BASE}/shipments/`, {
    method: "POST",
    headers: { Authorization: `ShippoToken ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      address_from: ORIGIN,
      address_to: { name: "Customer", street1: "1 Main St", zip: input.toZip, country: "US" },
      parcels: [{
        length: String(input.lengthIn ?? 12), width: String(input.widthIn ?? 9), height: String(input.heightIn ?? 4),
        distance_unit: "in", weight: (Math.round(Math.max(0.1, input.weightLb) * 100) / 100).toFixed(2), mass_unit: "lb",
      }],
      async: false,
    }),
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`shippo_${res.status}`)
  const j = await res.json()
  return ((j.rates || []) as any[])
    .map((r) => ({ provider: r.provider, service: r.servicelevel?.name || "", cents: Math.round(Number(r.amount) * 100), days: r.estimated_days ?? null }))
    .filter((r) => Number.isFinite(r.cents) && r.cents > 0)
    .sort((a, b) => a.cents - b.cents)
}
