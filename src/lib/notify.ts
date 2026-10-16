import "server-only"
import { sendEmail, salonAlertDestination } from "@/lib/email"

// ---------------------------------------------------------------------------
// THE ALERTS PATTERN — one reusable notify pathway for capture actions.
//
// Before this module, every capture surface improvised its own follow-up
// (or skipped it): partner applications sent a confirmation + an admin
// alert but never awaited them; the newsletter sent its confirmation
// fire-and-forget with failures swallowed; the Learn waitlist and the
// contact form sent nothing at all. There was no standard way for a
// feature to say "tell the user it landed, tell the operator it
// happened" — so most features said neither.
//
// THE PATTERN. A capture action that lands a record calls:
//
//   const notice = await notifyCapture({
//     user:     { to, template, subject, html },   // the confirmation
//     operator: { template, subject, html },       // the alert (optional)
//   })
//
// Guarantees:
//   · BOTH legs are awaited. A capture response never claims a
//     confirmation that is still in flight (serverless freezes
//     un-awaited work — the old newsletter send died exactly there).
//   · Every leg is recorded in email_messages by sendEmail itself
//     (QUEUED → SENT / FAILED with the provider id or the error), so
//     "did the confirmation go out?" is a database question, never a
//     log hunt.
//   · The operator leg routes to the ONE salon alert inbox — the
//     settings-driven destination (`alert_email`, master toggle
//     `alerts_enabled`) the booking/order/subscription alerts already
//     use. Toggle off ⇒ the leg is reported `skipped`, not sent.
//   · notifyCapture NEVER throws. It returns the per-leg outcome and
//     the caller decides what the user is told; a failed confirmation
//     never un-lands the captured record.
// ---------------------------------------------------------------------------

export interface NotifyLegResult {
  ok: boolean
  /** "skipped" only for the operator leg when the owner's master
   *  alerts toggle is off (or no operator leg was requested). */
  skipped?: boolean
  messageId?: string
  error?: string
}

export interface NotifyResult {
  user: NotifyLegResult
  operator: NotifyLegResult | null
}

export interface CaptureNotice {
  /** The user-facing confirmation. Omit only for captures with no
   *  user email (rare) — every email capture owes the user a receipt. */
  user?: {
    to: string
    template: string
    subject: string
    html: string
    customerId?: string
  }
  /** The operator alert — rendered by the caller (subject + html);
   *  the destination is resolved here from the salon alert settings. */
  operator?: {
    template: string
    subject: string
    html: string
  }
  tenantId?: string
}

export async function notifyCapture(notice: CaptureNotice): Promise<NotifyResult> {
  const out: NotifyResult = {
    user: { ok: false, error: "No user leg requested" },
    operator: null,
  }

  if (notice.user) {
    try {
      const r = await sendEmail({
        to: notice.user.to,
        template: notice.user.template,
        subject: notice.user.subject,
        html: notice.user.html,
        customerId: notice.user.customerId,
        tenantId: notice.tenantId,
      })
      out.user = r.ok
        ? { ok: true, messageId: r.messageId }
        : { ok: false, error: r.error || "Send failed" }
    } catch (e) {
      out.user = { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }

  if (notice.operator) {
    try {
      const to = await salonAlertDestination()
      if (!to) {
        out.operator = { ok: false, skipped: true, error: "Salon alerts are turned off in settings" }
      } else {
        const r = await sendEmail({
          to,
          template: notice.operator.template,
          subject: notice.operator.subject,
          html: notice.operator.html,
          tenantId: notice.tenantId,
        })
        out.operator = r.ok
          ? { ok: true, messageId: r.messageId }
          : { ok: false, error: r.error || "Send failed" }
      }
    } catch (e) {
      out.operator = { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }

  return out
}
