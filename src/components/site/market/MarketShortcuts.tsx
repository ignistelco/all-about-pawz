import React from "react"
import Link from "next/link"
import { categoryImage, departmentImage, animalImage } from "@/lib/shop/category-images"

// ---------------------------------------------------------------------------
// MarketShortcuts — the animal landing pages' photo-circle row (Task 3),
// the /shop design's taxonomy-shortcuts scoped to THIS animal's live groups:
// every circle is a REAL route link to the group's category page.
//   /shop/dog → circles for Dog Food, Dog Treats, Grooming & Bathing, …
// Server component (plain links + images).
// ---------------------------------------------------------------------------

export function MarketShortcuts({
  items,
}: {
  items: { label: string; href: string; image: string | null; iconKey?: string }[]
}) {
  if (items.length === 0) return null
  return (
    <div className="taxonomy-shortcuts" id="taxonomyShortcuts" aria-label="Shop by category">
      {items.map((s) => (
        <Link
          key={s.href}
          href={s.href}
          className="animal-shortcut link"
          aria-label={`Shop ${s.label}`}
        >
          <span className="animal-circle">
            {s.image ? (
              <img src={s.image} alt={s.label} loading="lazy" referrerPolicy="no-referrer" />
            ) : (
              <span className="shortcut-letter" aria-hidden="true">
                {s.label.charAt(0).toUpperCase()}
              </span>
            )}
          </span>
          <span>{s.label}</span>
        </Link>
      ))}
    </div>
  )
}

/** Circle items for an animal's live groups (hero image → static category
 *  image → department image → animal image → initial-letter last resort). */
export function groupShortcutItems(
  animalSlug: string,
  groups: { slug: string; name: string; heroImageUrl: string | null; productCount: number }[],
): { label: string; href: string; image: string | null; iconKey: string }[] {
  return groups
    .filter((g) => g.productCount > 0)
    .slice(0, 12)
    .map((g) => {
      const href = `/shop/${animalSlug}/${g.slug}`
      return {
        label: g.name,
        href,
        image: g.heroImageUrl ?? categoryImage(href) ?? departmentImage(animalSlug, g.name) ?? animalImage(animalSlug) ?? null,
        iconKey: `${animalSlug}/${g.slug}`,
      }
    })
}
