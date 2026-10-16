// Timezone-correct scheduling math (pure functions, unit-tested).
// Slots and series are defined in wall-clock time in a named IANA timezone;
// these helpers turn them into absolute instants without any date library.

function tzOffsetMs(tz: string, at: Date): number {
  // Offset of tz relative to UTC at instant `at`, via Intl round-trip.
  const dtf = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const parts = Object.fromEntries(dtf.formatToParts(at).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - at.getTime();
}

/** Convert a wall-clock time in tz to a UTC Date. */
export function zonedTimeToUtc(tz: string, y: number, m: number, d: number, hh: number, mm: number): Date {
  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm));
  const off = tzOffsetMs(tz, guess);
  const utc = new Date(guess.getTime() - off);
  // Re-check once for DST edges.
  const off2 = tzOffsetMs(tz, utc);
  return off2 === off ? utc : new Date(guess.getTime() - off2);
}

export function partsInTz(tz: string, at: Date) {
  const dtf = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const parts = Object.fromEntries(dtf.formatToParts(at).map((p) => [p.type, p.value]));
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { year: +parts.year, month: +parts.month, day: +parts.day, weekday: weekdayMap[parts.weekday], hour: +parts.hour, minute: +parts.minute };
}

export interface SlotDef { weekday: number; timeLocal: string; timezone: string } // timeLocal "HH:MM:SS" or "HH:MM"

/** Next instant matching any slot, strictly after `after`, skipping taken minute-keys (ISO strings of scheduled posts). */
export function nextSlotInstant(slots: SlotDef[], after: Date, taken: Set<string> = new Set()): Date | null {
  if (!slots.length) return null;
  const tz = slots[0].timezone;
  const start = partsInTz(tz, after);
  for (let add = 0; add < 370; add++) {
    const dayDate = new Date(Date.UTC(start.year, start.month - 1, start.day + add));
    const wd = dayDate.getUTCDay();
    const todays = slots.filter((s) => s.weekday === wd).sort((a, b) => a.timeLocal.localeCompare(b.timeLocal));
    for (const s of todays) {
      const [hh, mm] = s.timeLocal.split(":").map(Number);
      const cand = zonedTimeToUtc(tz, dayDate.getUTCFullYear(), dayDate.getUTCMonth() + 1, dayDate.getUTCDate(), hh, mm);
      if (cand.getTime() > after.getTime() && !taken.has(cand.toISOString())) return cand;
    }
  }
  return null;
}

export interface SeriesDef {
  frequency: "daily" | "weekly" | "monthly"; intervalCount: number;
  daysOfWeek: number[]; timeLocal: string; timezone: string;
}

/** Next run strictly after `from`, honouring frequency/interval/weekdays. */
export function nextSeriesRun(s: SeriesDef, from: Date): Date {
  const tz = s.timezone;
  const [hh, mm] = s.timeLocal.split(":").map(Number);
  const p = partsInTz(tz, from);
  const candidateOn = (y: number, m: number, d: number) => zonedTimeToUtc(tz, y, m, d, hh, mm);
  if (s.frequency === "daily") {
    let c = candidateOn(p.year, p.month, p.day);
    if (c.getTime() <= from.getTime()) {
      const nd = new Date(Date.UTC(p.year, p.month - 1, p.day + s.intervalCount));
      c = candidateOn(nd.getUTCFullYear(), nd.getUTCMonth() + 1, nd.getUTCDate());
    }
    return c;
  }
  if (s.frequency === "weekly") {
    const days = s.daysOfWeek.length ? s.daysOfWeek : [p.weekday];
    const fromDayMs = Date.UTC(p.year, p.month - 1, p.day);
    const fromWeekStartMs = fromDayMs - p.weekday * 86400_000; // Sunday of from's week
    for (let add = 0; add < 370; add++) {
      const nd = new Date(Date.UTC(p.year, p.month - 1, p.day + add));
      if (!days.includes(nd.getUTCDay())) continue;
      const weeksBetween = Math.floor((nd.getTime() - fromWeekStartMs) / (7 * 86400_000));
      if (weeksBetween % s.intervalCount !== 0) continue;
      const c = candidateOn(nd.getUTCFullYear(), nd.getUTCMonth() + 1, nd.getUTCDate());
      if (c.getTime() > from.getTime()) return c;
    }
  }
  // monthly: same day-of-month (clamped to month length), stepping interval months
  for (let i = 0; i < 25; i++) {
    const total = (p.month - 1) + i * s.intervalCount;
    const y = p.year + Math.floor(total / 12);
    const m = (total % 12) + 1;
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const c = candidateOn(y, m, Math.min(p.day, daysInMonth));
    if (c.getTime() > from.getTime()) return c;
  }
  return candidateOn(p.year + 1, p.month, Math.min(p.day, 28));
}
