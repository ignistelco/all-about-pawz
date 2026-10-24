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

interface Storefront {
  id: string
  displayName: string
  bio: string | null
  photoUrl: string | null
  specialties: string[]
  timezone: string
  upcomingWindows: Window[]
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
            className="inline-flex items-center gap-1.5 bg-ink px-5 py-3 text-[10px] font-bold tracking-[0.14em] text-white transition-colors hover:bg-black"
          >
            SIGN IN VIA THE TELEMED PORTAL →
          </Link>
          <Link
            href="/book/vet"
            className="inline-flex items-center gap-1.5 border border-ink px-5 py-3 text-[10px] font-bold tracking-[0.14em] text-ink transition-colors hover:bg-ink hover:text-white"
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
            className="inline-flex items-center gap-1.5 bg-ink px-5 py-3 text-[10px] font-bold tracking-[0.14em] text-white transition-colors hover:bg-black"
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
    </div>
  )
}
