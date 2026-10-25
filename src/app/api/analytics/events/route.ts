import { NextRequest, NextResponse, after } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { requireAdminApi } from "@/lib/admin/gate"
import { insertAnalyticsEventRow } from "@/lib/analytics-server"

// ---------------------------------------------------------------------------
// /api/analytics/events — the salon's OWN custom analytics event log
// (analytics_events table in Supabase), independent of the Google console.
//
//   POST  — client-side `track` library mirrors every booking + ecommerce
//           event here via navigator.sendBeacon (only fires while the
//           visitor granted the Performance & Analytics cookie category).
//           Slice 2 (pageview tax): the POST used to AWAIT up to 25
//           sequential inserts PLUS the bookings-funnel bridge (with its
//           own once-per-session scans) before responding — beacon
//           latency rode the visitor's page. It now responds IMMEDIATELY
//           and runs the inserts + funnel bridge in after(): Next keeps
//           the invocation alive until the callback settles, so this is
//           not a bare fire-and-forget that serverless can freeze
//           mid-write (the failure mode the checkout alert's after()
//           comment documents). `inserted` is therefore the count of
//           validated rows QUEUED, not rows confirmed — sendBeacon never
//           exposes the response to the caller anyway, so no consumer
//           can depend on the confirmed count.
//   GET   — admin read: recent events + per-event counts for the portal's
//           custom analytics panel. Admin sign-in required.
// ---------------------------------------------------------------------------

const EVENT_NAME_RE = /^[a-z0-9_]{1,64}$/
const MAX_DATA_CHARS = 4000

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    // sendBeacon posts a single event object; the client may also batch.
    const events = Array.isArray(body?.events) ? body.events : [body]
    const rows: {
      event_name: string
      event_data: unknown
      page_path: string
      session_id: string
      value: number | null
      currency: string
    }[] = []

    for (const e of events.slice(0, 25)) {
      if (!e || typeof e !== "object") continue
      const name = String(e.event || "").toLowerCase()
      if (!EVENT_NAME_RE.test(name)) continue // only known-good schema names
      const data = e.data ?? {}
      const serialized = JSON.stringify(data)
      if (serialized.length > MAX_DATA_CHARS) continue
      const value =
        typeof data.value === "number" && isFinite(data.value) && data.value >= 0
          ? Math.round(data.value * 100) / 100
          : null
      rows.push({
        event_name: name,
        event_data: data,
        page_path: typeof e.page === "string" ? e.page.slice(0, 500) : "",
        session_id: typeof e.sessionId === "string" ? e.sessionId.slice(0, 64) : "",
        value,
        currency: typeof data.currency === "string" ? data.currency.slice(0, 3).toUpperCase() : "USD",
      })
    }

    if (rows.length === 0) return NextResponse.json({ ok: true, inserted: 0 })

    // Respond NOW; the inserts + funnel bridge run in after() (see the
    // header). Nothing below this line is awaited on the response path.
    after(async () => {
      await runAnalyticsWrites(rows).catch((e) => {
        console.error("[analytics/events after]", e)
      })
    })

    return NextResponse.json({ ok: true, inserted: rows.length })
  } catch (e) {
    // Never surface analytics failures to the visitor.
    console.error("[analytics/events POST]", e)
    return NextResponse.json({ ok: false }, { status: 200 })
  }
}

/** The deferred write half of POST: sequential inserts, then the
 * bookings-funnel bridge. Runs in after(), never on the response path.
 * Fail-soft throughout — analytics must never throw back at the visitor. */
