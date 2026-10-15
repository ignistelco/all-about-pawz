// ============================================================================
// Pawzsly Book mode — deterministic booking capture.
//
// Book mode used to be stateless per message: it answered an availability
// question with the day's full slot list and forgot everything the moment
// the visitor replied. A visitor who typed "7am the 17th" — a complete
// slot selection — got the identical wall of times dumped back (Sunny's
// screenshot, 2026-10-15). This module is the memory and the manners:
//
//   • extractCapture() reads the whole conversation and fills the same
//     slots the 5-step booking flow captures (pet → breed/weight →
//     services → date → time), from the live service list and the
//     customer's pets on file. Nothing is invented: a slot is filled
//     only from words the visitor actually wrote.
//   • Presentation helpers keep time lists short — a daypart shows at
//     most a handful of times plus a count of the rest, never 19 times
//     in one paragraph.
//   • findEarliestOpenings() serves "anytime / first available / before
//     Saturday" by scanning forward day by day instead of dumping the
//     deadline day's full list.
// ============================================================================

import { getDayAvailability, parseTimeToMin } from "@/lib/booking/availability"

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]
const MONTH_LOOKUP: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
}

export type Ymd = { y: number; m: number; d: number }

export function chicagoToday(): Ymd {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago", year: "numeric", month: "numeric", day: "numeric",
  }).formatToParts(new Date())
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0)
  return { y: get("year"), m: get("month") - 1, d: get("day") }
}

