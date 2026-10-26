'use client'

// §16.5 Data Processing — the seller's declaration of what personal data
// they process, plus signing the platform's published Data Processing
// Addendum when one exists. No addendum published → the honest state is
// shown and signing is not offered (the API also refuses with 409).

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { FileText, Upload } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, SellerLoadError, sellerPost, fmtDateTime } from "@/components/pawz/seller/SellerData"

type Declaration = { data_categories?: string[]; purposes?: string | null; subprocessors?: string | null; retention?: string | null } | null
type Acceptance = Record<string, unknown> & { id: string; version?: string | null; signer_name: string }
type Addendum = { id: string; title: string; version?: string | null } | null
const CATEGORIES = ["customer contact details", "order details", "pet information", "payment references"]

export default function DataProcessingPage() {
  const [declaration, setDeclaration] = useState<Declaration>(null)
  const [acceptances, setAcceptances] = useState<Acceptance[]>([])
  const [addendum, setAddendum] = useState<Addendum>(null)
  const [loaded, setLoaded] = useState(false)
  const [forbidden, setForbidden] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cats, setCats] = useState<string[]>([])
  const [purposes, setPurposes] = useState("")
  const [subprocessors, setSubprocessors] = useState("")
  const [retention, setRetention] = useState("")
  const [signer, setSigner] = useState("")
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/seller/integrations/data-processing", { cache: "no-store" })
      const d = await r.json().catch(() => ({}))
      if (r.status === 403) { setForbidden(d.error || "API access isn't available for your account type."); return }
      if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
      const decl = (d.declaration || null) as Declaration
      setDeclaration(decl); setAcceptances((d.acceptances || []) as Acceptance[]); setAddendum((d.publishedAddendum || null) as Addendum)
      setCats(decl?.data_categories || []); setPurposes(decl?.purposes || ""); setSubprocessors(decl?.subprocessors || ""); setRetention(decl?.retention || "")
      setLoaded(true)
    } catch (e) { setError(e instanceof Error ? e.message : "Failed to load data processing") }
  }, [])
  useEffect(() => { load() }, [load])

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setNotice(null)
    try { await sellerPost("/api/seller/integrations/data-processing", { action: "save_declaration", data_categories: cats, purposes, subprocessors, retention }); setNotice("Declaration saved."); await load() }
    catch (err) { setNotice(err instanceof Error ? err.message : "Failed to save declaration") } finally { setBusy(false) }
  }
  async function sign(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setNotice(null)
    try { await sellerPost("/api/seller/integrations/data-processing", { action: "sign", signer_name: signer.trim() }); setSigner(""); setNotice("Addendum signed — the acceptance is recorded below."); await load() }
    catch (err) { setNotice(err instanceof Error ? err.message : "Failed to sign") } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <SellerPageHeader title="Data processing" description="What personal data you process, and the platform data processing addendum." />
      {forbidden ? (
        <div className="space-y-4 rounded-xl border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold"><Upload className="h-4 w-4" /> Not part of your account type</h2>
          <p className="text-sm text-muted-foreground">{forbidden}</p>
          <Link href="/seller/catalog/imports" className="inline-flex text-sm font-medium text-primary hover:underline">Open Catalog → Imports</Link>
        </div>
      ) : error ? <SellerLoadError error={error} /> : !loaded ? <SellerLoading label="Loading your data processing…" /> : (
        <>
          <form onSubmit={save} className="space-y-3 rounded-xl border bg-card p-6">
            <h2 className="font-semibold">Your data processing declaration</h2>
            <fieldset className="text-sm"><legend className="mb-1">Data categories you process</legend>
              <div className="flex flex-wrap gap-3">{CATEGORIES.map((cat) => (
                <label key={cat} className="flex items-center gap-1.5"><input type="checkbox" checked={cats.includes(cat)} onChange={(e) => setCats(e.target.checked ? [...cats, cat] : cats.filter((x) => x !== cat))} />{cat}</label>
              ))}</div>
            </fieldset>
            <label className="block text-sm">Purposes<textarea value={purposes} onChange={(e) => setPurposes(e.target.value)} rows={2} className="mt-1 w-full rounded-lg border bg-background px-3 py-2" placeholder="Why you process this data (e.g. fulfilling orders, arranging delivery)" /></label>
            <label className="block text-sm">Sub-processors<textarea value={subprocessors} onChange={(e) => setSubprocessors(e.target.value)} rows={2} className="mt-1 w-full rounded-lg border bg-background px-3 py-2" placeholder="Services that process this data on your behalf, if any" /></label>
            <label className="block text-sm">Retention<input value={retention} onChange={(e) => setRetention(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2" placeholder="How long you keep it (e.g. order records for 6 years, then deleted)" /></label>
            <button disabled={busy} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">Save declaration</button>
            {declaration && <span className="ml-3 text-sm text-muted-foreground">Declaration on file.</span>}
            {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
          </form>
          <div className="space-y-3 rounded-xl border bg-card p-6">
            <h2 className="flex items-center gap-2 font-semibold"><FileText className="h-4 w-4" /> Data processing addendum</h2>
            {addendum ? (
              <>
                <p className="text-sm text-muted-foreground">Published addendum: <span className="text-foreground">{addendum.title}</span>{addendum.version ? ` · version ${addendum.version}` : ""}</p>
                <form onSubmit={sign} className="flex flex-wrap items-end gap-3">
                  <label className="text-sm">Signer name<input required value={signer} onChange={(e) => setSigner(e.target.value)} className="mt-1 block rounded-lg border bg-background px-3 py-2" placeholder="Full name signing for your business" /></label>
                  <button disabled={busy} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">Sign addendum</button>
                </form>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No addendum published yet — your declaration is on file, and signing will open here when the platform publishes the data processing addendum.</p>
            )}
            {acceptances.length > 0 && (
              <div className="divide-y border-t pt-2">
                {acceptances.map((a) => (
                  <p key={a.id} className="py-2 text-sm">Signed by {a.signer_name}{a.version ? ` · version ${a.version}` : ""} · {fmtDateTime(a.signed_at)}</p>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
