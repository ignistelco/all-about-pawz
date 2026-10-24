import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"

// GET /api/newsletter/confirm?token=… — the landing for the double
// opt-in email (owner directive 2026-10-24). The token is the
// subscriber row's confirm_token (migration 20261172): a hit flips
// the row to confirmed, stamps confirmed_at, and burns the token, so
// the link works exactly once. A miss — unknown, rotated, or already
// burned — gets the same calm page shape with the honest message
// (an already-confirmed subscriber re-clicking an old email lands
// here too, and the copy covers it).
//
// The response is a small self-contained branded page: this route is
// the whole surface, reached only from the email.

export const dynamic = "force-dynamic"

const TOKEN_RE = /^[a-f0-9]{32,128}$/

function page(title: string, heading: string, body: string): NextResponse {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — All About Pawz</title></head>
<body style="margin:0;background:#faf7f2;font-family:Georgia,'Times New Roman',serif;color:#292018;">
  <div style="max-width:520px;margin:12vh auto 0;padding:0 24px;text-align:center;">
    <p style="font-size:12px;letter-spacing:3px;text-transform:uppercase;color:#b45309;margin:0 0 14px;">All About Pawz</p>
    <h1 style="font-size:32px;line-height:1.2;margin:0 0 14px;">${heading}</h1>
    <p style="font-size:16px;line-height:1.65;font-family:Arial,Helvetica,sans-serif;color:#57534e;margin:0 0 26px;">${body}</p>
    <a href="https://www.aapawz.com/shop" style="display:inline-block;background:#b45309;color:#fff;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;letter-spacing:1px;text-decoration:none;padding:13px 30px;border-radius:999px;">START SHOPPING</a>
    <p style="margin:34px 0 0;font-size:12px;font-family:Arial,Helvetica,sans-serif;color:#a8a29e;">All About Pawz LLC · Memphis, TN</p>
  </div>
</body></html>`
  return new NextResponse(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  })
}

export async function GET(req: NextRequest) {
  const token = (req.nextUrl.searchParams.get("token") || "").trim()
  if (!TOKEN_RE.test(token)) {
    return page(
      "Link not recognized",
      "That link doesn't work",
      "This confirmation link isn't one we can match — it may have been replaced by a newer signup email. If you'd like the newsletter, sign up again on the site and use the newest email we send you.",
    )
  }

  try {
    const rows = await pgQueryStrict<{ id: string; email: string }>(
      `update public.newsletter_subscribers
          set confirmed = true, confirmed_at = now(), confirm_token = null
        where confirm_token = $1 and confirmed = false
        returning id, email`,
      [token],
    )
    if (rows.length === 0) {
      return page(
        "Already confirmed",
        "You're all set",
        "This subscription is already confirmed — or the link was replaced by a newer one. Either way, if you signed up, you're on the list and there's nothing more to do.",
      )
    }
    return page(
      "Subscription confirmed",
      "You're on the list!",
      "Your newsletter subscription is confirmed. Welcome to the pack — new products, grooming tips, and exclusive offers, never spam. Unsubscribe anytime from any email we send.",
    )
  } catch (e) {
    console.error("[newsletter/confirm]", e)
    return page(
      "Something went wrong",
      "We couldn't confirm just now",
      "Something on our side hiccuped. Please click the button in your email once more in a few minutes — your signup is saved and the link stays valid.",
    )
  }
}
