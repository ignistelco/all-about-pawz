// Delivery-window estimates for the PDP. Lead times are per supplier; unknown
// suppliers get the global default and are flagged for review rather than
// silently guessed. The buyer's zip does not move the range in v1.

export type LeadTime = { min: number; max: number; reviewed: boolean }

const CJ_IDS = new Set(["cj-dropshipping", "cj"])

export function leadTimeFor(supplierId: string | null, supplierName: string | null): LeadTime {
  if (!supplierId) return { min: 2, max: 4, reviewed: true } // ships from the Memphis store
  if (CJ_IDS.has(supplierId)) return { min: 7, max: 12, reviewed: true }
  if ((supplierName || "").toLowerCase().includes("pet drop shipper")) return { min: 7, max: 14, reviewed: true }
  return { min: 7, max: 14, reviewed: false }
}

const CT = "America/Chicago"

function ctParts(d: Date) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: CT, hour: "numeric", hour12: false, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit" })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  return { hour: Number(p.hour) % 24, y: Number(p.year), m: Number(p.month), d: Number(p.day) }
}

/** Dates are returned as YYYY-MM-DD (Central calendar days). */
export function deliveryWindow(lead: LeadTime, cutoffHour = 14, now = new Date()) {
  const c = ctParts(now)
  const base = Date.UTC(c.y, c.m - 1, c.d)
  const extra = c.hour >= cutoffHour ? 1 : 0
  const at = (days: number) => {
    const dt = new Date(base + (days + extra) * 86_400_000)
    if (dt.getUTCDay() === 0) dt.setUTCDate(dt.getUTCDate() + 1) // no Sunday delivery
    return dt.toISOString().slice(0, 10)
  }
  return { earliest: at(lead.min), latest: at(lead.max), pastCutoff: extra === 1 }
}

export const isUsZip = (z: string) => /^\d{5}$/.test(z)
