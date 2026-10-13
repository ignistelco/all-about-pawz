import { NextRequest, NextResponse } from "next/server"
import { simpleEmail } from "@/lib/email/design"

// POST /api/notify/enrollment
// Called by the Supabase database trigger (notify_management_of_enrollment)
// when a new learner enrolls. Sends a transactional email to management
// via Resend.
//
// The Supabase trigger fires pg_net HTTP POST to this endpoint with:
// { email, name, user_id, timestamp }

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { email, name, user_id, timestamp } = body

    if (!email) {
      return NextResponse.json({ error: "Email required" }, { status: 400 })
    }

    const resendKey = process.env.RESEND_API_KEY
    const managementEmail = "etnologicinc@gmail.com"

    if (!resendKey) {
      console.log(`[ENROLLMENT NOTIFY] No RESEND_API_KEY — logging only: ${email} enrolled at ${timestamp}`)
      return NextResponse.json({ notified: false, logged: true })
    }

    // Send email via Resend
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "All About Pawz Academy <notifications@confirmation.aapawz.com>",
        to: [managementEmail],
        subject: `New Enrollment: ${name || email}`,
        html: simpleEmail({
          preheader: `New learner enrolled: ${name || email}.`,
          eyebrowText: "New enrollment",
          heading: "New learner enrollment",
          rows: [
            { label: "Name", value: name || "New Member" },
            { label: "Email", value: email },
            { label: "User ID", value: user_id || "N/A" },
            { label: "Enrolled at", value: new Date(timestamp || Date.now()).toLocaleString() },
          ],
          note: "The learner has been seeded into the database with the 'learner' role.",
          reason: "You're receiving this because you're an All About Pawz admin.",
        }),
      }),
    })

    if (!res.ok) {
      const err = await res.text()
      console.error("[ENROLLMENT NOTIFY] Resend error:", err)
      return NextResponse.json({ error: "Email failed", detail: err }, { status: 500 })
    }

    return NextResponse.json({ notified: true, email, name })
  } catch (error) {
    console.error("[ENROLLMENT NOTIFY] Error:", error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Notification failed" },
      { status: 500 }
    )
  }
}
