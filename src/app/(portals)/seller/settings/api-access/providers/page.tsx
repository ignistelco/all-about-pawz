'use client'

// §16.3 Solution Providers — connect external shipping / accounting /
// ERP / marketing providers to this seller account. Connections are the
// seller's own rows (GET/POST/DELETE /api/seller/integrations/providers);
// disconnect keeps the record as an audit trail.

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Plug, Upload } from "lucide-react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, SellerLoadError, sellerPost, sellerSend, fmtDateTime } from "@/components/pawz/seller/SellerData"

type Provider = Record<string, unknown> & { id: string; provider_name: string; provider_type: string; account_ref?: string | null; status: string }
const TYPES = ["shipping", "accounting", "erp", "marketing", "other"] as const

export default function ProvidersPage() {
  const [providers, setProviders] = useState<Provider[] | null>(null)
  const [forbidden, setForbidden] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [type, setType] = useState<string>("shipping")
  const [accountRef, setAccountRef] = useState("")
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/seller/integrations/providers", { cache: "no-store" })
      const d = await r.json().catch(() => ({}))
      if (r.status === 403) { setForbidden(d.error || "API access isn't available for your account type."); return }
      if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
      setProviders((d.providers || []) as Provider[])
    } catch (e) { setError(e instanceof Error ? e.message : "Failed to load providers") }
  }, [])
  useEffect(() => { load() }, [load])

  async function connect(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setNotice(null)
    try {
      await sellerPost("/api/seller/integrations/providers", { provider_name: name.trim(), provider_type: type, account_ref: accountRef.trim() || undefined })
      setName(""); setAccountRef(""); setNotice("Provider connected."); await load()
    } catch (err) { setNotice(err instanceof Error ? err.message : "Failed to connect provider") } finally { setBusy(false) }
  }
  async function disconnect(id: string) {
    setBusy(true); setNotice(null)
    try { await sellerSend("DELETE", "/api/seller/integrations/providers", { id }); setNotice("Provider disconnected. The connection record is kept for your history."); await load() }
    catch (err) { setNotice(err instanceof Error ? err.message : "Failed to disconnect") } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <SellerPageHeader title="Solution providers" description="External services connected to your seller account." />
      {forbidden ? (
        <div className="space-y-4 rounded-xl border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold"><Upload className="h-4 w-4" /> Not part of your account type</h2>
          <p className="text-sm text-muted-foreground">{forbidden}</p>
          <Link href="/seller/catalog/imports" className="inline-flex text-sm font-medium text-primary hover:underline">Open Catalog → Imports</Link>
        </div>
      ) : error ? <SellerLoadError error={error} /> : !providers ? <SellerLoading label="Loading your providers…" /> : (
        <>
          <form onSubmit={connect} className="space-y-3 rounded-xl border bg-card p-6">
            <h2 className="font-semibold">Connect a provider</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-sm">Provider name<input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2" placeholder="e.g. Shipping service" /></label>
              <label className="text-sm">Type<select value={type} onChange={(e) => setType(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2">{TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
              <label className="text-sm">Account reference<input value={accountRef} onChange={(e) => setAccountRef(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2" placeholder="Your account ID with them" /></label>
            </div>
            <button disabled={busy} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">Connect</button>
            {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
          </form>
          {providers.length === 0 ? (
            <SellerEmptyState icon={Plug} title="No providers connected" description="Connect a shipping, accounting, ERP, or marketing provider above and it will appear here." />
          ) : (
            <div className="divide-y rounded-xl border bg-card">
              {providers.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <p className="font-medium">{p.provider_name} <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-xs">{p.provider_type}</span> <span className={`ml-1 rounded px-1.5 py-0.5 text-xs ${p.status === "connected" ? "bg-green-100 text-green-800" : "bg-muted text-muted-foreground"}`}>{p.status}</span></p>
                    <p className="text-sm text-muted-foreground">{p.account_ref ? `Account: ${p.account_ref} · ` : ""}Connected {fmtDateTime(p.created_at)}</p>
                  </div>
                  {p.status === "connected" && <button disabled={busy} onClick={() => disconnect(p.id)} className="rounded-lg border px-3 py-1.5 text-sm disabled:opacity-50">Disconnect</button>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
