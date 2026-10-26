"use client"

import { useEffect, useState } from "react"

export function ShippingClubJoin({ monthly, annual }: { monthly: string; annual: string }) {
  const [member, setMember] = useState<boolean | null>(null)
  const [busy, setBusy] = useState<"monthly" | "annual" | null>(null)
  const [err, setErr] = useState("")

  useEffect(() => {
    fetch("/api/shipping-club/status").then((r) => r.json()).then((j) => setMember(Boolean(j.member))).catch(() => setMember(false))
  }, [])

  async function join(interval: "monthly" | "annual") {
    setBusy(interval)
    setErr("")
    try {
      const r = await fetch("/api/shipping-club/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ interval }) })
      const j = await r.json()
      if (r.status === 401) { window.location.href = "/access-customer?next=/free-shipping"; return }
      if (!r.ok || !j.url) throw new Error(j.error || "Couldn't start checkout.")
      window.location.href = j.url
    } catch (e: any) {
      setErr(e.message || "Something went wrong.")
      setBusy(null)
    }
  }

  if (member) {
    return <p className="mt-8 border border-ink/15 bg-orange-50 px-5 py-4 text-sm font-semibold text-ink">You&apos;re a member — shipping is credited back on every shop order.</p>
  }
  const btn = "border border-border px-6 py-3.5 text-[12px] font-bold uppercase tracking-[0.12em] disabled:opacity-50"
  return (
    <div className="mt-8">
      <div className="flex flex-wrap gap-3">
        <button disabled={busy !== null} onClick={() => join("monthly")} className={`${btn} bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5`}>
          {busy === "monthly" ? "One moment…" : `Join monthly — ${monthly}`}
        </button>
        <button disabled={busy !== null} onClick={() => join("annual")} className={`${btn} bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5`}>
          {busy === "annual" ? "One moment…" : `Join yearly — ${annual}`}
        </button>
      </div>
      {err && <p className="mt-3 text-sm text-red-700">{err}</p>}
    </div>
  )
}