export function ymdToIso({ y, m, d }: Ymd): string {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`
}

export function ymdLabel({ y, m, d }: Ymd): string {
  const dow = new Date(Date.UTC(y, m, d)).getUTCDay()
  return `${WEEKDAY_NAMES[dow]}, ${MONTH_NAMES[m]} ${d}`
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
}

export function cmpYmd(a: Ymd, b: Ymd): number {
  return a.y - b.y || a.m - b.m || a.d - b.d
}

export function addDays({ y, m, d }: Ymd, n: number): Ymd {
  const t = new Date(Date.UTC(y, m, d + n))
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() }
}

/** Resolve a calendar day from a visitor's message, or null when the
 *  message names no day. Handles "tomorrow", weekday names ("friday",
 *  "this friday"), day-of-month ("the 16th", "on the 16"), and explicit
 *  month + day ("october 16", "10/16"). Anchored to the salon's timezone. */
export function parseBookDate(message: string, today: Ymd): Ymd | null {
  const text = ` ${message.toLowerCase()} `
  if (/\btomorrow\b/.test(text)) return addDays(today, 1)
  if (/\btoday\b/.test(text)) return today

  // Explicit month + day: "october 16", "oct 16th", "10/16"
  const monthDay =
    text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/) ||
    text.match(/\b(1[0-2]|0?[1-9])\/(\d{1,2})\b/)
  if (monthDay) {
    let m: number | undefined
    if (isNaN(Number(monthDay[1]))) {
      const w = monthDay[1]
      m = MONTH_LOOKUP[w] ?? MONTH_LOOKUP[w.slice(0, 3)]
    } else {
      m = Number(monthDay[1]) - 1
    }
    const d = Number(monthDay[2])
    if (m !== undefined && d >= 1 && d <= daysInMonth(today.y, m)) {
      const cand: Ymd = { y: today.y, m, d }
      return cmpYmd(cand, today) < 0 ? { y: today.y + 1, m, d } : cand
    }
  }

  // Day of month only: "the 16th", "on the 16"
  const dom = text.match(/\bthe\s+(\d{1,2})(?:st|nd|rd|th)?\b/) || text.match(/\bon\s+the\s+(\d{1,2})\b/)
  if (dom) {
    const d = Number(dom[1])
    if (d >= 1 && d <= daysInMonth(today.y, today.m)) {
      return d < today.d ? (() => { const nm = today.m === 11 ? { y: today.y + 1, m: 0 } : { y: today.y, m: today.m + 1 }; return { ...nm, d: Math.min(d, daysInMonth(nm.y, nm.m)) } })() : { y: today.y, m: today.m, d }
    }
  }

  // Weekday name: the coming occurrence (today counts).
  const wd = text.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\b/)
  if (wd) {
    const target = WEEKDAY_NAMES.findIndex((n) => n.toLowerCase().startsWith(wd[1].slice(0, 3)))
    const todayDow = new Date(Date.UTC(today.y, today.m, today.d)).getUTCDay()
    let delta = (target - todayDow + 7) % 7
    if (/\bnext\b/.test(text) && delta <= 1) delta += 7
    return addDays(today, delta)
  }
  return null
}

/** A "before <day>" deadline: "anytime before Saturday" means the days
 *  UP TO that day, not that day itself. Returns the named day or null. */
export function parseBeforeDeadline(message: string, today: Ymd): Ymd | null {
  if (!/\bbefore\b/.test(message.toLowerCase())) return null
  return parseBookDate(message, today)
}

/** A clock time from free text — "7am", "7 am", "7:30am", "7:30 AM",
 *  "19:30" — normalized to the availability list's "7:30 AM" shape.
 *  Returns null when the text names no time. A bare hour with no
 *  meridiem ("7 the 17th") is read the way the salon's visitors mean
 *  it during booking hours: 7–11 = AM, 12 = PM, 1–6 = PM. */
export function parseTimeFromText(raw: string): string | null {
  const text = raw.toLowerCase()
  const m =
    text.match(/\b(1[0-2]|0?[1-9])(?::([0-5][0-9]))?\s*(am|pm)\b/) ||
    text.match(/\b(1[0-9]|2[0-3]|0?[0-9]):([0-5][0-9])\b/)
  if (!m) return null
  let h = Number(m[1])
  const min = m[2] ? Number(m[2]) : 0
  let mer: "AM" | "PM"
  if (m[3]) {
    mer = m[3].toUpperCase() as "AM" | "PM"
  } else if (h >= 13) {
    h -= 12
    mer = "PM"
  } else if (h === 12 || (h >= 1 && h <= 6)) {
    mer = "PM"
  } else {
    mer = "AM"
  }
  return `${h}:${String(min).padStart(2, "0")} ${mer}`
}

// ---------------------------------------------------------------------------
// Presentation — never a wall of times.
// ---------------------------------------------------------------------------

export function capTimes(times: string[], cap = 5): { shown: string[]; more: number } {
  return { shown: times.slice(0, cap), more: Math.max(0, times.length - cap) }
}

export function joinTimes(times: string[]): string {
  if (times.length <= 1) return times.join("")
  if (times.length === 2) return `${times[0]} and ${times[1]}`
  return `${times.slice(0, -1).join(", ")}, and ${times[times.length - 1]}`
}

/** One daypart's openings, capped: "7:00 AM, 7:30 AM, 8:00 AM, 8:30 AM,
 *  9:00 AM — plus 5 more that morning". */
export function presentDaypart(times: string[], partWord: string, cap = 5): string {
  const { shown, more } = capTimes(times, cap)
  return joinTimes(shown) + (more > 0 ? ` — plus ${more} more that ${partWord}` : "")
}

/** Scan forward from a day for the first real openings — the answer to
 *  "anytime", "first available", "before Saturday". Stops at the first
 *  day that has room (plus optionally the day after), never dumps a
 *  whole day's grid: at most `perDay` earliest times per day. Today's
 *  times that have already passed in Chicago are not offered. */
export async function findEarliestOpenings(opts: {
  from: Ymd
  untilExclusive?: Ymd | null
  maxDays?: number
  durationMinutes?: number
  perDay?: number
  daysWanted?: number
}): Promise<{ date: Ymd; label: string; times: string[] }[]> {
  const maxDays = opts.maxDays ?? 7
  const perDay = opts.perDay ?? 3
  const daysWanted = opts.daysWanted ?? 1
  const out: { date: Ymd; label: string; times: string[] }[] = []
  let day = opts.from
  for (let i = 0; i < maxDays; i++) {
    if (opts.untilExclusive && cmpYmd(day, opts.untilExclusive) >= 0) break
    const avail = await getDayAvailability(ymdToIso(day), opts.durationMinutes ?? 120).catch(() => null)
    if (avail && !avail.closed && avail.times.length) {
      let times = avail.times
      if (cmpYmd(day, chicagoToday()) === 0) {
        const nowMin = (() => {
          const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: "America/Chicago", hour: "numeric", minute: "numeric", hour12: false,
          }).formatToParts(new Date())
          const h = Number(parts.find((p) => p.type === "hour")?.value || 0)
          const min = Number(parts.find((p) => p.type === "minute")?.value || 0)
          return h * 60 + min
        })()
        times = times.filter((t) => parseTimeToMin(t) > nowMin)
      }
      if (times.length) {
        out.push({ date: day, label: ymdLabel(day), times: times.slice(0, perDay) })
        if (out.length >= daysWanted) break
      }
    }
    day = addDays(day, 1)
  }
  return out
}

// ---------------------------------------------------------------------------
// Slot capture — the wizard's five steps, read out of the conversation.
// ---------------------------------------------------------------------------

export type CaptureService = { id: string; name: string; isPackage: boolean }

export type Capture = {
  petName: string | null
  petId: string | null
  breedName: string | null
  weightLbs: number | null
  services: CaptureService[]
  date: Ymd | null
  time: string | null
}

export const EMPTY_CAPTURE: Capture = {
  petName: null, petId: null, breedName: null, weightLbs: null,
  services: [], date: null, time: null,
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()

/** Hand aliases for how visitors actually name the catalog's services.
 *  Each entry maps a visitor keyword to a finder over the LIVE list —
 *  the catalog stays the authority, and finders prefer packages where
 *  the salon's real vocabulary demands it: visitors say "full groom"
 *  and "haircut" for the full-service package (live name: Bath &
 *  Haircut) and "bath" for the bath package (live name: Bath Only);
 *  both packages contain "bath", so a naive name match picks wrong. */
const SERVICE_KEYWORDS: [RegExp, (services: CaptureService[]) => CaptureService | undefined, ((t: string) => string)?][] = [
  // "flea bath" is an add-on, not the bath package — its "bath" must
  // not trigger the package match, so that phrase is masked first.
  [/\bbath\b/, (ss) => ss.find((s) => s.isPackage && /only/.test(norm(s.name))) ?? ss.find((s) => s.isPackage && /bath/.test(norm(s.name)) && !/haircut/.test(norm(s.name))), (t) => t.replace(/flea bath/g, "flea")],
  [/\bfull groom\b|\bgroom(ing)?\b|\bhair ?cuts?\b/, (ss) => ss.find((s) => s.isPackage && /haircut/.test(norm(s.name))) ?? ss.find((s) => s.isPackage && /full/.test(norm(s.name)))],
  [/\bdeluxe\b|\bspa\b/, (ss) => ss.find((s) => /deluxe|spa/.test(norm(s.name)))],
  [/\bnails?\b/, (ss) => ss.find((s) => /nail/.test(norm(s.name)))],
  [/\bteeth\b|\btooth\b|\bdental\b/, (ss) => ss.find((s) => /teeth|tooth|dental/.test(norm(s.name)))],
  [/\bde ?shed|\bshedding\b/, (ss) => ss.find((s) => /shed/.test(norm(s.name)))],
  [/\bflea\b/, (ss) => ss.find((s) => /flea/.test(norm(s.name)))],
  [/\boatmeal\b/, (ss) => ss.find((s) => /oatmeal/.test(norm(s.name)))],
  [/\bde ?tangl|\btangles?\b/, (ss) => ss.find((s) => /tangl/.test(norm(s.name)))],
  [/\bpuppy\b/, (ss) => ss.find((s) => /puppy/.test(norm(s.name)))],
  [/\bcat\b/, (ss) => ss.find((s) => /cat/.test(norm(s.name)))],
]

export function matchServicesInText(text: string, services: CaptureService[]): CaptureService[] {
  const t = ` ${norm(text)} `
  const found: CaptureService[] = []
  const push = (s: CaptureService) => {
    // The catalog carries duplicate rows for some services (same name,
    // different ids) — a name already captured is never added twice.
    if (!found.some((f) => f.id === s.id || norm(f.name) === norm(s.name))) found.push(s)
  }
  for (const s of services) {
    const name = norm(s.name)
    if (name && t.includes(` ${name} `)) push(s)
  }
  for (const [visitorWord, finder, mask] of SERVICE_KEYWORDS) {
    if (visitorWord.test(mask ? mask(t) : t)) {
      const hit = finder(services)
      if (hit) push(hit)
    }
  }
  // One package per booking (the wizard's model): when a message names
  // two ("a bath and a haircut"), the fuller service is the intent —
  // keyword order above puts bath before groom/haircut, so the LAST
  // package matched wins.
  const pkgs = found.filter((s) => s.isPackage)
  if (pkgs.length > 1) {
    const keep = pkgs[pkgs.length - 1]
    return found.filter((s) => !s.isPackage || s.id === keep.id)
  }
  return found
}

function parseWeight(text: string): number | null {
  const m =
    text.match(/(\d{1,3}(?:\.\d)?)\s*(?:lbs?|pounds?)\b/i) ||
    text.match(/\bweighs?\s+(?:about\s+)?(\d{1,3})/i) ||
    text.match(/\b(\d{1,3})\s*(?:lbs?|pounds?)\b/i)
  if (!m) return null
  const w = Number(m[1])
  return Number.isFinite(w) && w > 0 && w <= 300 ? w : null
}

function cleanBreed(raw: string): string | null {
  let s = raw
    .replace(/\d{1,3}(?:\.\d)?\s*(?:lbs?|pounds?)\b/gi, " ")
    .replace(/\b(he|she|it|they)(?:'s| is)\s+(a\s+|an\s+)?/gi, " ")
    .replace(/\b(his|her|their)\s+breed\s+is\s+/gi, " ")
    .replace(/\bbreed\s+is\s+/gi, " ")
    .replace(/\bmy\s+dog\s+is\s+(a\s+|an\s+)?/gi, " ")
    .replace(/^(a|an|the)\s+/i, "")
    .replace(/[^a-zA-Z' -]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (s.length < 2 || s.length > 60) return null
  if (/^(yes|no|ok|sure|book|book it)$/i.test(s)) return null
  return s.replace(/\b\w/g, (c) => c.toUpperCase())
}

function parsePetName(text: string, petsOnFile: { id: string | null; name: string }[]): { name: string; id: string | null } | null {
  const lower = ` ${text.toLowerCase()} `
  for (const p of petsOnFile) {
    if (p.name && lower.includes(` ${p.name.toLowerCase()} `)) return { name: p.name, id: p.id }
  }
  const m =
    text.match(/\bmy\s+(?:dog|cat|pup|puppy|pet)(?:'s\s+name\s+is|\s+is\s+named|\s+named|\s+is)\s+([A-Za-z][A-Za-z' -]{0,24})/i) ||
    text.match(/\bfor\s+my\s+(?:dog|cat|pup|pet)\s+([A-Za-z][A-Za-z' -]{0,24})/i) ||
    text.match(/\b(?:dog|cat|pet)(?:'s)?\s+name\s+is\s+([A-Za-z][A-Za-z' -]{0,24})/i) ||
    text.match(/\bnamed\s+([A-Za-z][A-Za-z' -]{0,24})/i)
  if (m) {
    const name = m[1].trim().replace(/\s+(?:and|the|is)$/i, "")
    if (name.length >= 2) return { name: name.replace(/\b\w/g, (c) => c.toUpperCase()), id: null }
  }
  return null
}

type Turn = { role: string; content: string }

/** Fill the capture from the whole conversation, oldest to newest. The
 *  assistant's own deterministic prompts carry markers the extractor
 *  keys on ("pup's name", "breed", "weigh") — an answer-shaped message
 *  right after such a prompt fills that slot even when it carries no
 *  pattern of its own ("Boscoe", "Goldendoodle, 85 lbs"). */
export function extractCapture(
  history: Turn[],
  latest: string,
  services: CaptureService[],
  petsOnFile: { id: string | null; name: string }[],
  today: Ymd,
): Capture {
  const cap: Capture = { ...EMPTY_CAPTURE, services: [] }
  const turns: Turn[] = [...history.filter((t) => t && typeof t.content === "string"), { role: "user", content: latest }]

  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i]
    if (turn.role !== "user") continue
    const text = turn.content
    const prevAssistant = i > 0 && turns[i - 1].role === "assistant" ? turns[i - 1].content.toLowerCase() : ""

    // Services accumulate from anything the visitor writes.
    for (const s of matchServicesInText(text, services)) {
      if (!cap.services.some((f) => f.id === s.id)) cap.services.push(s)
    }

    // Date + time: the last mention wins (a visitor correcting the day
    // is stating the new one).
    const d = parseBookDate(text, today)
    if (d) cap.date = d
    let t = parseTimeFromText(text)
    if (!t && (prevAssistant.includes("opening") || prevAssistant.includes("what time"))) {
      // A bare-hour answer to a times presentation ("7", "7:30") — read
      // with the same salon-hours heuristic.
      const bare = text.trim().match(/^(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5][0-9]))?[.!]?$/i)
      if (bare) t = parseTimeFromText(`${bare[1]}:${bare[2] || "00"}`)
    }
    if (t) cap.time = t

    // Pet name: explicit patterns anywhere; or a bare answer to the
    // name prompt.
    if (!cap.petName) {
      const named = parsePetName(text, petsOnFile)
      if (named) { cap.petName = named.name; cap.petId = named.id }
      else if (
        (prevAssistant.includes("pup's name") || prevAssistant.includes("pet's name") || prevAssistant.includes("which pup")) &&
        !/\d/.test(text) &&
        !parseBookDate(text, today) &&
        !parseTimeFromText(text)
      ) {
        // A bare answer to the name prompt ("Boscoe", "my dog Boscoe").
        // The guards keep a slot-bearing reply ("7am the 17th") from
        // being swallowed as a name — that collision named one
        // visitor's dog "Am The Th" — and the filler strip keeps
        // "my dog Boscoe" from becoming a dog named "My Dog Boscoe".
        let bare = text.trim().replace(/[^A-Za-z' -]+/g, "").trim()
        bare = bare.replace(/^(my\s+(dog|cat|pet|pup|puppy)\s+|it'?s\s+|this\s+is\s+|(his|her|their)\s+name\s+is\s+|name\s+is\s+)/i, "").trim()
        if (/^[A-Za-z][A-Za-z' -]{0,24}$/.test(bare) && bare.split(/\s+/).length <= 3) {
          cap.petName = bare.replace(/\b\w/g, (c) => c.toUpperCase())
          const onFile = petsOnFile.find((p) => p.name.toLowerCase() === cap.petName!.toLowerCase())
          if (onFile) cap.petId = onFile.id
        }
      }
    }

    // Weight can ride any message ("85 lbs").
    if (cap.weightLbs == null) {
      const w = parseWeight(text)
      if (w != null) cap.weightLbs = w
    }

    // Breed: an answer to the breed prompt, or an explicit statement.
    // An answer often leads with the pet's name ("Boscoe, he's a
    // Goldendoodle") — strip the name before cleaning or the breed
    // comes out as "Boscoe Goldendoodle".
    if (!cap.breedName) {
      let raw = text
      if (cap.petName) {
        raw = raw.replace(new RegExp(`^\\s*${cap.petName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b[,\\s]*`, "i"), "")
      }
      if (prevAssistant.includes("breed")) {
        const b = cleanBreed(raw)
        if (b) cap.breedName = b
      } else {
        const m = raw.match(/\b(?:breed\s+is|he's\s+a|she's\s+a|he\s+is\s+a|she\s+is\s+a|it's\s+a)\s+([A-Za-z][A-Za-z' -]{1,40})/i)
        if (m) { const b = cleanBreed(m[1]); if (b) cap.breedName = b }
      }
    }
  }
  // One package per booking across the whole conversation too: a later
  // message upgrading the pick ("make it the haircut instead") wins.
  const pkgIdx = cap.services.map((s, i) => (s.isPackage ? i : -1)).filter((i) => i >= 0)
  if (pkgIdx.length > 1) {
    const keep = pkgIdx[pkgIdx.length - 1]
    cap.services = cap.services.filter((s, i) => !s.isPackage || i === keep)
  }
  return cap
}

/** The wizard-order slots still missing. Breed/weight ride with the pet
 *  for a pet that isn't on file; a pet picked from the registry needs
 *  neither (the registry already holds them). */
export function missingSlots(cap: Capture): ("pet" | "breedWeight" | "package" | "date" | "time")[] {
  const missing: ("pet" | "breedWeight" | "package" | "date" | "time")[] = []
  if (!cap.petName) missing.push("pet")
  else if (!cap.petId && (cap.breedName == null || cap.weightLbs == null)) missing.push("breedWeight")
  if (!cap.services.some((s) => s.isPackage)) missing.push("package")
  if (!cap.date) missing.push("date")
  if (!cap.time) missing.push("time")
  return missing
}

export function captureReady(cap: Capture): boolean {
  return missingSlots(cap).length === 0
}

/** "Book it" and its kin — only meaningful against a complete capture
 *  whose pre-check the visitor has just been shown. */
export function isBookConfirm(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/[!.\s]+$/g, "")
  return /^(book it|book|book now|confirm|confirmed|yes|yes please|yeah|yep|do it|sounds good|that works|looks good|lock it in|go ahead|please book( it)?)$/.test(t)
}

/** Correcting the day or time after the pre-check re-opens capture
 *  instead of confirming: any message carrying a new date/time is an
 *  edit, never a confirmation. */
export function carriesNewSlot(text: string, today: Ymd): boolean {
  return parseBookDate(text, today) != null || parseTimeFromText(text) != null
}
