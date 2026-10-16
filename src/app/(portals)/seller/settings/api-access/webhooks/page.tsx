'use client'

// §16.4 Webhooks — create endpoints subscribed to platform events, see
// your signing secret, toggle/delete, send a REAL signed test delivery
// and read the recorded outcome (never a claimed one).

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Webhook, Upload } from "lucide-react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, SellerLoadError, sellerPost, sellerSend, fmtDateTime } from "@/components/pawz/seller/SellerData"

type Hook = Record<string, unknown> & { id: string; url: string; events: string[]; secret: string; active: boolean }
type Delivery = Record<string, unknown> & { id: string; webhook_id: string; event_type: string; status: string; response_status?: number | null; error?: string | null }

export default function WebhooksPage() {
  const [hooks, setHooks] = useState<Hook[] | null>(null)
  const [deliveries, setDeliveries] = useState<Delivery[]>([])
  const [eventList, setEventList] = useState<string[]>([])
  const [forbidden, setForbidden] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState("")
  const [chosen, setChosen] = useState<string[]>(["order.created"])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/seller/integrations/webhooks", { cache: "no-store" })
      const d = await r.json().catch(() => ({}))
      if (r.status === 403) { setForbidden(d.error || "API access isn't available for your account type."); return }
      if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
      setHooks((d.webhooks || []) as Hook[]); setDeliveries((d.deliveries || []) as Delivery[]); setEventList((d.events || []) as string[])
    } catch (e) { setError(e instanceof Error ? e.message : "Failed to load webhooks") }
  }, [])
  useEffect(() => { load() }, [load])

  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setNotice(null)
    try { await sellerPost("/api/seller/integrations/webhooks", { url: url.trim(), events: chosen }); setUrl(""); setNotice("Webhook created. Keep its secret safe — use it to verify the x-aap-signature header."); await load() }
    catch (err) { setNotice(err instanceof Error ? err.message : "Failed to create webhook") } finally { setBusy(false) }
  }
  async function toggle(h: Hook) {
    setBusy(true); try { await sellerSend("PATCH", "/api/seller/integrations/webhooks", { id: h.id, active: !h.active }); await load() } catch (err) { setNotice(err instanceof Error ? err.message : "Failed to update") } finally { setBusy(false) }
  }
  async function remove(id: string) {
    setBusy(true); try { await sellerSend("DELETE", "/api/seller/integrations/webhooks", { id }); setNotice("Webhook deleted (its delivery history goes with it)."); await load() } catch (err) { setNotice(err instanceof Error ? err.message : "Failed to delete") } finally { setBusy(false) }
  }
  async function test(id: string) {
    setBusy(true); setNotice("Sending a signed test event…")
    try {
      const d = await sellerPost("/api/seller/integrations/webhooks/test", { id }) as { ok?: boolean; delivery?: Delivery }
      setNotice(d.ok ? `Test delivered (HTTP ${d.delivery?.response_status ?? "2xx"}).` : `Test failed: ${d.delivery?.error || "the endpoint did not accept it"} — recorded below.`)
      await load()
    } catch (err) { setNotice(err instanceof Error ? err.message : "Test failed") } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <SellerPageHeader title="Webhooks" description="Get signed event notifications at your own endpoint." />
      {forbidden ? (
        <div className="space-y-4 rounded-xl border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold"><Upload className="h-4 w-4" /> Not part of your account type</h2>
          <p className="text-sm text-muted-foreground">{forbidden}</p>
          <Link href="/seller/catalog/imports" className="inline-flex text-sm font-medium text-primary hover:underline">Open Catalog → Imports</Link>
        </div>
      ) : error ? <SellerLoadError error={error} /> : !hooks ? <SellerLoading label="Loading your webhooks…" /> : (
        <>
          <form onSubmit={create} className="space-y-3 rounded-xl border bg-card p-6">
            <h2 className="font-semibold">Add a webhook</h2>
            <label className="block text-sm">Endpoint URL (https)<input required value={url} onChange={(e) => setUrl(e.target.value)} className="mt-1 w-full rounded-md border bg-background px-3 py-2" placeholder="https://example.com/webhooks" /></label>
            <fieldset className="text-sm"><legend className="mb-1">Events</legend>
              <div className="flex flex-wrap gap-3">{eventList.map((ev) => (
                <label key={ev} className="flex items-center gap-1.5"><input type="checkbox" checked={chosen.includes(ev)} onChange={(e) => setChosen(e.target.checked ? [...chosen, ev] : chosen.filter((x) => x !== ev))} />{ev}</label>
              ))}</div>
            </fieldset>
            <button disabled={busy || chosen.length === 0} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">Create webhook</button>
            {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
          </form>
          {hooks.length === 0 ? (
            <SellerEmptyState icon={Webhook} title="No webhooks yet" description="Add an endpoint above to receive signed order, return, payout, and listing events." />
          ) : (
            <div className="divide-y rounded-xl border bg-card">
              {hooks.map((h) => (
                <div key={h.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium break-all">{h.url} <span className={`ml-1 rounded px-1.5 py-0.5 text-xs ${h.active ? "bg-green-100 text-green-800" : "bg-muted text-muted-foreground"}`}>{h.active ? "active" : "paused"}</span></p>
                    <div className="flex gap-2">
                      <button disabled={busy} onClick={() => test(h.id)} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">Send test</button>
                      <button disabled={busy} onClick={() => toggle(h)} className="rounded-md border px-3 py-1.5 text-sm disabled:opacity-50">{h.active ? "Pause" : "Resume"}</button>
                      <button disabled={busy} onClick={() => remove(h.id)} className="rounded-md border px-3 py-1.5 text-sm text-destructive disabled:opacity-50">Delete</button>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground">Events: {(h.events || []).join(", ") || "—"}</p>
                  <p className="text-sm text-muted-foreground">Signing secret: <code className="break-all rounded bg-muted px-1.5 py-0.5 text-xs">{h.secret}</code> — verify deliveries with HMAC-SHA256 over the raw body, sent as <code>x-aap-signature: sha256=…</code>.</p>
                </div>
              ))}
            </div>
          )}
          <div className="rounded-xl border bg-card p-6">
            <h2 className="mb-3 font-semibold">Recent deliveries</h2>
            {deliveries.length === 0 ? <p className="text-sm text-muted-foreground">No deliveries recorded yet. Send a test above and its real outcome will appear here.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3">When</th><th className="py-1 pr-3">Event</th><th className="py-1 pr-3">Status</th><th className="py-1 pr-3">HTTP</th><th className="py-1">Detail</th></tr></thead>
              <tbody>{deliveries.map((d) => (<tr key={d.id} className="border-t"><td className="py-1.5 pr-3 whitespace-nowrap">{fmtDateTime(d.created_at)}</td><td className="py-1.5 pr-3">{d.event_type}</td><td className="py-1.5 pr-3">{d.status}</td><td className="py-1.5 pr-3">{d.response_status ?? "—"}</td><td className="py-1.5">{d.error || "—"}</td></tr>))}</tbody></table></div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
