import { PageHeader } from "@/components/site/site-chrome"
import { FeedbackForm } from "@/components/site/islands/feedback-form"
import { SITE_URL } from "@/lib/site-url"

export const metadata = {
  title: "Feedback | All About Pawz",
  description: "Tell All About Pawz what you loved, what fell short, or what you'd love to see next — a human reads every note.",
  alternates: { canonical: `${SITE_URL}/feedback` },
}

// /feedback — the feedback pattern's public surface (src/lib/feedback.ts).
// Submissions land in feedback_submissions and file into the Support
// Desk under the 'feedback' category; the confirmation email and the
// desk reference come back through the alerts pattern.
export default function FeedbackPage() {
  return (
    <>
      <PageHeader n="11" label="FEEDBACK" />
      <section className="bg-cream px-8 py-16 lg:px-12">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="font-display text-[34px] leading-[1.15] text-ink">Tell us how we&apos;re doing</h1>
          <p className="mx-auto mt-4 max-w-xl text-[13.5px] leading-[1.8] text-ink-soft">
            Loved a groom? Something on the site drove you up the wall? An idea for the shop?
            This is the direct line — every note lands with our team, and if it needs a reply,
            we&apos;ll write back to your email.
          </p>
          <div className="mt-10">
            <FeedbackForm />
          </div>
        </div>
      </section>
    </>
  )
}
