"use client"

import { useCallback, useEffect, useState } from "react"
import { MapPin, Truck } from "lucide-react"
// One saved-zip store for the whole shop (lib/shop/saved-zip): writes
// broadcast a change event so the header strip updates the moment a
// zip is set here, and this box hears a zip set in the strip.
import { readSavedZip, saveSavedZip, onSavedZipChange } from "@/lib/shop/saved-zip"

const DECLINE_KEY = "aapawz_geo_declined"
const DAY = 86_400_000

type Eta = {
  supplier: string | null
  ships_from_store: boolean
  get_it_by: { earliest: string; latest: string }
  needs_review: boolean
  shipping_cents?: number
  club_eligible?: boolean
}

const fmt = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })

// The saved-zip format is shared with the header ShopUtilityStrip via
// lib/shop/saved-zip: "NNNNN:m" (typed by the shopper — pinned) or
// "NNNNN:a" (auto-detected), with legacy bare "NNNNN" values still
// readable. (This component used to test the raw stored value against
// /^\d{5}$/, so a zip the shopper set in the header strip ("NNNNN:m")
// never parsed here — the PDP estimate silently fell back to IP
// detection and showed the wrong zip.)
function readZip(): string {
  try {
    const q = new URLSearchParams(window.location.search).get("zip") || ""
    if (/^\d{5}$/.test(q)) return q
    return readSavedZip()?.zip || ""
  } catch {}
  return ""
}

function saveZip(zip: string) {
  // A zip typed here is a manual entry: saveSavedZip stores it with the
  // :m pin (or the strip treats it as a placeholder and overwrites it
  // with the next IP detection) and notifies the strip immediately.
  saveSavedZip(zip, true)
}

/** Delivery window + zip capture. Detection order: URL → cookie → localStorage →
 *  opt-in browser location → IP hint → manual entry. Never stores lat/lng or IP. */
export function DeliveryEstimate({ slug }: { slug: string }) {
  const [zip, setZip] = useState("")
  const [eta, setEta] = useState<Eta | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [err, setErr] = useState("")
  const [ready, setReady] = useState(false)
  const [live, setLive] = useState<{ provider: string; service: string; days: number | null } | null>(null)

  const apply = useCallback((z: string) => {
    saveZip(z)
    setZip(z)
    setEditing(false)
    setErr("")
  }, [])

  // Stay in sync with the header strip: a zip changed there (or in
  // another tab) re-prices this estimate without a reload.
  useEffect(() => {
    return onSavedZipChange(() => {
      const s = readSavedZip()
      if (s) setZip(s.zip)
    })
  }, [])

  useEffect(() => {
    const known = readZip()
    if (known) {
      setZip(known)
      setReady(true)
      return
    }
    fetch("/api/geocode/ip")
      .then((r) => r.json())
      .then((j) => j?.zip && setZip(j.zip))
      .catch(() => {})
      .finally(() => setReady(true))
  }, [])

  useEffect(() => {
    if (!ready) return
    const url = `/api/pdp-delivery?slug=${encodeURIComponent(slug)}${zip ? `&zip=${zip}` : ""}`
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setEta(j))
      .catch(() => setEta(null))
  }, [slug, zip, ready])

  useEffect(() => {
    setLive(null)
    if (!ready || !/^\d{5}$/.test(zip)) return
    fetch(`/api/shipping/quote?slug=${encodeURIComponent(slug)}&zip=${zip}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.cheapest && setLive({ provider: j.cheapest.provider, service: j.cheapest.service, days: j.cheapest.days }))
      .catch(() => {})
  }, [slug, zip, ready])

  const useMyLocation = () => {
    try {
      const d = Number(localStorage.getItem(DECLINE_KEY) || 0)
      if (d && Date.now() - d < 30 * DAY) {
        setErr("Location is off for this browser — enter your zip instead.")
        return
      }
    } catch {}
    navigator.geolocation?.getCurrentPosition(
      async (pos) => {
        try {
          const r = await fetch(`/api/geocode/reverse?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`)
          const j = await r.json()
          if (j?.zip) apply(j.zip)
          else setErr("Couldn't find a zip from your location — enter it below.")
        } catch {
          setErr("Couldn't look up your location — enter your zip below.")
        }
      },
      () => {
        try {
          localStorage.setItem(DECLINE_KEY, String(Date.now()))
        } catch {}
        setErr("No problem — enter your zip below.")
      },
      { timeout: 8000, maximumAge: 600_000 },
    )
  }

  if (!eta) return null
  const range = eta.get_it_by.earliest === eta.get_it_by.latest ? fmt(eta.get_it_by.earliest) : `${fmt(eta.get_it_by.earliest)} – ${fmt(eta.get_it_by.latest)}`

  return (
    <div className="mt-4 border border-neutral-200 bg-neutral-50 p-3.5 text-[13.5px] text-neutral-800">
      <p className="flex items-start gap-2">
        <Truck size={17} className="mt-0.5 shrink-0 text-[#0A0A0A]" aria-hidden />
        <span>
          <span className="font-bold text-[#0A0A0A]">Get it by {range}</span>
          {zip && !editing && (
            <>
              {" "}to {zip}{" "}
              <button type="button" onClick={() => { setDraft(zip); setEditing(true) }} className="font-semibold underline">Change</button>
            </>
          )}
          <br />
          <span className="text-neutral-600">
            {eta.ships_from_store ? "Ships from our Memphis store" : eta.supplier ? `Ships from ${eta.supplier}` : "Ships from our supplier"}
            {" · "}+ tax calculated at checkout
          </span>
          {live && (
            <>
              <br />
              <span className="text-neutral-600">
                Carrier: {live.provider} {live.service}
                {live.days ? ` · about ${live.days} business day${live.days === 1 ? "" : "s"} in transit` : ""}
              </span>
            </>
          )}
        </span>
      </p>

      {!!eta.shipping_cents && (
        <p className="mt-2 border-t border-neutral-200 pt-2 text-[12.5px] text-neutral-700">
          Shipping (${(eta.shipping_cents / 100).toFixed(2)}) is included in the price.{eta.club_eligible && (
            <>
              {" "}
              <a href="/free-shipping" className="font-bold text-[#0A0A0A] underline">Free Shipping Club members save it on this item →</a>
            </>
          )}
        </p>
      )}

      {(!zip || editing) && (
        <form
          className="mt-2.5 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (/^\d{5}$/.test(draft)) apply(draft)
            else setErr("Enter a 5-digit US zip.")
          }}
        >
          <MapPin size={15} className="text-neutral-500" aria-hidden />
          <input
            inputMode="numeric"
            maxLength={5}
            value={draft}
            onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
            placeholder="Zip code"
            aria-label="Delivery zip code"
            className="w-24 border border-neutral-300 bg-white px-2 py-1.5"
          />
          <button className="border border-border bg-white px-3 py-1.5 text-[12px] font-bold uppercase tracking-[0.08em] text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">Update</button>
          <button type="button" onClick={useMyLocation} className="text-[12px] font-semibold underline">Use my location</button>
        </form>
      )}
      {err && <p className="mt-1.5 text-[12px] text-neutral-600">{err}</p>}
    </div>
  )
}
