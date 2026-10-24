import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"
import { requireAdminApi } from "@/lib/admin/gate"
import { subscribeToNewsletter } from "@/lib/newsletter"
import { notifyCapture } from "@/lib/notify"
import { newsletterConfirmationHtml } from "@/lib/email/templates/marketing"
import { BRAND } from "@/lib/email/design"

// POST /api/cms/newsletter — legacy subscribe path, consolidated onto
// the ONE newsletter writer (src/lib/newsletter.ts →
// newsletter_subscribers) and the alerts pattern. It previously wrote
// a separate legacy table (public.newsletter) through the repo — a
// second subscriber store nothing else read. GET below now reads the
// real store too.

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export async function POST(req: NextRequest) {
  const { email } = await req.json().catch(() => ({}))
  if (!email || typeof email !== "string" || !EMAIL_RE.test(email.trim())) {
    return NextResponse.json({ error: "Email required" }, { status: 400 })
  }
  try {
    const sub = await subscribeToNewsletter(email, "cms")
    const needsConfirm = !sub.confirmed && !!sub.confirmToken
    const notice = await notifyCapture({
      ...(needsConfirm
        ? {
            user: {
              to: email.trim().toLowerCase(),
              template: "newsletter_confirmation",
              subject: "Confirm your newsletter subscription — All About Pawz",
              html: newsletterConfirmationHtml(
                `${BRAND.url}/api/newsletter/confirm?token=${sub.confirmToken}`,
              ),
            },
          }
        : {}),
    })
    return NextResponse.json(
      {
        ok: true,
        id: sub.id,
        confirmation: !needsConfirm ? "already" : notice.user.ok ? "sent" : "failed",
      },
      { status: 201 },
    )
  } catch (e) {
    console.error("[cms/newsletter]", e)
    return NextResponse.json(
      { error: "Could not subscribe right now. Please try again later." },
      { status: 500 },
    )
  }
}

// The subscriber list is people data — admin session required to read it.
export async function GET() {
  const gate = await requireAdminApi()
  if (gate) return gate
  const rows = await pgQuery(
    `select id::text as id, email, source, confirmed, created_at
       from public.newsletter_subscribers
      where tenant_id = $1
      order by created_at desc
      limit 500`,
    [ADMIN_TENANT_ID()],
  )
  return NextResponse.json(rows)
}
