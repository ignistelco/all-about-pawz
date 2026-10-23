import { repo } from "@/lib/repo"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"

// ---------------------------------------------------------------------------
// Slot availability — shared by booking checkout and customer reschedule.
// One definition of "this time is open", enforced server-side at write time.
// Operating hours edited via the org quick actions land in
// crm_operating_hours: when a row exists for a weekday it governs that day
// (closed flag + open/close window). Weekdays without a row — and any read
// failure — fall back to the salon's defaults: 7:00 AM – 6:00 PM, closed
// Mondays. 120-minute standard groom duration; existing bookings and
// blocked times occupy the day.
//
// BOOKING-WINDOW RULES (census B4.2 — the stored-but-unread settings):
// booking_max_horizon_days + booking_turnaround_buffer_minutes are tenant
// configuration written by the Booking Rules settings screen into the
// same store the fee rules read (public.cms_global_content, locale
// 'en-US'; src/lib/crm/booking-fees.ts is the sibling consumer). Until
// this change NOTHING read them — a tenant could store a 30-day horizon
// and customers could still book a year out; a stored turnaround buffer
// changed no slot. Enforcement discipline matches the fee rules exactly:
// stored rows only, read by tenant; an UNSET key means NO constraint
// (the settings UI's 90/15 are form defaults, not enforcement). A stored
// horizon caps how far ahead a date is bookable, in both the day grid
// and the write-time check; a stored buffer widens every existing
// booking's occupied window by that many minutes on both sides, so
// back-to-back appointments keep the turnaround gap the tenant set.
// ---------------------------------------------------------------------------

const OPEN_MIN = 7 * 60
const CLOSE_MIN = 18 * 60
const DEFAULT_DURATION = 120

type HoursRow = { opens: number | null; closes: number | null; closed: boolean }
let hoursCache: { at: number; byDow: Map<number, HoursRow> } | null = null

function hhmmToMin(t: string | null): number | null {
  if (!t) return null
  const [h, m] = String(t).split(":").map((x) => parseInt(x, 10))
  if (!Number.isFinite(h)) return null
  return h * 60 + (Number.isFinite(m) ? m : 0)
}

async function loadHoursForDay(dow: number): Promise<HoursRow | null> {
  try {
    if (!hoursCache || Date.now() - hoursCache.at > 60_000) {
      const raw = await pgQuery<{ location_id: string; day_of_week: number; opens_at: string | null; closes_at: string | null; is_closed: boolean }>(
        `SELECT location_id, day_of_week, opens_at, closes_at, is_closed
           FROM public.crm_operating_hours
          WHERE tenant_id = $1
          ORDER BY created_at ASC`,
        [TENANT_ID()],
      )
      const byDow = new Map<number, HoursRow>()
      if (raw.length) {
        const loc = raw[0].location_id
        for (const r of raw) {
          if (r.location_id !== loc) continue
          byDow.set(Number(r.day_of_week), { opens: hhmmToMin(r.opens_at), closes: hhmmToMin(r.closes_at), closed: r.is_closed === true })
        }
      }
      hoursCache = { at: Date.now(), byDow }
    }
    return hoursCache.byDow.get(dow) ?? null
  } catch {
    return null
  }
}

// ── Booking-window rules (census B4.2) ────────────────────────────────────
type BookingWindowRules = { maxHorizonDays: number | null; turnaroundBufferMinutes: number }
let windowRulesCache: { at: number; rules: BookingWindowRules } | null = null

