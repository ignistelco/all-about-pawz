import { NextRequest, NextResponse } from "next/server"
import { sendEmail } from "@/lib/email"
import { toResendVariables } from "@/lib/email/resend-templates"
import { BRAND, button, eyebrow, frame, h1, noteBox, p, taglineFlourish, esc } from "@/lib/email/design"
import { findAuthUserByEmail, getSupabaseAdmin } from "@/lib/pawz-auth"

// ============================================================================
// POST /api/auth/partner-signup
//
// The email door of the partner application — the Booking pattern, word
// for word in mechanism (api/auth/booking-signup is the sibling):
//
//   1. The account comes FIRST: a first-time authenticator becomes a
//      customer account (the one identity — partner contexts are earned
//      later, on approval, and hang off this same account). Find-or-create
//      the auth user, confirmed, and enroll the customer registry rows.
//   2. A Supabase magic link is generated server-side (admin.generateLink)
//      and delivered in OUR OWN email (Resend) — the link lands back on
//      the application door, the browser installs the session, the server
//      finalizes the portal session cookie, and the application resumes
//      exactly where the person was headed.
//
// Idempotent: an email that already has an account is never duplicated,
// and a link can be re-requested at any time.
// ============================================================================

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

// Where the browser actually is (gateway/preview aware) — the magic link
// must return the person to the page they're already on. (Same helper as
// booking-signup.)
function requestOrigin(req: NextRequest): string {
  const referer = req.headers.get("referer")
  if (referer) {
    try {
      const u = new URL(referer)
      const host = u.hostname.toLowerCase()
      if (u.protocol === "https:" && host !== "localhost" && !host.startsWith("127.")) {
        return u.origin
      }
    } catch { /* fall through */ }
  }
  const xfh = (req.headers.get("x-forwarded-host") || "").split(",")[0].trim().toLowerCase()
  if (xfh) {
    const proto = (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim().toLowerCase()
    return `${proto === "http" ? "http" : "https"}://${xfh}`
  }
  return (req.nextUrl.origin || process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "")
}

/** The return path is the application door and nothing else — a sign-in
 *  link minted here can only ever land a person back in the application
 *  flow (their own case page, or the door for their chosen path). */
function doorPath(next: unknown): string {
  const n = typeof next === "string" ? next : ""
  if (n === "/onboarding" || n.startsWith("/onboarding?") || n.startsWith("/onboarding/")) return n
  return "/onboarding"
}

function signinEmailHtml(name: string, link: string) {
  // The branded design-system frame — same look as every platform email.
  return frame({
    preheader: "One tap and you're signed in — your application picks up where you left off.",
    body: [
      eyebrow("Partner application"),
      h1(`Hi ${esc(name)},`),
      taglineFlourish(),
      p(
        "Click the button below to sign in and continue your partner application. If you're new here, signing in creates your account — then your application begins, and every answer saves as you go.",
      ),
      button(link, "Sign in and continue"),
      noteBox(
        "This link signs you in and expires in 24 hours. If you didn't request it, you can ignore this email — nothing changes on your account.",
      ),
    ].join(""),
    reason: `You're receiving this because you started a partner application at ${BRAND.url.replace(/^https?:\/\//, "")}.`,
  })
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const email = String(body.email || "").trim().toLowerCase()
    const next = doorPath(body.next)

    if (!EMAIL_RE.test(email)) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 })
    }

    const admin = getSupabaseAdmin()
    if (!admin) {
      return NextResponse.json({ error: "Sign-in is not configured yet. Please try again later." }, { status: 503 })
    }

    // 1. The account — find-or-create the ONE identity. A first-time
    //    authenticator becomes a customer (the Google door's own rule);
    //    no email is sent by this step (admin.createUser sends nothing).
    let authUser = await findAuthUserByEmail(admin, email).catch(() => null)
    if (!authUser) {
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: {
          full_name: email.split("@")[0],
          role: "customer",
        },
      })
      if (createError || !created?.user) {
        // Race: the account may have been created between lookup and create.
        authUser = await findAuthUserByEmail(admin, email).catch(() => null)
        if (!authUser) {
          console.error("[partner-signup] createUser failed:", createError?.message)
          return NextResponse.json({ error: "Could not create your account. Please try again." }, { status: 502 })
        }
      } else {
        authUser = created.user
      }
    }
    // The customer registry rows (CRM person + portal account) — the same
    // enrollment the Google customer door performs. Best-effort, never
    // blocks the sign-in.
    try {
      const { enrollCustomer } = await import("@/lib/auth/enroll-customer")
      await enrollCustomer({ email, source: "walkin" })
    } catch { /* non-fatal */ }

    // 2. The magic link — generated server-side so no anon-key OTP
    //    templating depends on dashboard settings; sent in our own email.
    const origin = requestOrigin(req)
    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email,
      options: { redirectTo: `${origin}${next}` },
    })
    if (linkError || !linkData?.properties?.hashed_token) {
      console.error("[partner-signup] generateLink failed:", linkError?.message)
      return NextResponse.json({ error: "Could not create your sign-in link. Please try again." }, { status: 502 })
    }
    const link = linkData.properties.action_link || `${origin}${next}`

    // 3. Deliver it — OUR email, OUR words, the platform's look.
    const derivedName = email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase())
    const send = await sendEmail({
      to: email,
      template: "partner_signup_link",
      subject: "Sign in to your All About Pawz application",
      html: signinEmailHtml(derivedName, link),
      variables: toResendVariables({ name: derivedName, signinUrl: link }),
    })
    if (!send.ok) {
      console.error("[partner-signup] email send failed:", send.error)
      return NextResponse.json({ error: "The sign-in email could not be sent. Please try again." }, { status: 502 })
    }

    return NextResponse.json({ sent: true, email })
  } catch (err: any) {
    console.error("[POST /api/auth/partner-signup]", err)
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
