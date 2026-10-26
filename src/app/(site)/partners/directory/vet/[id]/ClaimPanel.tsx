"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"

// The claim-your-profile panel on a referral listing. A claim binds
// the listing to the signed-in person's veterinarian application
// (POST /api/directory/claim) and continues into that application;
// the listing stamps claimed when the application completes.
export default function ClaimPanel({
  referralId,
  practiceName,
  claimed,
  signedIn,
}: {
  referralId: string
  practiceName: string
  claimed: boolean
  signedIn: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  if (claimed || done) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        This listing has been claimed — {practiceName} manages its own
        presence on All About Pawz.
      </div>
    )
  }

  if (!signedIn) {
    return (
      <div className="rounded-xl border px-4 py-4">
        <p className="font-semibold">Is this your practice?</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Claim this listing to manage how {practiceName} appears, join
          the referral network, and offer virtual care where your state
          allows it. It starts with the same account you use everywhere
          on All About Pawz — sign in, then come back to this page and
          finish the claim.
        </p>
        <Link
          href="/onboarding"
          className="mt-3 inline-block rounded-md border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-4 py-2 text-sm font-semibold"
        >
          Sign in to claim this listing
        </Link>
      </div>
    )
  }

  async function claim() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch("/api/directory/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ referralId }),
      })
      const data = await res.json().catch(() => null)
      if (res.status === 409) {
        setDone(true)
        return
      }
      if (!res.ok || !data?.next) {
        setError(data?.error || "We couldn't start the claim just now. Please try again.")
        return
      }
      router.push(data.next)
    } catch {
      setError("We couldn't start the claim just now. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-xl border px-4 py-4">
      <p className="font-semibold">Is this your practice?</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Claim this listing to manage how {practiceName} appears, join
        the referral network, and offer virtual care where your state
        allows it. Claiming starts your veterinarian application with
        this listing attached — the listing is marked claimed when your
        application completes.
      </p>
      <button
        onClick={claim}
        disabled={busy}
        className="mt-3 rounded-md border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-4 py-2 text-sm font-semibold disabled:opacity-60"
      >
        {busy ? "Starting your claim…" : "Claim this listing"}
      </button>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  )
}
