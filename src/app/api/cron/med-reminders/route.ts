import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  CareStoreMissingError,
  listDueReminders,
  markReminderSent,
  type DueReminder,
} from "@/lib/telemedicine/care-stores"
import { sendEmail } from "@/lib/email"
import { getTwilioConfig, sendSms } from "@/lib/support/twilio"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// GET /api/cron/med-reminders — the §9.3 reminder pass. Fires today's
// due medication reminders (clinical.med_reminders, migration
// 20261082) through the platform's EXISTING channels only: Resend via
// sendEmail and per-tenant Twilio via lib/support/twilio — no parallel
// notification system. Every leg is fail-soft and honestly reported: a
// reminder with no reachable channel is counted as skipped, never
// marked sent. A reminder is marked sent for today only when at least
// one channel accepted it, so a fully-failed pass retries tomorrow
// instead of silently dropping the dose.
//
// Gate: CRON_SECRET, the platform cron rule (same as event-drain).
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const auth = req.headers.get("authorization") || ""
    const querySecret = new URL(req.url).searchParams.get("secret") || ""
    const authorized = auth === `Bearer ${cronSecret}` || querySecret === cronSecret
    if (!authorized) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  try {
    const summary = await withPg(async (client) => {
      const due = await listDueReminders(client)
      const twilio = await getTwilioConfig(client, MASTER_TENANT()).catch(() => null)
      let emailed = 0
      let texted = 0
      let skipped = 0
      for (const r of due as DueReminder[]) {
        const pet = r.petName ?? "your pet"
        const dose = [r.medicationName, r.dosage].filter(Boolean).join(" ")
        const times = r.timesOfDay.length > 0 ? ` at ${r.timesOfDay.join(" and ")}` : ""
        const text = `Medication reminder: ${pet} is due for ${dose}${times} today.${r.frequency ? ` (${r.frequency})` : ""}`
        let delivered = false
        if (r.ownerEmail) {
          try {
            await sendEmail({
              to: r.ownerEmail,
              template: "telemed_med_reminder",
              subject: `Medication reminder for ${pet}`,
              html: `<p>Hi${r.ownerName ? ` ${r.ownerName}` : ""},</p><p>${text}</p><p>— All About Pawz Telemedicine</p>`,
            })
            emailed += 1
            delivered = true
          } catch {
            // fail-soft: the SMS leg may still reach the owner
          }
        }
        if (r.ownerPhone && twilio) {
          const sms = await sendSms(twilio, r.ownerPhone, text).catch(() => null)
          if (sms?.ok) {
            texted += 1
            delivered = true
          }
        }
        if (delivered) {
          await markReminderSent(client, r.id)
        } else {
          skipped += 1
        }
      }
      return { due: due.length, emailed, texted, skipped }
    })
    if (!summary) {
      return NextResponse.json({ ok: false, error: "database unavailable" }, { status: 503 })
    }
    return NextResponse.json({ ok: true, ...summary })
  } catch (err) {
    if (err instanceof CareStoreMissingError) {
      return NextResponse.json(
        { ok: true, provisioned: false, due: 0, emailed: 0, texted: 0, skipped: 0 },
        { status: 200 },
      )
    }
    throw err
  }
}