async function loadBookingWindowRules(): Promise<BookingWindowRules> {
  if (windowRulesCache && Date.now() - windowRulesCache.at <= 60_000) return windowRulesCache.rules
  let rules: BookingWindowRules = { maxHorizonDays: null, turnaroundBufferMinutes: 0 }
  try {
    const rows = await pgQuery<{ content_key: string; value_text: string | null }>(
      `SELECT content_key, value_text FROM public.cms_global_content
        WHERE tenant_id = $1 AND locale = 'en-US'
          AND content_key IN ('booking_max_horizon_days', 'booking_turnaround_buffer_minutes')`,
      [TENANT_ID()],
    )
    const map = new Map(rows.map((r) => [r.content_key, r.value_text]))
    const pos = (k: string): number | null => {
      const raw = map.get(k)
      if (raw === undefined || raw === null || String(raw).trim() === "") return null
      const v = Number(raw)
      return Number.isFinite(v) && v > 0 ? v : null
    }
    rules = {
      maxHorizonDays: pos("booking_max_horizon_days"),
      turnaroundBufferMinutes: pos("booking_turnaround_buffer_minutes") ?? 0,
    }
  } catch { /* read failure → no constraint, the engine's fail-soft posture */ }
  windowRulesCache = { at: Date.now(), rules }
  return rules
}

/** Whole calendar days from today (local) to a YYYY-MM-DD date. */
function daysFromToday(date: string): number {
  const [y, m, d] = date.split("-").map((x) => parseInt(x, 10))
  const now = new Date()
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((Date.UTC(y, m - 1, d) - todayUtc) / 86_400_000)
}

function beyondHorizon(date: string, rules: BookingWindowRules): boolean {
  return rules.maxHorizonDays !== null && daysFromToday(date) > rules.maxHorizonDays
}

export function parseTimeToMin(t: string): number {
  const m = String(t || "").match(/^(\d+):(\d+)\s*(AM|PM)$/i)
  if (!m) return -1
  let h = parseInt(m[1])
  const min = parseInt(m[2])
  const ap = m[3].toUpperCase()
  if (ap === "PM" && h !== 12) h += 12
  if (ap === "AM" && h === 12) h = 0
  return h * 60 + min
}

export type SlotCheck =
  | { ok: true }
  | { ok: false; reason: string }

export type DayAvailability =
  | { date: string; closed: true; times: []; reason: string }
  | { date: string; closed: false; times: string[]; duration: number }

function minToTime(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  const ap = h >= 12 ? "PM" : "AM"
  const h12 = h % 12 || 12
  return `${h12}:${String(m).padStart(2, "0")} ${ap}`
}

/**
 * The day's open start times — the list form of checkSlotAvailable, for
 * surfaces that render availability instead of validating one pick
 * (Pawzsly Book mode). Same hours resolution (crm_operating_hours when
 * the owner has set it, salon defaults otherwise) and the same occupancy
 * sources (bookings + blocked_times) the booking flow reads.
 */
export async function getDayAvailability(date: string, duration = DEFAULT_DURATION): Promise<DayAvailability> {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { date, closed: true, times: [], reason: "Invalid date" }
  }
  const rules = await loadBookingWindowRules()
  if (beyondHorizon(date, rules)) {
    return { date, closed: true, times: [], reason: `Bookings open ${rules.maxHorizonDays} days ahead` }
  }
  const day = new Date(`${date}T00:00:00`).getDay()

  const hours = await loadHoursForDay(day)
  if (hours?.closed) return { date, closed: true, times: [], reason: "Closed that day" }
  if (!hours && day === 1) return { date, closed: true, times: [], reason: "Closed Mondays" }
  const openMin = hours?.opens ?? OPEN_MIN
  const closeMin = hours?.closes ?? CLOSE_MIN

  let bookings: any[] = []
  let blocked: any[] = []
  try {
    bookings = ((await repo.list("bookings")) as any[]).filter(
      (b) => b.date === date && !["CANCELLED", "CANCELED"].includes(String(b.status || "").toUpperCase()),
    )
    blocked = ((await repo.list("blocked_times")) as any[]).filter((b) => b.date === date)
  } catch { /* read failure → show the full grid rather than invent scarcity */ }

  const occupied: [number, number][] = []
  for (const b of bookings) {
    const start = parseTimeToMin(b.time || "9:00 AM")
    if (start < 0) continue
    const dur = parseInt(b.durationMinutes || String(DEFAULT_DURATION))
    const durMin = Number.isFinite(dur) && dur > 0 ? dur : DEFAULT_DURATION
    // The tenant's turnaround buffer widens the booking's occupied
    // window on both sides — the next appointment cannot start until
    // the buffer after this one has elapsed (census B4.2).
    occupied.push([start - rules.turnaroundBufferMinutes, start + durMin + rules.turnaroundBufferMinutes])
  }
  for (const bt of blocked) {
    if (bt.startTime && bt.endTime) {
      const bStart = parseTimeToMin(bt.startTime)
      const bEnd = parseTimeToMin(bt.endTime)
      if (bStart >= 0 && bEnd > bStart) occupied.push([bStart, bEnd])
    } else {
      return { date, closed: true, times: [], reason: (bt.reason as string) || "Blocked" }
    }
  }

  const times: string[] = []
  for (let start = openMin; start < closeMin; start += 30) {
    const end = start + duration
    if (end > closeMin) break
    if (!occupied.some(([oStart, oEnd]) => start < oEnd && end > oStart)) {
      times.push(minToTime(start))
    }
  }
  return { date, closed: false, times, duration }
}

