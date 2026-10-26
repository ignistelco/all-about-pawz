'use client'

import { useEffect, useState } from "react"
import { KeyRound, Save, Trash2 } from "lucide-react"

// Platform keys (social module) — the owner enters each platform's app
// credentials once; sellers then connect their own accounts. Secrets are
// write-only: the API never returns them, blank = keep existing.
type Field = { key: string; label: string; secret: boolean; set: boolean }
type Platform = { id: string; label: string; capability: string; configured: boolean; callbackUrl: string | null; fields: Field[] }

export default function SocialPlatformKeysPage() {
  const [platforms, setPlatforms] = useState<Platform[] | null>(null)
  const [values, setValues] = useState<Record<string, Record<string, string>>>({})
  const [notice, setNotice] = useState("")

  const load = () => fetch("/api/admin/social/platform-keys").then((r) => r.json()).then((j) => setPlatforms(j.platforms ?? [])).catch(() => setPlatforms([]))
  useEffect(() => { load() }, [])

  const save = async (p: Platform) => {
    const res = await fetch("/api/admin/social/platform-keys", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ platform: p.id, values: values[p.id] ?? {} }) })
    const j = await res.json().catch(() => ({}))
    setNotice(res.ok ? `${p.label}: saved${j.configured ? " — fully configured" : " — still missing fields"}` : `${p.label}: ${j.error ?? "save failed"}`)
    if (res.ok) { setValues((v) => ({ ...v, [p.id]: {} })); load() }
  }
  const clear = async (p: Platform) => {
    const res = await fetch("/api/admin/social/platform-keys", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ platform: p.id, clear: true }) })
    setNotice(res.ok ? `${p.label}: keys cleared` : `${p.label}: clear failed`)
    if (res.ok) load()
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <header>
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold"><KeyRound className="h-6 w-6" /> Social platform keys</h1>
        <p className="text-sm text-muted-foreground">App credentials for the social publishing module. Enter once; sellers connect their own accounts from their portal. Secrets are encrypted at rest and never shown again.</p>
      </header>
      {notice && <p className="rounded-lg border bg-card px-4 py-2 text-sm">{notice}</p>}
      {platforms === null ? <p className="text-sm text-muted-foreground">Loading…</p> : platforms.map((p) => (
        <section key={p.id} className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{p.label}</h2>
            <span className={p.configured ? "text-sm text-green-800" : "text-sm text-muted-foreground"}>{p.configured ? "Configured" : "Not configured"}</span>
          </div>
          {p.callbackUrl && <p className="text-xs text-muted-foreground">Redirect URI for the platform app: <code className="break-all">{p.callbackUrl}</code></p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {p.fields.map((f) => (
              <label key={f.key} className="space-y-1 text-sm">
                <span className="text-muted-foreground">{f.label}{f.set ? " (set — leave blank to keep)" : ""}</span>
                <input type={f.secret ? "password" : "text"} autoComplete="off" className="w-full rounded-lg border bg-background px-3 py-2"
                  value={values[p.id]?.[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [p.id]: { ...(v[p.id] ?? {}), [f.key]: e.target.value } }))} />
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <button onClick={() => save(p)} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"><Save className="h-4 w-4" /> Save</button>
            <button onClick={() => clear(p)} className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-sm"><Trash2 className="h-4 w-4" /> Clear</button>
          </div>
        </section>
      ))}
    </div>
  )
}
