'use client'

// Email templates (§10.1, quick action J.2) — the seller's own
// templates in seller_email_templates via
// /api/seller/messages/templates. Create, edit, activate/deactivate,
// and delete your own; platform-provided templates (seller_id NULL)
// are listed read-only. A template's body is what the Inbox template
// picker drops into a buyer reply, so what is saved here is exactly
// what gets sent from the inbox.

import { useState } from "react"
import { MailPlus, Pencil, Trash2 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, field, fmtDate, sellerPost, sellerSend, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type Template = Record<string, unknown> & { id: string; seller_id: string | null }
type TemplatesData = { templates: Template[] }

const inputCls = "w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"

export default function EmailTemplatesPage() {
  const { data, loading, error, reload } = useSellerApi<TemplatesData>("/api/seller/messages/templates")
  const [name, setName] = useState("")
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const resetForm = () => { setName(""); setSubject(""); setBody(""); setEditingId(null) }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setNotice(null)
    try {
      if (editingId) {
        await sellerSend("PATCH", "/api/seller/messages/templates", { id: editingId, name: name.trim(), subject: subject.trim(), body: body.trim() })
        setNotice("Template updated.")
      } else {
        await sellerPost("/api/seller/messages/templates", { name: name.trim(), subject: subject.trim(), body: body.trim() })
        setNotice("Template created. It is now available in the Inbox template picker.")
      }
      resetForm()
      reload()
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to save template")
    } finally {
      setBusy(false)
    }
  }

  async function act(t: Template, action: "toggle" | "delete") {
    setBusy(true)
    setNotice(null)
    try {
      if (action === "delete") {
        await sellerSend("DELETE", "/api/seller/messages/templates", { id: t.id })
        setNotice("Template deleted.")
        if (editingId === t.id) resetForm()
      } else {
        await sellerSend("PATCH", "/api/seller/messages/templates", { id: t.id, is_active: t.is_active !== true })
      }
      reload()
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Action failed")
    } finally {
      setBusy(false)
    }
  }

  const startEdit = (t: Template) => {
    setEditingId(t.id)
    setName(field(t, "name"))
    setSubject(field(t, "subject"))
    setBody(field(t, "body"))
    setNotice(null)
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Email templates"
        description="Reusable messages for buyer conversations. Save a template here, then pick it in the Inbox to fill a reply."
      />
      {notice && <p className="rounded-lg bg-muted px-3 py-2 text-sm">{notice}</p>}

      <form onSubmit={save} className="space-y-3 rounded-xl border bg-card p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <MailPlus className="h-4 w-4" /> {editingId ? "Edit template" : "Create email template"}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Template name
            <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Shipping delay update" />
          </label>
          <label className="text-sm font-medium">
            Subject <span className="font-normal text-muted-foreground">(optional)</span>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls} placeholder="e.g. An update on your order" />
          </label>
        </div>
        <label className="block text-sm font-medium">
          Message body
          <textarea required value={body} onChange={(e) => setBody(e.target.value)} rows={6} className={inputCls} placeholder="Write the message buyers will receive…" />
        </label>
        <div className="flex gap-2">
          <button type="submit" disabled={busy || !name.trim() || !body.trim()} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
            {busy ? "Saving…" : editingId ? "Save changes" : "Create template"}
          </button>
          {editingId && (
            <button type="button" onClick={resetForm} className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted">Cancel edit</button>
          )}
        </div>
      </form>

      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.templates.length === 0 ? (
        <SellerEmptyState
          icon={MailPlus}
          title="No templates yet"
          description="Create your first template above — order updates, care instructions, thank-you notes — and reuse it from the Inbox instead of retyping it."
        />
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {data.templates.map((t) => {
            const own = t.seller_id !== null
            return (
              <div key={t.id} className="space-y-1 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{field(t, "name")}</p>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-xs">{own ? "Yours" : "Platform"}</span>
                  <span className={`rounded px-1.5 py-0.5 text-xs ${t.is_active === true ? "bg-green-100 text-green-800" : "bg-muted text-muted-foreground"}`}>
                    {t.is_active === true ? "Active" : "Inactive"}
                  </span>
                  <span className="ml-auto text-xs text-muted-foreground">{fmtDate(t.updated_at)}</span>
                </div>
                {field(t, "subject") && <p className="text-sm">Subject: {field(t, "subject")}</p>}
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">{field(t, "body")}</p>
                {own && (
                  <div className="flex gap-2 pt-1">
                    <button type="button" disabled={busy} onClick={() => startEdit(t)} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50">
                      <Pencil className="h-3 w-3" /> Edit
                    </button>
                    <button type="button" disabled={busy} onClick={() => act(t, "toggle")} className="rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50">
                      {t.is_active === true ? "Deactivate" : "Activate"}
                    </button>
                    <button type="button" disabled={busy} onClick={() => act(t, "delete")} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium text-destructive hover:bg-muted disabled:opacity-50">
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
