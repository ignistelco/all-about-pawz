import Link from "next/link"
import { PageHeader } from "@/components/site/site-chrome"
import { SITE_URL } from "@/lib/site-url"
import StorefrontClient from "./storefront-client"

// ============================================================================
// §14.1 — the public vet profile / storefront page. The shell is public;
// the presentation itself is read through the credentialing-gated
// storefront API by the client island (signed-in read, VERIFIED +
// active vets only). Until this leaf existed the API had no page that
// consumed it — a visitor could not open a vet storefront URL at all.
// ============================================================================

export const metadata = {
  title: "Veterinarian Profile | All About Pawz",
  description:
    "A credential-verified telemedicine veterinarian's profile, specialties, and upcoming bookable windows.",
  alternates: { canonical: `${SITE_URL}/vets` },
}

export default async function VetStorefrontPage({
  params,
}: {
  params: Promise<{ vetId: string }>
}) {
  const { vetId } = await params
  return (
    <>
      <PageHeader n="14" label="VETERINARIAN" />
      <section className="marble bg-cream px-8 py-14 lg:px-12">
        <Link
          href="/book/vet"
          className="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[0.14em] text-ink-soft transition-colors hover:text-black"
        >
          ← BACK TO BOOK VETERINARY CARE
        </Link>
        <div className="mt-8">
          <StorefrontClient vetId={vetId} />
        </div>
      </section>
    </>
  )
}
