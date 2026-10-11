import { PageHeader } from "@/components/site/site-chrome"
import { VetConsultForm } from "@/components/site/islands/vet-consult-form"
import { SITE_URL } from "@/lib/site-url"

export const metadata = {
  title: "Talk to a Vet | All About Pawz",
  description: "Describe what's going on and a licensed partner veterinarian will follow up. Tele-vet consults from All About Pawz.",
  alternates: { canonical: `${SITE_URL}/book/vet` },
}

export default function BookVetPage() {
  return (
    <>
      <PageHeader n="09" label="TALK TO A VET" />
      <section className="mx-auto max-w-[820px] px-6 py-14">
        <h1 className="font-display text-[38px] leading-[1.1] text-ink">Talk to a vet</h1>
        <p className="mt-4 max-w-[560px] text-[13px] leading-[1.85] text-ink-soft">
          Tell us what&apos;s happening and a licensed partner veterinarian will follow up. If it looks like an
          emergency, call your nearest emergency clinic now.
        </p>
        <div className="mt-8">
          <VetConsultForm />
        </div>
      </section>
    </>
  )
}