async function runAnalyticsWrites(
  rows: {
    event_name: string
    event_data: unknown
    page_path: string
    session_id: string
    value: number | null
    currency: string
  }[],
): Promise<void> {
  try {
    // Shared insert helper (src/lib/analytics-server.ts) — the exact same
    // INSERT the server-side logAnalyticsEvent() performs, so beacon rows
    // and authoritative server rows are written identically.
    await withPg(async (client) => {
      for (const r of rows) {
        await insertAnalyticsEventRow(client, r)
      }
    })
  } catch (e) {
    console.error("[analytics/events inserts]", e)
    return
  }

    // Bookings-funnel bridge (B.9.2) — crm_funnel_events had readers on
    // the dashboard + analytics reports but NO writer anywhere; the
    // wizard's real beacon events are its honest source. Mapping (the
    // wizard's steps ARE the intake — Name/Contact/Dog/Coat/Grooming/…):
    //   page_view     → website_visit
    //   booking_step  → intake_started (first step event of the session)
    //                   intake_completed (the Review step — every intake
    //                   section done; once per session)
    //   begin_booking → booking_started
    // book_appointment is deliberately NOT bridged: booking_completed is
    // written authoritatively server-side by applyBookingPayment when a
    // booking actually confirms (and by POST /api/bookings for direct
    // confirmed creates) — the beacon would double-count the same moment.
    // Fail-soft: recordFunnelEvent never throws, and this block runs
    // in after() so it can never affect the beacon response.
    try {
      const { recordFunnelEvent } = await import("@/lib/crm/funnel")
      for (const r of rows) {
        const d = (r.event_data && typeof r.event_data === "object")
          ? (r.event_data as Record<string, unknown>)
          : {}
        const common = {
          sessionId: r.session_id || null,
          landingPage: r.page_path || null,
          source: "storefront_beacon",
        }
        if (r.event_name === "page_view") {
          await recordFunnelEvent({ ...common, eventType: "website_visit" })
        } else if (r.event_name === "begin_booking") {
          await recordFunnelEvent({
            ...common,
            eventType: "booking_started",
            metadata: { booking_flow: d.booking_flow ?? null },
          })
        } else if (r.event_name === "booking_step") {
          await recordFunnelEvent({
            ...common,
            eventType: "intake_started",
            oncePerSession: true,
            metadata: { booking_flow: d.booking_flow ?? null },
          })
          if (String(d.step_name || "") === "Review") {
            await recordFunnelEvent({
              ...common,
              eventType: "intake_completed",
              oncePerSession: true,
              metadata: { booking_flow: d.booking_flow ?? null },
            })
          }
        }
      }
    } catch (e) {
      console.error("[analytics/events funnel bridge]", e)
    }
}

export async function GET(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate) return gate

  const { searchParams } = new URL(req.url)
  const limit = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") || "50", 10) || 50))
  const days = Math.min(90, Math.max(1, parseInt(searchParams.get("days") || "7", 10) || 7))

  const result = await withPg(async (client) => {
    const recent = await client.query(
      `SELECT id, created_at, event_name, event_data, page_path, session_id, value, currency
         FROM public.analytics_events
        WHERE created_at >= NOW() - ($1 || ' days')::interval
        ORDER BY created_at DESC
        LIMIT $2`,
      [String(days), limit],
    )
    const counts = await client.query(
      `SELECT event_name, COUNT(*)::int AS count, COALESCE(SUM(value), 0)::float AS total_value
         FROM public.analytics_events
        WHERE created_at >= NOW() - ($1 || ' days')::interval
        GROUP BY event_name
        ORDER BY count DESC`,
      [String(days)],
    )
    const sessions = await client.query(
      `SELECT COUNT(DISTINCT session_id)::int AS sessions
         FROM public.analytics_events
        WHERE created_at >= NOW() - ($1 || ' days')::interval`,
      [String(days)],
    )
    return {
      recent: recent.rows.map((r: any) => ({
        id: r.id,
        createdAt: new Date(r.created_at).toISOString(),
        event: r.event_name,
        data: r.event_data,
        page: r.page_path,
        sessionId: r.session_id?.slice(0, 8),
        value: r.value != null ? parseFloat(r.value) : null,
        currency: r.currency,
      })),
      counts: counts.rows.map((r: any) => ({
        event: r.event_name,
        count: r.count,
        totalValue: r.total_value,
      })),
      sessions: sessions.rows[0]?.sessions ?? 0,
      days,
    }
  })

  if (!result) return NextResponse.json({ error: "Analytics database unavailable." }, { status: 503 })
  return NextResponse.json(result)
}
