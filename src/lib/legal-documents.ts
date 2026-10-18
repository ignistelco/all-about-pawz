export type LegalDocument = {
  slug: string
  title: string
  description: string
  group: "Appointments & salon" | "Shopping & orders" | "Privacy & website" | "Company & community"
  /** Built-in text, shown until the owner publishes the document from the admin portal. */
  body?: string
}

const SUSTAINABILITY_BODY = [
  "Caring for pets and caring for the places they live go together. This page describes how All About Pawz approaches environmental responsibility in the salon and in the shop.",
  "IN THE SALON",
  "We groom with only as much water, product, and energy as a safe, thorough groom needs. Towels and dryers are reused and maintained rather than replaced, and we choose grooming products formulated for pets and, where a good option exists, with gentler ingredients and less packaging.",
  "IN THE SHOP",
  "We build our catalog around durable products that last, and we flag natural, recyclable, and responsibly made options so you can choose them. We pack orders to protect the product with the least material that does the job, and we reuse shipping materials where we can.",
  "OUR SUPPLIERS",
  "We prefer suppliers and brands that are open about how their products are made and that respond when we ask questions about materials and packaging.",
  "IN OUR COMMUNITY",
  "We support local Memphis animal-welfare efforts and keep pets out of the waste stream by encouraging repair, reuse, and donation of gently used supplies.",
  "WHAT YOU CAN DO",
  "Choose durable items over disposable ones, ask your groomer about product options, and tell us what you would like to see. Questions or ideas: support@aapawz.com.",
].join("\n")

export const LEGAL_DOCUMENTS: LegalDocument[] = [
  { slug: "cancellations", title: "Cancellations", description: "Appointment cancellation and rescheduling terms.", group: "Appointments & salon" },
  { slug: "late-arrivals", title: "Late Arrivals", description: "Arrival timing and appointment rescheduling guidance.", group: "Appointments & salon" },
  { slug: "matted-coats", title: "Matted Coats", description: "Safety-first handling and de-matting policy.", group: "Appointments & salon" },
  { slug: "vaccinations", title: "Vaccinations", description: "Required vaccination records for salon visits.", group: "Appointments & salon" },
  { slug: "refunds-returns", title: "Refunds & Returns", description: "Return eligibility and refund information.", group: "Shopping & orders" },
  { slug: "shipping-delivery", title: "Shipping & Delivery", description: "Order fulfillment, shipping, and delivery information.", group: "Shopping & orders" },
  { slug: "privacy-policy", title: "Privacy Policy", description: "How All About Pawz collects, uses, and protects personal information.", group: "Privacy & website" },
  { slug: "terms-of-service", title: "Terms of Service", description: "Terms governing use of All About Pawz services and website.", group: "Privacy & website" },
  { slug: "terms-of-use", title: "Terms of Use", description: "Rules and conditions for using this website.", group: "Privacy & website" },
  { slug: "privacy-choices", title: "Your Privacy Choices", description: "Manage cookies, marketing email, and data requests.", group: "Privacy & website" },
  { slug: "sustainability", title: "Sustainability", description: "How All About Pawz approaches environmental responsibility in the salon and the shop.", group: "Company & community", body: SUSTAINABILITY_BODY },
  { slug: "accessibility", title: "Accessibility", description: "Accessibility commitment and assistance information.", group: "Privacy & website" },
]

export function legalDocumentBySlug(slug: string): LegalDocument | undefined {
  return LEGAL_DOCUMENTS.find((document) => document.slug === slug)
}
