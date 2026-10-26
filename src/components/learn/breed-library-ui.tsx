// ---------------------------------------------------------------------------
// Breed Library presentational pieces (server components): the breed
// card used by the index grid and the detail page's related rail, and
// the 1–5 trait meter. Styling follows the education surfaces' idiom
// (Tailwind utilities, ink #17191c, teal #087b72, hairline #eceef0,
// serif display type) — placement of the existing design, not a new one.
// ---------------------------------------------------------------------------

import Link from "next/link"
import { breedCardLine, type BreedEntry } from "@/lib/pets/breed-library-core"

export function BreedCard({ entry }: { entry: BreedEntry }) {
  const meta: string[] = []
  if (entry.breedGroup) meta.push(entry.breedGroup)
  if (entry.lifeSpan) meta.push(`${entry.lifeSpan} years`)
  return (
    <Link
      href={entry.path}
      className="group flex flex-col overflow-hidden rounded-2xl border border-[#eceef0] bg-white transition-colors hover:border-[#087b72]"
    >
      {entry.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={entry.imageUrl}
          alt={`${entry.name} — ${entry.species === "cat" ? "cat" : "dog"} breed`}
          loading="lazy"
          className="aspect-[4/3] w-full object-cover"
        />
      ) : (
        <div className="flex aspect-[4/3] w-full items-center justify-center bg-[#eef2ed] font-serif text-5xl text-[#126e68]">
          {entry.name.charAt(0)}
        </div>
      )}
      <div className="flex flex-1 flex-col gap-1 p-4">
        <h3 className="font-serif text-[19px] leading-snug text-[#17191c] group-hover:text-[#087b72]">
          {entry.name}
        </h3>
        {meta.length > 0 && (
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#6c726b]">{meta.join(" · ")}</p>
        )}
        <p className="text-[13px] leading-relaxed text-[#6c726b]">{breedCardLine(entry)}</p>
      </div>
    </Link>
  )
}

/** A catalogued 1–5 trait as a dot meter. Rendered only for values the
 *  catalogue actually carries — the caller omits absent traits. */
export function TraitMeter({ label, value }: { label: string; value: number }) {
  const v = Math.min(5, Math.max(0, Math.round(value)))
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <span className="text-[13px] font-semibold text-[#17191c]">{label}</span>
      <span className="flex items-center gap-1.5" role="img" aria-label={`${label}: ${v} of 5`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            className={`h-2.5 w-2.5 rounded-full border ${
              i <= v ? "border-[#126e68] bg-[#126e68]" : "border-[#c3c9c3] bg-white"
            }`}
          />
        ))}
      </span>
    </div>
  )
}
