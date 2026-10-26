"use client"

import { useEffect, useState } from "react"
import Link from "next/link"

// ============================================================================
// §14.1 — the PUBLIC vet storefront island. Reads the credentialing-gated
// storefront API (/api/telemed/storefront/[vetId]): only a vet whose
// credential is VERIFIED and whose roster status is active presents at
// all — anyone else answers 404 there, and this island renders the same
// honest "not available" state whether the vet is unknown or not yet
// credentialed. The API requires a signed-in account (the portal's
// session posture), so a signed-out visitor gets the sign-in gate, never
// a fabricated profile.
// ============================================================================

interface Window {
  id: string
  stateCode: string
  startTime: string
  endTime: string
}

interface Listing {
  id: string
  name: string
  description: string | null
  durationMinutes: number
}

interface CarePackage {
  id: string
  name: string
  description: string | null
  includes: string | null
  priceCents: number
  followUpCount: number
  validityDays: number | null
}

interface VetReview {
  id: string
  rating: number
  reviewText: string | null
  createdAt: string
}

interface Storefront {
  id: string
  displayName: string
  bio: string | null
  photoUrl: string | null
  specialties: string[]
  timezone: string
  upcomingWindows: Window[]
  listings: Listing[]
  packages: CarePackage[]
  rating: { average: number | null; count: number }
  reviews: VetReview[]
}

function stars(rating: number): string {
  const full = Math.max(0, Math.min(5, Math.round(rating)))
  return "★".repeat(full) + "☆".repeat(5 - full)
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

type State =
  | { kind: "loading" }
  | { kind: "gate" }
  | { kind: "unavailable" }
  | { kind: "ready"; storefront: Storefront }

function formatWindow(w: Window, tz: string): string {
  try {
    const start = new Date(w.startTime)
    const end = new Date(w.endTime)
    const day = start.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: tz,
    })
    const from = start.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: tz,
    })
    const to = end.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: tz,
    })
    return `${day} · ${from} – ${to}${w.stateCode ? ` · ${w.stateCode}` : ""}`
  } catch {
    return w.startTime
  }
}

