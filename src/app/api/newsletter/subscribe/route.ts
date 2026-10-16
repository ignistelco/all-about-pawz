import { NextRequest, NextResponse } from "next/server"
import { subscribeToNewsletter } from "@/lib/newsletter"
import { notifyCapture } from "@/lib/notify"
import { newsletterConfirmationHtml } from "@/lib/email/templates/marketing"
import { simpleEmail } from "@/lib/email/design"

// POST /api/newsletter/subscribe — global newsletter signup.
//
// The flow the alerts pattern guarantees: the subscriber row lands
// FIRST (subscribeToNewsletter — before migration 20261079 the upsert
// threw 42P10 on every call: no unique index matched ON CONFLICT, so
// no row ever landed and no email was ever sent), then the
// confirmation is sent through notifyCapture — AWAITED, so the
// response reports the send's real outcome, and recorded in
// email_messages either way. The operator alert fires only for a NEW
// subscriber, through the same pattern.

export const dynamic = "force-dynamic"

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  const email = typeof b?.email === "string" ? b.email.trim().slice(0, 200) : ""
  const source = typeof b?.source === "string" ? b.source.trim().slice(0, 80) : "site"

  if (!email || !EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 })
  }

  let sub: { id: string; created: boolean }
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

  const notice = await notifyCapture({
    user: {
      to: email.toLowerCase(),
      template: "newsletter_confirmation",
      subject: "You're on the list — All About Pawz",
      html: newsletterConfirmationHtml(),
    },
    ...(sub.created
      ? {
          operator: {
            template: "newsletter_signup_admin",
            subject: `New newsletter subscriber — ${email.toLowerCase()}`,
            html: simpleEmail({
              preheader: `New newsletter subscriber from ${source}.`,
              eyebrowText: "Newsletter",
              heading: "New subscriber",
              paragraphs: ["A new subscriber just joined the All About Pawz newsletter."],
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
      alreadySubscribed: !sub.created,
      confirmation: notice.user.ok ? "sent" : "failed",
    },
    { status: 201 },
  )
}
