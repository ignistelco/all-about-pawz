import { NextRequest, NextResponse } from "next/server"
import { getDayAvailability } from "@/lib/booking/availability"

// GET /api/availability?date=2025-03-15&duration=120
// The slot grid the public booking surfaces render (booking wizard,
// booking flow, customer reschedule, Pawzsly Book mode reads the same
// engine directly). This route used to carry its own copy of the slot
// math — fixed 7 AM–6 PM hours, no operating-hours rows, no booking-
// window rules — so the grid a customer picked from could disagree with
// the check that runs at booking time. It now serves the ONE shared
// definition in lib/booking/availability, the same engine
// /api/bookings/checkout validates with: crm_operating_hours govern the
// day when the owner has set them (salon defaults otherwise), existing
// bookings and blocked times occupy it, and the tenant's stored
// booking-window rules apply — booking_max_horizon_days caps how far
// ahead a date is offered and booking_turnaround_buffer_minutes widens
// each booking's occupied window (census B4.2: both settings were
// written by the Booking Rules screen and read by nothing).
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const date = searchParams.get("date")
  const duration = parseInt(searchParams.get("duration") || "120")

  if (!date) return NextResponse.json({ error: "date required" }, { status: 400 })

  const result = await getDayAvailability(
    date,
    Number.isFinite(duration) && duration > 0 ? duration : 120,
  )
  return NextResponse.json(result)
}