export default function StorefrontClient({ vetId }: { vetId: string }) {
  const [state, setState] = useState<State>({ kind: "loading" })

  useEffect(() => {
    let live = true
    fetch(`/api/telemed/storefront/${vetId}`, { credentials: "same-origin" })
      .then(async (res) => {
        if (!live) return
        if (res.status === 401) return setState({ kind: "gate" })
        if (res.status === 404) return setState({ kind: "unavailable" })
        if (!res.ok) return setState({ kind: "unavailable" })
        const data = await res.json()
        if (data?.storefront) {
          setState({ kind: "ready", storefront: data.storefront })
        } else {
          setState({ kind: "unavailable" })
        }
      })
      .catch(() => {
        if (live) setState({ kind: "unavailable" })
      })
    return () => {
      live = false
    }
  }, [vetId])

  if (state.kind === "loading") {
    return (
      <p className="text-[12.5px] leading-[1.85] text-ink-soft">
        Loading this veterinarian&rsquo;s profile…
      </p>
    )
  }

  if (state.kind === "gate") {
    return (
      <div className="max-w-[520px]">
        <h2 className="font-display text-[28px] leading-[1.15] text-ink">
          Sign in to view this veterinarian.
        </h2>
        <p className="mt-4 text-[12.5px] leading-[1.85] text-ink-soft">
          Vet profiles and booking windows are shown to signed-in pet
          owners, so your pet&rsquo;s record can carry straight into the
          visit. Sign in through the telemedicine portal and you&rsquo;ll
          land right back on the booking path.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/telemed"
            className="inline-flex items-center gap-1.5 border border-border bg-white px-5 py-3 text-[10px] font-bold tracking-[0.14em] text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5"
          >
            SIGN IN VIA THE TELEMED PORTAL →
          </Link>
          <Link
            href="/book/vet"
            className="inline-flex items-center gap-1.5 border border-brand-teal/50 bg-white px-5 py-3 text-[10px] font-bold tracking-[0.14em] text-brand-teal transition-colors hover:border-brand-teal hover:bg-brand-teal/5"
          >
            BROWSE BOOKING OPTIONS
          </Link>
        </div>
      </div>
    )
  }

  if (state.kind === "unavailable") {
    return (
      <div className="max-w-[520px]">
        <h2 className="font-display text-[28px] leading-[1.15] text-ink">
          This veterinarian isn&rsquo;t bookable right now.
        </h2>
        <p className="mt-4 text-[12.5px] leading-[1.85] text-ink-soft">
          Only credential-verified veterinarians on the active telemedicine
          roster present a storefront, and this profile isn&rsquo;t one of
          them at the moment. The full directory and booking paths are
          still open to you.
        </p>
        <div className="mt-8">
          <Link
            href="/book/vet"
            className="inline-flex items-center gap-1.5 border border-border bg-white px-5 py-3 text-[10px] font-bold tracking-[0.14em] text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5"
          >
            FIND A VETERINARIAN →
          </Link>
        </div>
      </div>
    )
  }

  const s = state.storefront
  return (
    <div className="max-w-[720px]">
      <div className="flex flex-wrap items-start gap-6">
        {s.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={s.photoUrl}
            alt={s.displayName}
            className="h-28 w-28 rounded-full object-cover"
          />
        ) : null}
        <div className="min-w-[260px] flex-1">
          <h2 className="font-display text-[34px] leading-[1.1] text-ink">
            {s.displayName}
          </h2>
          <p className="mt-2 text-[10px] font-bold tracking-[0.14em] text-ink-soft">
            CREDENTIAL-VERIFIED · TELEMEDICINE ROSTER
          </p>
          {s.rating.count > 0 && s.rating.average != null ? (
            <p className="mt-2 text-[12.5px] text-ink">
              <span aria-hidden="true">{stars(s.rating.average)}</span>{" "}
              {s.rating.average.toFixed(1)} · {s.rating.count}{" "}
              {s.rating.count === 1 ? "review" : "reviews"} from completed
              consults
            </p>
          ) : null}
          {s.specialties.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {s.specialties.map((sp) => (
                <span
                  key={sp}
                  className="border border-ink/30 px-3 py-1 text-[10px] font-bold tracking-[0.1em] text-ink"
                >
                  {sp.toUpperCase()}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {s.bio ? (
        <p className="mt-8 max-w-[560px] text-[12.5px] leading-[1.85] text-ink-soft">
          {s.bio}
        </p>
      ) : null}

      <h3 className="mt-12 text-[10px] font-bold tracking-[0.14em] text-ink">
        UPCOMING BOOKABLE WINDOWS
      </h3>
      {s.upcomingWindows.length > 0 ? (
        <ul className="mt-4 divide-y divide-ink/10 border-y border-ink/10">
          {s.upcomingWindows.map((w) => (
            <li
              key={w.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span className="text-[12.5px] text-ink">
                {formatWindow(w, s.timezone)}
              </span>
              <Link
                href="/book/vet/book"
                className="text-[10px] font-bold tracking-[0.14em] text-ink underline underline-offset-4 hover:text-black"
              >
                BOOK →
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-[12.5px] leading-[1.85] text-ink-soft">
          No open windows are posted right now. Availability changes as
          veterinarians declare new shifts — check back soon, or start
          with e-Triage and we&rsquo;ll route you to the right next step.
        </p>
      )}

      {s.listings.length > 0 ? (
        <>
          <h3 className="mt-12 text-[10px] font-bold tracking-[0.14em] text-ink">
            CONSULT TYPES &amp; DURATIONS
          </h3>
          <ul className="mt-4 divide-y divide-ink/10 border-y border-ink/10">
            {s.listings.map((l) => (
              <li key={l.id} className="py-3">
                <span className="text-[12.5px] font-medium text-ink">
                  {l.name}
                </span>
                <span className="text-[12.5px] text-ink-soft">
                  {" "}
                  · {l.durationMinutes} minutes
                </span>
                {l.description ? (
                  <p className="mt-1 text-[12.5px] leading-[1.7] text-ink-soft">
                    {l.description}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {s.packages.length > 0 ? (
        <>
          <h3 className="mt-12 text-[10px] font-bold tracking-[0.14em] text-ink">
            PACKAGES &amp; FOLLOW-UP PLANS
          </h3>
          <ul className="mt-4 divide-y divide-ink/10 border-y border-ink/10">
            {s.packages.map((p) => (
              <li key={p.id} className="py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <span className="text-[12.5px] font-medium text-ink">
                    {p.name}
                  </span>
                  <span className="text-[12.5px] font-semibold text-ink">
                    {money(p.priceCents)}
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] leading-[1.7] text-ink-soft">
                  {[
                    p.followUpCount > 0
                      ? `${p.followUpCount} follow-up consult${p.followUpCount === 1 ? "" : "s"} included`
                      : null,
                    p.validityDays ? `valid ${p.validityDays} days` : null,
                    p.includes,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {p.description ? (
                  <p className="mt-1 text-[12.5px] leading-[1.7] text-ink-soft">
                    {p.description}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h3 className="mt-12 text-[10px] font-bold tracking-[0.14em] text-ink">
        RATINGS &amp; REVIEWS
      </h3>
      {s.reviews.length > 0 ? (
        <ul className="mt-4 divide-y divide-ink/10 border-y border-ink/10">
          {s.reviews.map((r) => (
            <li key={r.id} className="py-3">
              <span aria-hidden="true" className="text-[12.5px] text-ink">
                {stars(r.rating)}
              </span>
              <span className="ml-2 text-[11px] text-ink-soft">
                {new Date(r.createdAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}{" "}
                · from a completed consult
              </span>
              {r.reviewText ? (
                <p className="mt-1 max-w-[560px] text-[12.5px] leading-[1.7] text-ink-soft">
                  {r.reviewText}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-[12.5px] leading-[1.85] text-ink-soft">
          No reviews yet. Reviews come from pet owners after a completed
          consult — each consult can be reviewed once.
        </p>
      )}

      <ReviewPanel vetId={s.id} />
    </div>
  )
}

// §14.5 — the review form. It renders only for a signed-in owner who
// holds a completed, not-yet-reviewed consult with this vet (the API
// answers the eligibility); everyone else sees nothing here — the
// reviews list above is the public face.
function ReviewPanel({ vetId }: { vetId: string }) {
  const [state, setState] = useState<
    | { kind: "hidden" }
    | { kind: "form" }
    | { kind: "mine"; review: VetReview }
    | { kind: "done" }
  >({ kind: "hidden" })
  const [rating, setRating] = useState(5)
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    fetch(`/api/customer/telemedicine/reviews?vetId=${vetId}`, {
      credentials: "same-origin",
    })
      .then(async (res) => {
        if (!live || !res.ok) return
        const data = await res.json()
        if (data?.myReview) {
          setState({ kind: "mine", review: data.myReview })
        } else if (data?.reviewableSessionId) {
          setState({ kind: "form" })
        }
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [vetId])

  if (state.kind === "hidden") return null

  if (state.kind === "mine" || state.kind === "done") {
    return (
      <p className="mt-6 border border-ink/15 px-4 py-3 text-[12.5px] leading-[1.7] text-ink-soft">
        {state.kind === "done"
          ? "Thank you — your review is live on this profile."
          : "You've reviewed this veterinarian — thank you. Each completed consult can be reviewed once."}
      </p>
    )
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await fetch("/api/customer/telemedicine/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          vetId,
          rating,
          reviewText: text.trim() ? text.trim() : null,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? "That review didn't save. Please try again.")
        return
      }
      setState({ kind: "done" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-6 border border-ink/15 px-4 py-4"
    >
      <p className="text-[10px] font-bold tracking-[0.14em] text-ink">
        REVIEW YOUR CONSULT
      </p>
      <div className="mt-3 flex items-center gap-1" role="radiogroup" aria-label="Your rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            onClick={() => setRating(n)}
            className="px-1 text-[20px] leading-none text-ink"
          >
            {n <= rating ? "★" : "☆"}
          </button>
        ))}
        <span className="ml-2 text-[12px] text-ink-soft">{rating} of 5</span>
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={2000}
        placeholder="How did the visit go? (optional)"
        className="mt-3 w-full border border-ink/20 bg-white px-3 py-2 text-[12.5px] leading-[1.7] text-ink"
      />
      {error ? (
        <p className="mt-2 text-[12px] text-red-700">{error}</p>
      ) : null}
      <button
        type="submit"
        disabled={busy}
        className="mt-3 inline-flex items-center gap-1.5 border border-border bg-white px-5 py-3 text-[10px] font-bold tracking-[0.14em] text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50"
      >
        {busy ? "SAVING…" : "POST REVIEW →"}
      </button>
    </form>
  )
}
