'use client'

import { useEffect, useState } from "react"
import { Activity } from "lucide-react"

// Social oversight — connections across sellers, recent publish attempts,
// and the queues that need a human: unknown outcomes (never auto-retried)
// and failed token refreshes.
type Data = { accounts: any[]; attempts: any[]; unknown: any[]; refreshFailed: any[]; deadOutbox: any[] }

export default function SocialOversightPage() {
  const [data, setData] = useState<Data | null>(null)
  useEffect(() => { fetch("/api/admin/social/overview").then((r) => r.json()).then(setData).catch(() => setData(null)) }, [])
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <header>
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold"><Activity className="h-6 w-6" /> Social oversight</h1>
        <p className="text-sm text-muted-foreground">Every seller&apos;s social connections and publishing health in one place.</p>
      </header>
      {!data ? <p className="text-sm text-muted-foreground">Loading…</p> : (
        <>
          <section className="space-y-2">
            <h2 className="font-semibold">Connections</h2>
            {data.accounts.length === 0 ? <p className="text-sm text-muted-foreground">No connected accounts yet.</p> : (
              <ul className="divide-y rounded-xl border bg-card">
                {data.accounts.map((a, i) => <li key={i} className="flex flex-wrap justify-between gap-2 px-4 py-2 text-sm"><span className="capitalize">{a.platform}</span><span>{a.seller_name ?? "—"}</span><span className="text-muted-foreground">{a.status} · {a.access_status} · {a.n} account{a.n === 1 ? "" : "s"}</span></li>)}
              </ul>)}
          </section>
          <section className="space-y-2">
            <h2 className="font-semibold">Needs attention — unknown outcomes</h2>
            <p className="text-xs text-muted-foreground">The platform may have received these posts. They are never retried automatically; the seller must check the platform and confirm before any retry.</p>
            {data.unknown.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : (
              <ul className="divide-y rounded-xl border bg-card">{data.unknown.map((t) => <li key={t.id} className="px-4 py-2 text-sm"><span className="capitalize">{t.platform}</span> — {t.seller_name ?? "—"} — “{(t.body ?? "").slice(0, 80)}”</li>)}</ul>)}
          </section>
          <section className="space-y-2">
            <h2 className="font-semibold">Needs attention — token refresh failed</h2>
            {data.refreshFailed.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : (
              <ul className="divide-y rounded-xl border bg-card">{data.refreshFailed.map((a) => <li key={a.id} className="px-4 py-2 text-sm"><span className="capitalize">{a.platform}</span> — {a.display_name ?? "—"} ({a.seller_name ?? "—"}): {a.last_refresh_error ?? "refresh failed"}</li>)}</ul>)}
          </section>
          <section className="space-y-2">
            <h2 className="font-semibold">Recent publish attempts</h2>
            {data.attempts.length === 0 ? <p className="text-sm text-muted-foreground">No attempts yet.</p> : (
              <ul className="divide-y rounded-xl border bg-card">{data.attempts.map((a) => <li key={a.id} className="flex flex-wrap justify-between gap-2 px-4 py-2 text-sm"><span className="capitalize">{a.platform}</span><span>{a.outcome}{a.error_message ? ` — ${a.error_message}` : ""}</span><span className="text-muted-foreground">{new Date(a.created_at).toLocaleString()}</span></li>)}</ul>)}
          </section>
          {data.deadOutbox.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-semibold">Dead-lettered events</h2>
              <ul className="divide-y rounded-xl border bg-card">{data.deadOutbox.map((e) => <li key={e.id} className="px-4 py-2 text-sm">{e.event_type} — {e.attempts} attempts — {e.created_at}</li>)}</ul>
            </section>)}
        </>
      )}
    </div>
  )
}
