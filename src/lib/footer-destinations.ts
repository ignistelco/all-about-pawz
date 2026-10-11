export const FOOTER_DESTINATIONS = {
  "pet-insurance": { title: "Pet Insurance", description: "Explore pet insurance resources that can help families plan for care." },
} as const

export function footerDestination(slug: string) {
  return FOOTER_DESTINATIONS[slug as keyof typeof FOOTER_DESTINATIONS]
}
