"use client"

// Contact — the seller's contact details of record. The account email
// is the identity the platform writes to (it is also the sign-in), so
// it renders read-only from the sellers row; the phone number is
// editable through PATCH /api/seller/account.

import { useEffect, useState } from "react"
import { CheckCircle2, Info } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError } from "@/components/pawz/seller/SellerData"

export default function ContactPage() {
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch("/api/seller/account", { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error(`Contact details failed to load (${r.status})`)
        return r.json()
      })
      .then((d) => {
        if (cancelled || !d?.seller) return
        setEmail(d.seller.email ?? "")
        setPhone(d.seller.phone ?? "")
      })
      .catch(() => {
        // A failed read must never look like an empty record: the form
        // is replaced by an error state below. (Census fix, 2026-10-23.)
        if (!cancelled) setLoadFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Save failed")
      setNotice({ kind: "ok", text: "Contact details saved to your seller record." })
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Save failed" })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <SellerPageHeader
        title="Contact"
        description="Primary contact details for your seller account."
      />
      {notice && (
        <div
          className={`mb-4 flex items-start gap-2 rounded-md border p-3 text-sm ${
            notice.kind === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
          }`}
        >
          {notice.kind === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}
      {loadFailed ? (
        <SellerLoadError message="Your saved contact details couldn't be loaded, so the form is hidden rather than risk overwriting them. Reload the page to try again." />
      ) : (
      <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border bg-card p-6">
        <div>
          <label htmlFor="contact-email" className="mb-1 block text-sm font-medium">
            Account email
          </label>
          <input
            id="contact-email"
            value={email}
            readOnly
            className="w-full rounded-md border bg-muted/50 px-3 py-2 text-sm text-muted-foreground outline-none"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            This is your sign-in and the address platform notifications are sent to. To change it,
            contact Seller Support — it is re-verified before it changes.
          </p>
        </div>
        <div>
          <label htmlFor="contact-phone" className="mb-1 block text-sm font-medium">
            Phone
          </label>
          <input
            id="contact-phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="(555) 555-5555"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save contact"}
          </button>
        </div>
      </form>
      )}
    </div>
  )
}
