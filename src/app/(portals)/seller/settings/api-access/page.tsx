'use client'

// Settings — API access (§16.1; seller-type entitlement:
// manufacturer_brand and supplier accounts; the route enforces it —
// this page renders what the route answers). Entitled accounts manage
// their own keys here: generate (the secret is shown ONCE), rotate
// (new key issued, old key revoked), and revoke — backed by
// /api/seller/api-access over public.api_keys.

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { KeyRound, Upload } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading } from "@/components/pawz/seller/SellerData"

type ApiKey = {
  id: string
  name: string
  label?: string | null
  prefix?: string | null
  last_four?: string | null
  scopes?: string[]
  revoked: boolean
  last_used?: string | null
  created_at: string
}

type ApiAccessData = {
  allowed: boolean
  sellerType: string
  provisioning?: string
  keys?: ApiKey[]
  error?: string
}

const TYPE_LABELS: Record<string, string> = {
  manufacturer_brand: "Manufacturer brand",
  supplier: "Supplier",
  reseller: "Reseller",
  drop_shipper: "Drop shipper",
}

type IntegrationSummary = { providers: number | null; webhooks: number | null; dpa: string | null }

export default function ApiAccessPage() {
  const [data, setData] = useState<ApiAccessData | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [summary, setSummary] = useState<IntegrationSummary>({ providers: null, webhooks: null, dpa: null })
  const [newSecret, setNewSecret] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await fetch("/api/seller/api-access", { cache: "no-store" })
    const d = (await r.json().catch(() => ({}))) as ApiAccessData
    setData(d)
  }, [])

  async function generateKey() {
    setBusy(true)
    setActionError(null)
    try {
      const r = await fetch("/api/seller/api-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Couldn't generate a key")
      setNewSecret(d.rawSecret as string)
      await load()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Couldn't generate a key")
    } finally {
      setBusy(false)
    }
  }

  async function revokeKey(id: string) {
    setBusy(true)
    setActionError(null)
    try {
      const r = await fetch("/api/seller/api-access", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Couldn't revoke the key")
      await load()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Couldn't revoke the key")
    } finally {
      setBusy(false)
    }
  }

  async function rotateKey(key: ApiKey) {
    setBusy(true)
    setActionError(null)
    try {
      const r = await fetch("/api/seller/api-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: key.label || key.name }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Couldn't rotate the key")
      setNewSecret(d.rawSecret as string)
      await revokeKey(key.id)
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Couldn't rotate the key")
    } finally {
      setBusy(false)
    }
  }

  // §16.1 summary: real integration state from the §16 GET routes.
  // A route that is not available yet (e.g. its migration is unapplied)
  // leaves its count null and renders as "not available yet" — never 0.
  useEffect(() => {
    if (!data?.allowed) return
    let cancelled = false
    const get = (p: string) => fetch(p, { cache: "no-store" }).then(async (r) => (r.ok ? r.json().catch(() => ({})) : null)).catch(() => null)
    Promise.all([
      get("/api/seller/integrations/providers"),
      get("/api/seller/integrations/webhooks"),
      get("/api/seller/integrations/data-processing"),
    ]).then(([p, w, d]) => {
      if (cancelled) return
      setSummary({
        providers: Array.isArray(p?.providers) ? p.providers.filter((x: { status?: string }) => x.status === "connected").length : null,
        webhooks: Array.isArray(w?.webhooks) ? w.webhooks.length : null,
        dpa: d ? (Array.isArray(d.acceptances) && d.acceptances.length > 0 ? "Signed" : d.publishedAddendum ? "Addendum published — not signed yet" : d.declaration ? "Declaration on file — no addendum published yet" : "No declaration yet") : null,
      })
    })
    return () => { cancelled = true }
  }, [data])

  useEffect(() => {
    let cancelled = false
    load()
      .catch((e) => {
        if (!cancelled) setFailed(e instanceof Error ? e.message : "Failed to load API access")
      })
    return () => {
      cancelled = true
    }
  }, [load])

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <SellerPageHeader
        title="API access"
        description="Programmatic access to your catalog and orders."
      />
      {!data && !failed ? (
        <SellerLoading label="Loading your API access…" />
      ) : failed ? (
        <p className="text-sm text-destructive">Couldn't load API access: {failed}</p>
      ) : data && !data.allowed ? (
        <div className="space-y-4 rounded-xl border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <Upload className="h-4 w-4" /> Not part of your account type
          </h2>
          <p className="text-sm text-muted-foreground">
            {data.error ||
              "API access isn't available for your account type."}
          </p>
          <p className="text-sm text-muted-foreground">
            Your account type ({TYPE_LABELS[data.sellerType] || data.sellerType || "—"})
            manages its catalog with CSV upload instead — bring your products in under
            Catalog → Imports, and matched products attach to the canonical catalog
            automatically.
          </p>
          <Link
            href="/seller/catalog/imports"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Open Catalog → Imports
          </Link>
        </div>
      ) : data ? (
        <div className="space-y-4 rounded-xl border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <KeyRound className="h-4 w-4" /> API access is included with your account
          </h2>
          <div className="grid gap-3 rounded-lg bg-muted/50 p-4 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Account type</span>
              <span>{TYPE_LABELS[data.sellerType] || data.sellerType}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Active API keys</span>
              <span>{(data.keys ?? []).filter((k) => !k.revoked).length}</span>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Your account type integrates through the API — manufacturer brand and
            supplier accounts only. Generate a key for your integration; the secret
            is shown once, when it is created. Rotate replaces a key (new secret,
            old key revoked); revoke disables a key immediately.
          </p>
          {newSecret && (
            <div className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-4">
              <p className="text-sm font-semibold">Your new API key — copy it now</p>
              <code className="block break-all rounded bg-background px-3 py-2 text-xs">{newSecret}</code>
              <p className="text-xs text-muted-foreground">
                This secret is shown only once and is never stored in readable form.
                If you lose it, rotate the key to issue a new one.
              </p>
              <button
                type="button"
                className="text-sm font-medium text-primary hover:underline"
                onClick={() => void navigator.clipboard?.writeText(newSecret)}
              >
                Copy key
              </button>
            </div>
          )}
          {actionError && <p className="text-sm text-destructive">{actionError}</p>}
          <div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void generateKey()}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" /> Generate API key
            </button>
          </div>
          {(data.keys ?? []).length > 0 && (
            <ul className="divide-y rounded-lg border">
              {(data.keys ?? []).map((k) => (
                <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div>
                    <p className="font-medium">{k.label || k.name}</p>
                    <p className="text-xs text-muted-foreground">
                      sk_live_{k.prefix ?? "…"}…{k.last_four ?? "…"} · created{" "}
                      {new Date(k.created_at).toLocaleDateString()}
                      {k.last_used
                        ? ` · last used ${new Date(k.last_used).toLocaleDateString()}`
                        : " · never used"}
                      {k.revoked ? " · revoked" : ""}
                    </p>
                  </div>
                  {!k.revoked && (
                    <div className="flex gap-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void rotateKey(k)}
                        className="font-medium text-primary hover:underline disabled:opacity-50"
                      >
                        Rotate
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void revokeKey(k.id)}
                        className="font-medium text-destructive hover:underline disabled:opacity-50"
                      >
                        Revoke
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      {data?.allowed && (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-xl border bg-card p-6 text-sm sm:grid-cols-3">
            <div><p className="text-muted-foreground">Providers connected</p><p className="mt-1 text-base font-semibold">{summary.providers === null ? "Not available yet" : summary.providers}</p></div>
            <div><p className="text-muted-foreground">Webhooks</p><p className="mt-1 text-base font-semibold">{summary.webhooks === null ? "Not available yet" : summary.webhooks}</p></div>
            <div><p className="text-muted-foreground">Data processing</p><p className="mt-1 text-base font-semibold">{summary.dpa === null ? "Not available yet" : summary.dpa}</p></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { href: "/seller/settings/api-access/methods", title: "Integration methods", desc: "API, CSV import, and webhooks — how each works for your account." },
              { href: "/seller/settings/api-access/providers", title: "Solution providers", desc: "Connect shipping, accounting, ERP, and marketing providers." },
              { href: "/seller/settings/api-access/webhooks", title: "Webhooks", desc: "Endpoints, signing secrets, test deliveries, and delivery history." },
              { href: "/seller/settings/api-access/data-processing", title: "Data processing", desc: "Your declaration and the data processing addendum." },
            ].map((c) => (
              <Link key={c.href} href={c.href} className="rounded-xl border bg-card p-5 hover:border-primary/50">
                <p className="font-semibold">{c.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{c.desc}</p>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
