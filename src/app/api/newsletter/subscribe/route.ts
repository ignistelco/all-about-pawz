import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"

// POST /api/newsletter/subscribe — global newsletter signup.
// Writes to newsletter_subscribers and sends a Resend confirmation.
// If the table does not exist yet, answers 503 honestly.

export const dynamic = "force-dynamic"

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  const email = typeof b?.email === "string" ? b.email.trim().slice(0, 200) : ""
  const source = typeof b?.source === "string" ? b.source.trim().slice(0, 80) : "site"

  if (!email || !EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 })
  }

  const tenantId = ADMIN_TENANT_ID()

  try {
    // Upsert — don't error if already subscribed
    const r = await pgQueryStrict<{ id: string }>(
      `insert into newsletter_subscribers (tenant_id, email, source)
       values ($1, $2, $3)
       on conflict (email) do update set source = excluded.source
       returning id`,
      [tenantId, email.toLowerCase(), source],
    )
    const id = r[0]?.id ?? null

    // Fire-and-forget confirmation email (never blocks the response)
    sendConfirmation(email).catch(() => {})

    return NextResponse.json({ ok: true, id }, { status: 201 })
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
}

async function sendConfirmation(email: string) {
  const { sendEmail } = await import("@/lib/email")
  const { simpleEmail } = await import("@/lib/email/design")
  await sendEmail({
    to: email,
    template: "newsletter_confirmation",
    subject: "You're on the list — All About Pawz",
    html: simpleEmail({
      preheader: "You're subscribed to All About Pawz updates.",
      eyebrowText: "Welcome to the pack",
      heading: "You're on the list!",
      paragraphs: [
        "You're now subscribed to All About Pawz updates — new products, grooming tips, and exclusive offers for your furry family.",
        "We'll never spam you. Unsubscribe anytime.",
      ],
      cta: { href: "https://www.aapawz.com/shop", label: "Start shopping" },
      marketing: true,
    }),
  })
}
