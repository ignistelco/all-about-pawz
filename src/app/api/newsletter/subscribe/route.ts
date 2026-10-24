import { NextRequest, NextResponse } from "next/server"
import { subscribeToNewsletter } from "@/lib/newsletter"
import { notifyCapture } from "@/lib/notify"
import { newsletterConfirmationHtml } from "@/lib/email/templates/marketing"
import { BRAND, simpleEmail } from "@/lib/email/design"

// POST /api/newsletter/subscribe — global newsletter signup, double
// opt-in (owner directive 2026-10-24).
//
// The flow the alerts pattern guarantees: the subscriber row lands
// FIRST (subscribeToNewsletter), then — while the row is unconfirmed
// — the "confirm your newsletter subscription" email is sent through
// notifyCapture: AWAITED, so the response reports the send's real
// outcome, and recorded in email_messages either way. The emailed
// link (GET /api/newsletter/confirm?token=…) is what flips the row
// to confirmed. An already-confirmed address gets no email — the
// response reports confirmation: "already". The operator alert
// fires only for a NEW subscriber, through the same pattern.

export const dynamic = "force-dynamic"

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  const email = typeof b?.email === "string" ? b.email.trim().slice(0, 200) : ""
  const source = typeof b?.source === "string" ? b.source.trim().slice(0, 80) : "site"

  if (!email || !EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 })
  }

  let sub: Awaited<ReturnType<typeof subscribeToNewsletter>>
  try {
    sub = await subscribeToNewsletter(email, source)
  } catch (e) {
    const code = (e as { code?: string } | null)?.code
    const msg = e instanceof Error ? e.message : String(e)
    if (code === "42P01" || /relation .* does not exist/i.test(msg)) {
      return NextResponse.json(
        { error: "Newsletter signup is not configured yet." },
        { status: 503 },
      )
    }
    console.error("[newsletter/subscribe]", e)
    return NextResponse.json(
      { error: "Could not subscribe right now. Please try again later." },
      { status: 500 },
    )
  }

  const needsConfirm = !sub.confirmed && !!sub.confirmToken
  const notice = await notifyCapture({
    ...(needsConfirm
      ? {
          user: {
            to: email.toLowerCase(),
            template: "newsletter_confirmation",
            subject: "Confirm your newsletter subscription — All About Pawz",
            html: newsletterConfirmationHtml(
              `${BRAND.url}/api/newsletter/confirm?token=${sub.confirmToken}`,
            ),
          },
        }
      : {}),
    ...(sub.created
      ? {
          operator: {
            template: "newsletter_signup_admin",
            subject: `New newsletter signup — ${email.toLowerCase()}`,
            html: simpleEmail({
              preheader: `New newsletter signup from ${source} — awaiting their confirmation.`,
              eyebrowText: "Newsletter",
              heading: "New signup",
              paragraphs: ["A new signup just joined the All About Pawz newsletter. They'll be on the list once they confirm from the email we sent them."],
              rows: [
                { label: "Email", value: email.toLowerCase() },
                { label: "Source", value: source },
              ],
              reason: "You're receiving this because you're an All About Pawz admin.",
            }),
          },
        }
      : {}),
  })

  return NextResponse.json(
    {
      ok: true,
      id: sub.id,
      alreadySubscribed: !sub.created && sub.confirmed,
      confirmation: !needsConfirm ? "already" : notice.user.ok ? "sent" : "failed",
    },
    { status: 201 },
  )
}
