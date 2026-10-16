import { NextRequest, NextResponse } from "next/server"
import { feedbackTopicLabel, submitFeedback } from "@/lib/feedback"
import { notifyCapture } from "@/lib/notify"
import { feedbackReceivedHtml } from "@/lib/email/templates/support"
import { esc, simpleEmail } from "@/lib/email/design"

// POST /api/feedback — the public feedback endpoint (feedback pattern).
//
// The submission lands in feedback_submissions AND files into the
// Support Desk under the 'feedback' category (src/lib/feedback.ts);
// the submitter's receipt and the operator alert ride the alerts
// pattern (src/lib/notify.ts) — awaited, recorded in email_messages,
// and the response reports the receipt's real outcome.

export const dynamic = "force-dynamic"

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const TOPICS = ["general", "website", "booking", "shop", "grooming", "learning", "suggestion", "problem"]

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)

  const name = typeof b?.name === "string" ? b.name.trim().slice(0, 120) : ""
  const email = typeof b?.email === "string" ? b.email.trim().slice(0, 200) : ""
  const topicRaw = typeof b?.topic === "string" ? b.topic.trim() : "general"
  const topic = TOPICS.includes(topicRaw) ? topicRaw : "general"
  const message = typeof b?.message === "string" ? b.message.trim().slice(0, 4000) : ""
  const source = typeof b?.source === "string" ? b.source.trim().slice(0, 80) : "site"
  const pagePath = typeof b?.pagePath === "string" ? b.pagePath.trim().slice(0, 300) : null
  const ratingRaw = typeof b?.rating === "number" ? Math.round(b.rating) : null
  const rating = ratingRaw != null && ratingRaw >= 1 && ratingRaw <= 5 ? ratingRaw : null

  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Enter a valid email so we can reply." }, { status: 400 })
  }
  if (!message) {
    return NextResponse.json({ error: "Tell us what's on your mind first." }, { status: 400 })
  }

  let result: { id: string; ticketId: string | null; ticketRef: string | null }
  try {
    result = await submitFeedback({ name: name || null, email, topic, rating, message, source, pagePath })
  } catch (e) {
    const code = (e as { code?: string } | null)?.code
    const msg = e instanceof Error ? e.message : String(e)
    if (code === "42P01" || /relation .* does not exist/i.test(msg)) {
      return NextResponse.json(
        { error: "Feedback isn't configured yet." },
        { status: 503 },
      )
    }
    console.error("[feedback]", e)
    return NextResponse.json(
      { error: "Could not send your feedback right now. Please try again later." },
      { status: 500 },
    )
  }

  const firstName = name ? name.split(/\s+/)[0] : undefined
  const notice = await notifyCapture({
    user: {
      to: email.toLowerCase(),
      template: "feedback_received",
      subject: "Thanks for the feedback — All About Pawz",
      html: feedbackReceivedHtml({ firstName, ticketRef: result.ticketRef || undefined }),
    },
    operator: {
      template: "feedback_admin",
      subject: `New feedback — ${feedbackTopicLabel(topic)}${result.ticketRef ? ` [${result.ticketRef}]` : ""}`,
      html: simpleEmail({
        preheader: `New feedback (${feedbackTopicLabel(topic)}) just landed.`,
        eyebrowText: "Feedback",
        heading: "New feedback",
        paragraphs: [esc(message).slice(0, 600)],
        rows: [
          { label: "Topic", value: feedbackTopicLabel(topic) },
          { label: "From", value: name ? `${name} <${email.toLowerCase()}>` : email.toLowerCase() },
          ...(rating != null ? [{ label: "Rating", value: `${rating} / 5` }] : []),
          ...(result.ticketRef ? [{ label: "Desk ticket", value: result.ticketRef }] : []),
        ],
        cta: { href: "https://www.aapawz.com/admin/support", label: "Open the Support Desk" },
        reason: "You're receiving this because you're an All About Pawz admin.",
      }),
    },
  })

  return NextResponse.json(
    {
      ok: true,
      id: result.id,
      ticketRef: result.ticketRef,
      confirmation: notice.user.ok ? "sent" : "failed",
    },
    { status: 201 },
  )
}
