"use client"

// The application door. Identity is the door, not a step inside
// (Booking's rule): the first screen of every application is the ONE
// customer sign-in — Google, or the emailed sign-in link. The account
// type is never asked here: the applicant chose their path on the
// category page they came from, and it arrives with them (?type=…);
// a resume link arrives with its case (?case=…). Only once a session
// exists does anything application-shaped happen: the door asks the API
// to find-or-start the person's case for that path (the case is born
// bound to their account) and walks them into it.

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2, MailCheck } from "lucide-react"
import { createClient } from "@/lib/auth/client"
import { GoogleButton } from "@/components/pawz/auth/GoogleButton"
import { api, type ApplicantType } from "./types"

const CTA = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-orange-600 px-7 text-sm font-bold text-white transition-colors hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"

export interface DoorProps {
  type: ApplicantType | null
  typeLabel: string
  caseId: string | null
  authed: boolean
}

/** The door's return address — where sign-in lands the person back. */
function doorNext(type: ApplicantType | null, caseId: string | null): string {
  if (caseId) return `/onboarding?case=${encodeURIComponent(caseId)}`
  if (type) return `/onboarding?type=${encodeURIComponent(type)}`
  return "/onboarding"
}

export function DoorHeading({ typeLabel, caseId }: { typeLabel: string; caseId: string | null }) {
  return (
    <>
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">
        {caseId ? "Your application" : `${typeLabel} application`}
      </p>
      <h1 className="mt-3 font-bar text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl">
        {caseId ? "Pick up where you left off" : "Sign in to start your application"}
      </h1>
      <p className="mt-3 max-w-2xl text-base leading-relaxed text-stone-700">
        {caseId
          ? "Your application opens with the account that started it. Sign in with Google or your email and you'll land right back inside it."
          : "Sign in with Google or your email — that's the first step, before any questions. New here? Signing in creates your account. After that, your application walks you through one question at a time, and every answer saves as you go."}
      </p>
    </>
  )
}

/** The sign-in card (presentational — the rendered-copy audit renders it). */
export function DoorSignInCard({ next }: { next: string }) {
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const sendLink = async () => {
    setBusy(true); setError(null)
    try {
      const res = await fetch("/api/auth/partner-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), next }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(data.error || "Could not send your sign-in link — please try again.")
      setSent(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send your sign-in link — please try again.")
    } finally { setBusy(false) }
  }

  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-7">
      <h2 className="font-bar text-xl font-semibold text-neutral-950">Sign in</h2>
      <div className="mt-4">
        <GoogleButton portal="customer" next={next} />
      </div>
      <div className="my-5 flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-stone-500">
        <span className="h-px flex-1 bg-neutral-200" /> or with your email <span className="h-px flex-1 bg-neutral-200" />
      </div>
      {sent ? (
        <div role="status">
          <p className="flex items-center gap-2 text-sm font-bold text-stone-950"><MailCheck className="h-5 w-5 text-emerald-800" /> Check your email — we sent you a sign-in link</p>
          <p className="mt-2 text-sm leading-relaxed text-stone-700">
            We sent it to <strong>{email}</strong>. The link signs you in and brings you back here to
            continue — it expires in 24 hours. Didn&apos;t arrive? Check spam, or send it again.
          </p>
          <button type="button" onClick={sendLink} disabled={busy} className="mt-4 text-sm font-semibold text-stone-900 underline underline-offset-4 disabled:opacity-50">
            {busy ? "Sending…" : "Send the link again"}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label htmlFor="door-email" className="text-sm font-semibold text-stone-900">Email address</label>
            <input
              id="door-email" type="email" autoComplete="email" placeholder="you@example.com"
              value={email} onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) void sendLink() }}
              className="w-full rounded-md border border-neutral-300 px-3 py-2.5 text-sm text-neutral-950 outline-none placeholder:text-stone-400 focus:border-orange-600 focus:ring-1 focus:ring-orange-600"
            />
            <p className="text-xs leading-relaxed text-stone-600">
              We&apos;ll email you a sign-in link — no password to remember. If this email is new to us,
              signing in creates your account.
            </p>
          </div>
          {error ? <p className="text-sm text-red-800">{error}</p> : null}
          <button type="button" disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)} onClick={sendLink} className={CTA}>
            {busy ? "Sending…" : "Email me a sign-in link"}
          </button>
        </div>
      )}
    </section>
  )
}

export default function OnboardingDoor({ type, typeLabel, caseId, authed }: DoorProps) {
  const router = useRouter()
  const [phase, setPhase] = useState<"working" | "signin" | "error">(authed ? "working" : "signin")
  const [error, setError] = useState<string | null>(null)
  const startedRef = useRef(false)
  const next = doorNext(type, caseId)

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true

    const advance = async () => {
      setPhase("working")
      try {
        if (caseId) {
          router.replace(`/onboarding/${caseId}`)
          return
        }
        if (!type) {
          router.replace("/partners")
          return
        }
        const data = await api<{ id?: string }>("/api/onboarding/cases", {
          method: "POST",
          body: JSON.stringify({ type }),
        })
        if (!data.id) throw new Error("The application service returned an incomplete response — please try again.")
        router.replace(`/onboarding/${data.id}`)
      } catch (e) {
        // A session that expired between the page rendering and this call
        // lands back on the sign-in card — never on a dead end.
        if (e instanceof Error && /sign in/i.test(e.message)) {
          setPhase("signin")
          return
        }
        setError(e instanceof Error ? e.message : "Could not open your application — please try again.")
        setPhase("error")
      }
    }

    // The sign-in link's return: Supabase dropped the session tokens in
    // the URL hash — install the session, let the server finalize the
    // portal session cookie, then continue into the application. (The
    // booking flow's exact pattern.)
    const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : ""
    const params = new URLSearchParams(hash)
    const accessToken = params.get("access_token")
    const refreshToken = params.get("refresh_token")
    if (accessToken && refreshToken) {
      setPhase("working")
      ;(async () => {
        try {
          const supabase = createClient()
          await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
          window.history.replaceState(null, "", window.location.pathname + window.location.search)
          await fetch("/api/auth/email-link", { method: "POST" }).catch(() => {})
          await advance()
        } catch {
          setPhase("signin")
        }
      })()
      return
    }

    if (authed) void advance()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (phase === "working") {
    return (
      <p className="flex items-center gap-2 py-16 text-sm text-stone-600">
        <Loader2 className="h-4 w-4 animate-spin" /> Opening your application…
      </p>
    )
  }

  return (
    <div className="space-y-6">
      <DoorHeading typeLabel={typeLabel} caseId={caseId} />
      {phase === "error" ? (
        <section className="rounded-xl border border-red-200 bg-red-50 p-6 sm:p-7" role="alert">
          <h2 className="font-bar text-xl font-semibold text-red-950">We couldn&apos;t open your application</h2>
          <p className="mt-2 text-sm leading-relaxed text-red-900">{error}</p>
          <button type="button" onClick={() => window.location.reload()} className={`${CTA} mt-4`}>
            Try again
          </button>
        </section>
      ) : (
        <div className="max-w-3xl">
          <DoorSignInCard next={next} />
        </div>
      )}
    </div>
  )
}
