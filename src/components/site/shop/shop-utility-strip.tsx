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

// ---------------------------------------------------------------------------
// Delivery-zip state + detection — the ONE implementation, shared by the
// desktop utility bar and the mobile hamburger drawer (owner directive
// 2026-10-25: on mobile the strip no longer renders as a bar under the
// header; the Delivering-to control lives inside the sitenav drawer).
//
// Semantics (unchanged from the 2026-10-15 machinery in lib/shop/saved-zip):
//   – a manual pin ("NNNNN:m", 180 days) is adopted wherever it lands and
//     is never overwritten by detection;
//   – an auto value ("NNNNN:a", or a legacy bare zip) is a placeholder:
//     mode "always" (the bar, mounted on every page) re-detects on every
//     visit; mode "if-empty" (the drawer, mounted when it opens) detects
//     only when nothing is stored yet;
//   – detection order: browser geolocation IF permission is already
//     granted (never a prompt) via /api/geocode/reverse, else the edge's
//     IP read via /api/geocode/ip.
// ---------------------------------------------------------------------------
function useDeliveryZip(mode: "always" | "if-empty") {
  const [zip, setZip] = useState("")
  const [place, setPlace] = useState("")
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [err, setErr] = useState("")

  // A manual pin set ANYWHERE (the PDP delivery box, another tab, this
  // control on a previous page) is adopted the moment it lands — readers
  // re-read on the saved-zip change event and on every navigation,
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
    if (mode === "if-empty" && saved) return off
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
  }, [mode])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!/^\d{5}$/.test(draft)) return setErr("Enter a 5-digit zip")
    saveSavedZip(draft, true)
    setZip(draft)
    setPlace("")
    setEditing(false)
    setErr("")
  }

  const startEdit = () => {
    setDraft(zip)
    setErr("")
    setEditing(true)
  }

  return { zip, place, editing, draft, err, setDraft, setEditing, submit, startEdit }
}

type ZipState = ReturnType<typeof useDeliveryZip>

/** The Delivering-to row + Change control + edit form. One implementation
 *  for the desktop bar and the mobile drawer; `layout="drawer"` only
 *  enlarges the tap targets (a phone thumb, not a mouse). */
function ZipDeliveryRow({ s, layout }: { s: ZipState; layout: "bar" | "drawer" }) {
  const drawer = layout === "drawer"
  return (
    <div className="flex items-center gap-2">
      <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
      {s.editing ? (
        <form onSubmit={s.submit} className="flex flex-wrap items-center gap-2">
          <input
            autoFocus
            inputMode="numeric"
            maxLength={5}
            value={s.draft}
            onChange={(e) => s.setDraft(e.target.value.replace(/\D/g, ""))}
            placeholder="Zip code"
            aria-label="Delivery zip code"
            className={`border border-neutral-300 bg-white px-2 text-[13px] ${drawer ? "h-10 w-28" : "h-8 w-24"}`}
          />
          <button className={`border border-border bg-white px-3 text-[11px] font-bold uppercase tracking-wider text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 ${drawer ? "h-10" : "h-8"}`}>Save</button>
          <button type="button" onClick={() => s.setEditing(false)} className={`underline ${drawer ? "px-1 py-2 text-[13px]" : "text-[12px]"}`}>Cancel</button>
          {s.err && <span className="text-red-700">{s.err}</span>}
        </form>
      ) : (
        <p>
          <span className="font-semibold">Delivering to {s.zip ? `${s.place ? `${s.place} ` : ""}${s.zip}` : "your zip"}</span>
          <button
            onClick={s.startEdit}
            className={`ml-2 underline underline-offset-2 ${drawer ? "px-1 py-2" : ""}`}
          >
            {s.zip ? "Change" : "Set zip for delivery dates"}
          </button>
        </p>
      )}
    </div>
  )
}

/** Shop-wide strip: delivery zip on the left (persisted, shared with the PDP estimate), member links on the right.
 *  DESKTOP rendering of the header utility strip. On mobile (≤720px,
 *  landing.css) the bar is display:none and its contents live in the
 *  hamburger sitenav drawer instead — see ShopDrawerDelivery below. */
export function ShopUtilityStrip() {
  const s = useDeliveryZip("always")
  return (
    <div className="utility-strip-bar border-b border-neutral-200 bg-[#F4F6FA]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 text-[12.5px] text-[#0A0A0A] lg:px-12">
        <ZipDeliveryRow s={s} layout="bar" />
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

/** The utility strip's contents as they live INSIDE the mobile hamburger
 *  (sitenav) drawer — the bar itself never renders on mobile. Dedupe
 *  against the drawer's own SITE_NAV map (global-header.tsx): Book a
 *  groom (Book Care → Grooming, /book/appointment), Talk to a vet (Book
 *  Care → Veterinary care, /book/vet) and Gift cards (Shop → Gift Cards,
 *  /gift-cards) are already in the drawer and are NOT repeated here. Free
 *  Shipping Club has no drawer entry, so it rides with the zip control.
 *  Same saved-zip store, same endpoints, same pin semantics — no second
 *  zip implementation. */
export function ShopDrawerDelivery({ onNavigate }: { onNavigate?: () => void }) {
  const s = useDeliveryZip("if-empty")
  return (
    <div className="sitenav-group">
      <div className="sitenav-label">Delivery</div>
      <div className="text-[13px] text-[#0A0A0A]">
        <ZipDeliveryRow s={s} layout="drawer" />
      </div>
      <Link href="/free-shipping" className="sitenav-link" onClick={onNavigate}>
        <Truck className="mr-1.5 inline h-4 w-4 align-[-2px]" aria-hidden="true" />Free Shipping Club
      </Link>
    </div>
  )
}
