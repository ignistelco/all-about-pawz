"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { MapPin, Truck } from "lucide-react"
// The saved zip lives in ONE module (lib/shop/saved-zip): this strip,
// the PDP delivery box, and checkout's prefill all read/write the same
// store, and writes broadcast a change event. (Previously each component
// kept a private copy of the helpers and read once on mount — a zip set
// in the PDP box never reached this already-mounted strip, which kept
// showing the IP-detected zip.)
import { readSavedZip, saveSavedZip, onSavedZipChange } from "@/lib/shop/saved-zip"

/** Shop-wide strip: delivery zip on the left (persisted, shared with the PDP estimate), member links on the right. */
export function ShopUtilityStrip() {
  const [zip, setZip] = useState("")
  const [place, setPlace] = useState("")
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [err, setErr] = useState("")

  // A manual pin set ANYWHERE (the PDP delivery box, another tab, this
  // strip on a previous page) is adopted the moment it lands — the strip
  // re-reads on the saved-zip change event and on every navigation,
  // instead of only once on mount.
  const pathname = usePathname()
  useEffect(() => {
    const s = readSavedZip()
    if (s?.manual) setZip(s.zip)
  }, [pathname])

  useEffect(() => {
    let done = false
    const off = onSavedZipChange(() => {
      const s = readSavedZip()
      if (s?.manual) {
        done = true // a manual pin ends any in-flight detection race
        setZip(s.zip)
        setPlace("")
      }
    })
    const saved = readSavedZip()
    if (saved?.manual) {
      setZip(saved.zip)
      return off
    }
    if (saved) setZip(saved.zip) // placeholder while detection runs
    const apply = (z: string, city?: string) => {
      // Detection must never overwrite a manual pin saved after this
      // effect started (the shopper set their zip in the PDP box while
      // the IP lookup was still in flight).
      const now = readSavedZip()
      if (now?.manual) {
        done = true
        setZip(now.zip)
        return
      }
      if (done || !/^\d{5}$/.test(z)) return
      done = true
      setZip(z)
      if (city) setPlace(city)
      saveSavedZip(z, false)
    }
    // Best source first: if the visitor already granted this site location
    // permission, use their real position — no prompt is triggered here
    // (getCurrentPosition only fires when permission is already granted).
    try {
      if (navigator.geolocation && navigator.permissions) {
        navigator.permissions
          .query({ name: "geolocation" as PermissionName })
          .then((st) => {
            if (st.state !== "granted" || done) return
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                fetch(`/api/geocode/reverse?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`)
                  .then((r) => r.json())
                  .then((j) => j?.zip && apply(j.zip))
                  .catch(() => {})
              },
              () => {},
              { timeout: 5000, maximumAge: 600000 },
            )
          })
          .catch(() => {})
      }
    } catch {}
    // IP-based detection (the edge's read of the visitor's connection) —
    // runs alongside and fills in whenever granted-position didn't.
    fetch("/api/geocode/ip")
      .then((r) => r.json())
      .then((j) => {
        if (j?.zip) apply(j.zip, j?.city || undefined)
      })
      .catch(() => {})
    return off
  }, [])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!/^\d{5}$/.test(draft)) return setErr("Enter a 5-digit zip")
    saveSavedZip(draft, true)
    setZip(draft)
    setPlace("")
    setEditing(false)
    setErr("")
  }

  return (
    <div className="border-b border-neutral-200 bg-[#F4F6FA]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 text-[12.5px] text-[#0A0A0A] lg:px-12">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
          {editing ? (
            <form onSubmit={submit} className="flex items-center gap-2">
              <input
                autoFocus
                inputMode="numeric"
                maxLength={5}
                value={draft}
                onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
                placeholder="Zip code"
                aria-label="Delivery zip code"
                className="h-8 w-24 border border-neutral-300 bg-white px-2 text-[13px]"
              />
              <button className="h-8 bg-[#0A0A0A] px-3 text-[11px] font-bold uppercase tracking-wider text-white">Save</button>
              <button type="button" onClick={() => setEditing(false)} className="text-[12px] underline">Cancel</button>
              {err && <span className="text-red-700">{err}</span>}
            </form>
          ) : (
            <p>
              <span className="font-semibold">Delivering to {zip ? `${place ? `${place} ` : ""}${zip}` : "your zip"}</span>
              <button onClick={() => { setDraft(zip); setEditing(true) }} className="ml-2 underline underline-offset-2">
                {zip ? "Change" : "Set zip for delivery dates"}
              </button>
            </p>
          )}
        </div>
        <nav className="flex flex-wrap items-center gap-x-5 gap-y-1 font-semibold" aria-label="Member links">
          <Link href="/free-shipping" className="inline-flex items-center gap-1.5 hover:underline"><Truck className="h-4 w-4" aria-hidden="true" />Free Shipping Club</Link>
          <Link href="/book/appointment" className="hover:underline">Book a groom</Link>
          <Link href="/book/vet" className="hover:underline">Talk to a vet</Link>
          <Link href="/gift-cards" className="hover:underline">Gift cards</Link>
        </nav>
      </div>
    </div>
  )
}
