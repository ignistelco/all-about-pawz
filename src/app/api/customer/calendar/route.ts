import { NextResponse } from "next/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { pgQuery } from "@/lib/pg"
import { repo, ilikeLiteral } from "@/lib/repo"
import { listMyConsults } from "@/lib/telemedicine/customer"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/customer/calendar — ONE appointment calendar for the customer:
// vet consults (clinical.consultation_sessions, own) + grooming bookings
// (public.bookings, own) + the LMS events the Learn calendar already
// carried (live sessions, cohort events, assignment dues for enrolled
// courses). The Learn calendar was LMS-only; the appointments pages
// were list-only — this is the merged surface, and the list views stay
// exactly as they were. Every leg is scoped to the signed-in person in
// SQL; a leg that fails returns its events as [] and is named in
// `partial`, never faked.
// ============================================================================

export interface CalendarEvent {
  id: string
  kind: "vet_consult" | "grooming" | "live_session" | "cohort_event" | "assignment_due"
  title: string
  detail: string | null
  startsAt: string | null
  endsAt: string | null
  status: string | null
  href: string | null
  meetingUrl: string | null
  joinable: boolean
}

function bookingStart(date: string, time: string | null): string | null {
  if (!date) return null
  const m = time ? String(time).match(/(\d{1,2}):(\d{2})\s*([AP]M)?/i) : null
  if (!m) return `${date}T00:00:00.000Z`
  let h = parseInt(m[1], 10)
  const min = m[2]
  const ap = (m[3] || "").toUpperCase()
  if (ap === "PM" && h < 12) h += 12
  if (ap === "AM" && h === 12) h = 0
  return `${date}T${String(h).padStart(2, "0")}:${min}:00.000Z`
}

