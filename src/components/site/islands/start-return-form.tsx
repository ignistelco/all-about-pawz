"use client"

import { useState } from "react"

// Start a Return — the public two-step flow (Jaizon's template wired to
// /api/support/returns): step 1 verifies order number + email and loads
// the order's REAL items; step 2 collects item / reason / resolution and
// starts the return in erp_return_authorizations, returning the RMA.

type Item = { id: string; name: string; quantity: number; unit_price: string }

export function StartReturnForm() {
  const [orderId, setOrderId] = useState("")
  const [email, setEmail] = useState("")
  const [items, setItems] = useState<Item[] | null>(null)
  const [returnable, setReturnable] = useState(true)
  const [alreadyOpen, setAlreadyOpen] = useState(false)
  const [itemName, setItemName] = useState("")
  const [reason, setReason] = useState("")
  const [resolution, setResolution] = useState("")
  const [notes, setNotes] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ rmaNumber: string } | null>(null)

  const lookup = async () => {
    setError(null)
    setBusy(true)
    try {
      const res = await fetch("/api/support/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "lookup", orderId: orderId.trim(), email: email.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || "We couldn't find that order.")
      setItems(data.items as Item[])
      setReturnable(!!data.order?.returnable)
      setAlreadyOpen(!!data.alreadyOpen)
      if ((data.items as Item[]).length) setItemName((data.items as Item[])[0].name)
    } catch (e) {
      setError(e instanceof Error ? e.message : "We couldn't find that order.")
    } finally {
      setBusy(false)
    }
  }

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    setError(null)
    if (!items) {
      await lookup()
      return
    }
    setBusy(true)
    try {
      const res = await fetch("/api/support/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: orderId.trim(),
          email: email.trim(),
          itemName,
          reason,
          resolution,
          notes,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || "Could not start the return.")
      setDone({ rmaNumber: data.rmaNumber })
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the return.")
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="return-result show">
        <strong>Return started — {done.rmaNumber}</strong>
        <p>
          Your return is in our system as <strong>{done.rmaNumber}</strong>. Keep that number handy —
          our team will email your return instructions and next steps to {email}.
        </p>
      </div>
    )
  }

  return (
    <form id="returnForm" onSubmit={submit}>
      <div className="form-fields">
        <div className="field">
          <label htmlFor="r-order">Order number</label>
          <input
            id="r-order" required placeholder="From your confirmation email"
            value={orderId}
            onChange={(e) => { setOrderId(e.target.value); setItems(null) }}
          />
        </div>
        <div className="field">
          <label htmlFor="r-email">Email used for the order</label>
          <input
            id="r-email" type="email" required placeholder="you@example.com"
            value={email}
            onChange={(e) => { setEmail(e.target.value); setItems(null) }}
          />
        </div>
        {items === null ? (
          <div className="field full">
            <p style={{ margin: 0, fontSize: 13.5, color: "#687068" }}>
              Continue to find your order — then pick the item, the reason, and how you&apos;d like us to resolve it.
            </p>
          </div>
        ) : alreadyOpen ? (
          <div className="field full">
            <p style={{ margin: 0, fontSize: 13.5 }}>
              A return is already open for this order — our team is on it. If you need anything else,{" "}
              <a href="/open-a-ticket">open a ticket</a>.
            </p>
          </div>
        ) : !returnable ? (
          <div className="field full">
            <p style={{ margin: 0, fontSize: 13.5 }}>
              This order hasn&apos;t been delivered yet, so it isn&apos;t returnable yet. If something&apos;s
              wrong with it, <a href="/open-a-ticket">open a ticket</a> and we&apos;ll sort it out.
            </p>
          </div>
        ) : (
          <>
            <div className="field full">
              <label htmlFor="r-item">Item to return</label>
              <select id="r-item" required value={itemName} onChange={(e) => setItemName(e.target.value)}>
                {items.map((it) => (
                  <option key={it.id} value={it.name}>
                    {it.name} — ${Number(it.unit_price).toFixed(2)}{it.quantity > 1 ? ` × ${it.quantity}` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="r-reason">Reason for return</label>
              <select id="r-reason" required value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Select a reason</option>
                <option value="changed_mind">Changed my mind</option>
                <option value="damaged">Item arrived damaged</option>
                <option value="wrong_item">Wrong item received</option>
                <option value="doesnt_fit">Item doesn&apos;t fit</option>
                <option value="not_as_expected">Item wasn&apos;t as expected</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="r-resolution">Preferred resolution</label>
              <select id="r-resolution" required value={resolution} onChange={(e) => setResolution(e.target.value)}>
                <option value="">Select an option</option>
                <option value="refund">Refund to original payment</option>
                <option value="exchange">Exchange</option>
                <option value="store_credit">Store credit</option>
              </select>
            </div>
            <div className="field full">
              <label htmlFor="r-notes">Additional details</label>
              <textarea
                id="r-notes" placeholder="Optional notes about the item or return…"
                value={notes} onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </>
        )}
      </div>
      {error && (
        <p role="alert" style={{ color: "#b3261e", fontSize: 13.5, margin: "10px 0 0" }}>{error}</p>
      )}
      <button className="submit-btn" type="submit" disabled={busy || alreadyOpen || (items !== null && !returnable)}>
        {busy ? "Working…" : items === null ? "Find My Order" : "Continue Return"}
      </button>
    </form>
  )
}
