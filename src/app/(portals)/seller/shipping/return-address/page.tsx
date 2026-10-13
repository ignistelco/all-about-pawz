'use client'

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

type ReturnAddress = { name: string; street: string; city: string; state: string; zip: string; phone: string }
const EMPTY: ReturnAddress = { name: "", street: "", city: "", state: "", zip: "", phone: "" }

// Your label return address. Labels bought for YOUR orders print YOUR
// address as the sender — never the marketplace's. Stored per seller in
// ship_from_addresses via /api/seller/shipping/return-address.
export default function ReturnAddressPage() {
  const [addr, setAddr] = useState<ReturnAddress>(EMPTY)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState("")
  const [error, setError] = useState("")

  useEffect(() => {
    fetch("/api/seller/shipping/return-address", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (j?.error) throw new Error(j.error)
        if (j?.address) {
          setAddr({
            name: j.address.name || "", street: j.address.street || "", city: j.address.city || "",
            state: j.address.state || "", zip: j.address.zip || "", phone: j.address.phone || "",
          })
        }
      })
      .catch((e) => setError(e.message || "Couldn't load your return address."))
      .finally(() => setLoading(false))
  }, [])

  const save = async () => {
    setSaving(true); setMsg(""); setError("")
    try {
      const res = await fetch("/api/seller/shipping/return-address", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(addr),
      })
      const j = await res.json()
      if (j?.error) throw new Error(j.error)
      setMsg("Return address saved.")
    } catch (e: any) {
      setError(e?.message || "Save failed.")
    }
    setSaving(false)
  }

  const field = (k: keyof ReturnAddress, label: string, placeholder?: string) => (
    <div className="space-y-2">
      <Label htmlFor={`ra-${k}`}>{label}</Label>
      <Input
        id={`ra-${k}`}
        value={addr[k]}
        onChange={(e) => setAddr((a) => ({ ...a, [k]: e.target.value }))}
        placeholder={placeholder}
        autoComplete="off"
      />
    </div>
  )

  return (
    <div>
      <SellerPageHeader
        title="Label return address"
        description="Printed as the sender on shipping labels for your orders. This is your address — the marketplace never substitutes its own."
      />
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="max-w-xl rounded-xl border bg-card p-5">
          {error && <p className="mb-4 text-sm text-destructive">{error}</p>}
          {msg && <p className="mb-4 rounded bg-muted p-2 text-sm">{msg}</p>}
          {!addr.zip && (
            <p className="mb-4 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
              No ZIP saved yet — labels for your orders can't be bought until a complete
              address with a ZIP is saved here.
            </p>
          )}
          <div className="space-y-4">
            {field("name", "Name / business", "Your business name")}
            {field("street", "Street", "Street address")}
            <div className="grid grid-cols-2 gap-4">
              {field("city", "City")}
              {field("state", "State", "TN")}
              {field("zip", "ZIP", "Required for labels")}
              {field("phone", "Phone")}
            </div>
            <button
              onClick={save} disabled={saving}
              className="rounded-md bg-primary px-6 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save return address"}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