export async function GET() {
  const { user, identity } = await telemedSession()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const events: CalendarEvent[] = []
  const partial: string[] = []

  // Vet consults (own).
  try {
    const consults = identity?.crmCustomerId
      ? await withPg((client) => listMyConsults(client, identity))
      : []
    for (const c of consults ?? []) {
      events.push({
        id: `consult-${c.id}`,
        kind: "vet_consult",
        title: `Vet consult — ${c.petName || "your pet"}${c.vetName ? ` with Dr. ${c.vetName}` : ""}`,
        detail: c.chiefComplaint,
        startsAt: c.scheduledAt,
        endsAt: null,
        status: c.status,
        href: "/customer/appointments/vet",
        meetingUrl: c.video?.joinUrl ?? null,
        joinable: c.video?.state === "recorded" && Boolean(c.video?.joinUrl),
      })
    }
  } catch {
    partial.push("vet_consults")
  }

  // Grooming bookings (own, by email or customer id — the same
  // scoping the appointments registry uses).
  try {
    const email = String(user.email || "").toLowerCase()
    const tenant = TENANT_ID()
    const tenantArm = `or(tenant_id.eq.${tenant},tenant_id.is.null)`
    const customers = (await repo.listWhere(
      "customers",
      `and=(or(email.ilike.${ilikeLiteral(email)},userId.eq.${encodeURIComponent(String(user.authUserId || ""))}),${tenantArm})&limit=5`,
    )) as any[]
    const customer = customers.find(
      (c) => String(c.email || "").toLowerCase() === email || c.userId === user.authUserId,
    )
    const customerPart = customer ? `,customerId.eq.${encodeURIComponent(String(customer.id))}` : ""
    const bookings = (await repo.listWhere(
      "bookings",
      `and=(or(email.ilike.${ilikeLiteral(email)}${customerPart}),${tenantArm})`,
    )) as any[]
    const mine = bookings.filter((b) => {
      const byEmail = String(b.email || "").toLowerCase() === email
      const byCustomer = customer && b.customerId === customer.id
      return byEmail || byCustomer
    })
    for (const b of mine) {
      if (!b.date) continue
      events.push({
        id: `booking-${String(b.id)}`,
        kind: "grooming",
        title: `Grooming — ${b.dogName || "your pet"}${b.service ? ` · ${b.service}` : ""}`,
        detail: b.service || null,
        startsAt: bookingStart(String(b.date), b.time ?? null),
        endsAt: null,
        status: String(b.status || ""),
        href: "/customer/appointments",
        meetingUrl: null,
        joinable: false,
      })
    }
  } catch {
    partial.push("grooming")
  }

  // LMS events for enrolled courses (the Learn calendar's own legs).
  try {
    const authUserId = user.authUserId
    if (authUserId) {
      const enrollmentRows = await pgQuery<{ course_id: string }>(
        `SELECT course_id FROM lms.enrollments WHERE learner_user_id = $1 AND status NOT IN ('dropped', 'withdrawn', 'cancelled')`,
        [authUserId],
      )
      const courseIds = [...new Set(enrollmentRows.map((r) => String(r.course_id)))]
      if (courseIds.length) {
        const [sessionRows, assignmentRows] = await Promise.all([
          pgQuery<Record<string, any>>(
            `SELECT s.id, s.title, s.starts_at, s.ends_at, s.status, s.meeting_url, c.title AS course_title
               FROM lms.live_sessions s
               LEFT JOIN lms.courses c ON c.id = s.course_id
              WHERE s.course_id = ANY($1::uuid[])
                AND s.starts_at >= now() - interval '6 months'
                AND s.starts_at < now() + interval '12 months'
              ORDER BY s.starts_at LIMIT 200`,
            [courseIds],
          ),
          pgQuery<Record<string, any>>(
            `SELECT a.id, a.title, a.due_date, c.title AS course_title
               FROM lms.assignments a
               JOIN lms.courses c ON c.id = a.course_id
              WHERE a.is_published AND a.course_id = ANY($1::uuid[])
                AND a.due_date IS NOT NULL
                AND a.due_date >= now() - interval '6 months'
                AND a.due_date < now() + interval '12 months'
              ORDER BY a.due_date LIMIT 200`,
            [courseIds],
          ),
        ])
        for (const r of sessionRows) {
          events.push({
            id: `session-${String(r.id)}`,
            kind: "live_session",
            title: String(r.title || "Live session"),
            detail: r.course_title ? String(r.course_title) : null,
            startsAt: r.starts_at ? String(r.starts_at) : null,
            endsAt: r.ends_at ? String(r.ends_at) : null,
            status: r.status ? String(r.status) : null,
            href: "/customer/learn/meet",
            meetingUrl: r.meeting_url ? String(r.meeting_url) : null,
            joinable: Boolean(r.meeting_url),
          })
        }
        for (const r of assignmentRows) {
          events.push({
            id: `assignment-${String(r.id)}`,
            kind: "assignment_due",
            title: `Due — ${String(r.title || "Assignment")}`,
            detail: r.course_title ? String(r.course_title) : null,
            startsAt: r.due_date ? String(r.due_date) : null,
            endsAt: null,
            status: null,
            href: "/customer/learn/assignments",
            meetingUrl: null,
            joinable: false,
          })
        }
      }
      const eventRows = await pgQuery<Record<string, any>>(
        `SELECT e.id, e.title, e.event_type, e.start_time, e.end_time, e.location
           FROM lms.cohort_calendar e
           JOIN lms.cohort_members m ON m.cohort_id = e.cohort_id
          WHERE m.learner_user_id = $1 AND m.status NOT IN ('dropped', 'withdrawn')
            AND e.start_time >= now() - interval '6 months'
            AND e.start_time < now() + interval '12 months'
          ORDER BY e.start_time LIMIT 200`,
        [authUserId],
      )
      for (const r of eventRows) {
        events.push({
          id: `cohort-${String(r.id)}`,
          kind: "cohort_event",
          title: String(r.title || "Cohort event"),
          detail: r.location ? String(r.location) : null,
          startsAt: r.start_time ? String(r.start_time) : null,
          endsAt: r.end_time ? String(r.end_time) : null,
          status: r.event_type ? String(r.event_type) : null,
          href: "/customer/learn/calendar",
          meetingUrl: null,
          joinable: false,
        })
      }
    }
  } catch {
    partial.push("lms")
  }

  events.sort((a, b) => String(a.startsAt || "").localeCompare(String(b.startsAt || "")))
  const res = NextResponse.json({ events, partial })
  res.headers.set("Cache-Control", "no-store, max-age=0")
  return res
}
