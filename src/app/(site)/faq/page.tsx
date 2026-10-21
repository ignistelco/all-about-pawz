export const dynamic = 'force-dynamic'
import { Divider } from "@/components/site/brand"
import Link from "next/link"
import { HeroCtas } from "@/components/site/hero-ctas"
import { FaqAccordion } from "@/components/site/islands/faq-accordion"
import { PolicyBoxes } from "@/components/site/islands/policy-boxes"
import { PageHeader } from "@/components/site/site-chrome"
import { getResource } from "@/lib/site-data"
import { SITE_URL } from "@/lib/site-url"

export const metadata = {
  title: "FAQ & Policies | All About Pawz",
  description: "Answers to common questions and the policies that keep every appointment safe and on time.",
  alternates: { canonical: `${SITE_URL}/faq` },
}

type Faq = { id: string; question: string; answer: string }

export default async function FaqPage() {
  let faqs: Faq[] = []
  try {
    faqs = (await getResource<Faq>("faqs")) || []
  } catch {
    faqs = []
  }

  const seen = new Set<string>()
  const uniqueFaqs = faqs.filter((faq) => {
    if (!faq.question || !faq.answer || seen.has(faq.question)) return false
    seen.add(faq.question)
    return true
  })
  const faqJsonLd =
    uniqueFaqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: uniqueFaqs.map((faq) => ({
            "@type": "Question",
            name: faq.question,
            acceptedAnswer: { "@type": "Answer", text: faq.answer },
          })),
        }
      : null

  return (
    <>
      <PageHeader n="10" label="FAQ / POLICIES" />

      <section className="grid grid-cols-1 lg:min-h-[520px] lg:grid-cols-[1fr_1.25fr]">
        <div className="marble flex flex-col justify-center bg-cream px-8 py-16 lg:px-12">
          <h1 className="font-display text-[46px] leading-[1.08] text-ink lg:text-[58px]">Good<br />To Know.</h1>
          <div className="mt-6"><Divider /></div>
          <p className="mt-6 max-w-[330px] text-[12.5px] leading-[1.85] text-ink-soft">
            Everything you might want to ask before your first visit, and the house rules that keep every pup safe and every appointment on time.
          </p>
          <HeroCtas />
        </div>
        <div className="relative min-h-[300px]">
          <img
            src="/FAQ-Policies/faqhero-v3.jpeg"
            alt="Fluffy white poodle with blue-tipped ears and a blue bow tie sitting in the All About Pawz salon"
            width={1448}
            height={1206}
            className="absolute inset-0 h-full w-full object-cover object-bottom"
          />
        </div>
      </section>

      <section className="border-y border-gold/25 bg-white px-8 py-7 lg:px-12">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="eyebrow">POLICIES</p>
            <p className="mt-2 max-w-xl text-[12.5px] leading-relaxed text-ink-soft">Need a policy, term, or privacy information? Browse our policies — each one lives on its own page. For guides and how-to help, visit the Help Center.</p>
          </div>
          <Link href="/docs/legal" className="btn-ghost shrink-0">VIEW POLICIES</Link>
        </div>
      </section>

      <section className="bg-ink px-8 py-8 lg:px-12">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="eyebrow-dark">HOUSE RULES</p>
          <p className="text-[11px] text-on-dark-muted">Tap a policy to read the full details</p>
        </div>
        <PolicyBoxes />
      </section>

      <section className="marble grid grid-cols-1 gap-10 bg-cream px-8 py-14 lg:grid-cols-[0.7fr_1fr] lg:px-12">
        <div className="relative hidden min-h-[200px] lg:block">
          <img
            src="/FAQ-Policies/faq2.png"
            alt="Groomed miniature schnauzer with a happy smile beside the FAQ list"
            width={318}
            height={597}
            className="absolute bottom-0 left-0 h-full w-full object-contain object-bottom"
          />
        </div>
        <div className="min-w-0">
          <FaqAccordion initialFaqs={faqs} />
        </div>
      </section>

      {faqJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      )}
    </>
  )
}