// Is (date, time) bookable right now? excludeBookingId lets a reschedule
// re-check the customer's own existing slot without colliding with itself.
export async function checkSlotAvailable(
  date: string,
  time: string,
  excludeBookingId?: string | null,
): Promise<SlotCheck> {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, reason: "Pick a valid date." }
  const rules = await loadBookingWindowRules()
  if (beyondHorizon(date, rules)) {
    return { ok: false, reason: `Bookings open ${rules.maxHorizonDays} days ahead — pick a sooner date.` }
  }
  const day = new Date(`${date}T00:00:00`).getDay()

  // crm_operating_hours row for this weekday (when the owner has set one)
  // overrides the defaults below.
  const hours = await loadHoursForDay(day)
  if (hours?.closed) return { ok: false, reason: "We're closed that day." }
  const openMin = hours?.opens ?? OPEN_MIN
  const closeMin = hours?.closes ?? CLOSE_MIN

  const start = parseTimeToMin(time)
  if (start < openMin) return { ok: false, reason: "Pick a valid time." }
  const end = start + DEFAULT_DURATION
  if (end > closeMin) return { ok: false, reason: "That time is too late in the day for a full groom." }

  if (!hours && day === 1) return { ok: false, reason: "We're closed on Mondays." }

  let bookings: any[] = []
  let blocked: any[] = []
  try {
    bookings = ((await repo.list("bookings")) as any[]).filter(
      (b) => b.date === date && !["CANCELLED", "CANCELED"].includes(String(b.status || "").toUpperCase()) && b.id !== excludeBookingId,
    )
    blocked = ((await repo.list("blocked_times")) as any[]).filter((b) => b.date === date)
  } catch { /* read failure → conservative continue */ }

  for (const b of bookings) {
    const oStart = parseTimeToMin(b.time || "9:00 AM")
    if (oStart < 0) continue
    const oEnd = oStart + DEFAULT_DURATION
    // Turnaround buffer (census B4.2): the candidate must clear the
    // stored buffer on BOTH sides of the existing booking.
    if (start < oEnd + rules.turnaroundBufferMinutes && end > oStart - rules.turnaroundBufferMinutes) {
      return { ok: false, reason: "That time was just taken — please pick another." }
    }
  }

  for (const bt of blocked) {
    if (bt.startTime && bt.endTime) {
      const bStart = parseTimeToMin(bt.startTime)
      const bEnd = parseTimeToMin(bt.endTime)
      if (bStart >= 0 && bEnd > bStart && start < bEnd && end > bStart) {
        return { ok: false, reason: "That time is blocked — please pick another." }
      }
    } else {
      return { ok: false, reason: (bt.reason as string) || "We're unavailable that day." }
    }
  }

  return { ok: true }
}
