"use client"

// ---------------------------------------------------------------------------
// saved-zip — the ONE source of truth for the shopper's delivery zip.
//
// Storage (unchanged, shared with checkout's prefill): cookie + localStorage
// key "aapawz_zip", value "NNNNN:m" (typed by the shopper — pinned) or
// "NNNNN:a" (auto-detected — a placeholder that re-detects). Legacy bare
// "NNNNN" values stay readable and count as NOT manual.
//
// Why this module exists: the header strip and the PDP delivery box each
// kept a private copy of the read/write helpers, and each read the store
// exactly once, on mount. A zip set in the PDP box was written correctly
// ("38105:m") but the already-mounted header strip never re-read it, so
// the header kept showing the IP-detected zip (observed live 2026-10-22:
// PDP box saved 38105, header still "Delivering to 78503"). Writes now
// broadcast an in-page event, and every reader re-reads on change, on
// cross-tab storage events, and on navigation.
// ---------------------------------------------------------------------------

export const ZIP_STORAGE_KEY = "aapawz_zip"
export const ZIP_CHANGED_EVENT = "aapawz:zip-changed"

export type SavedZip = { zip: string; manual: boolean }

export function parseSavedZip(raw: string | null | undefined): SavedZip | null {
  const m = /^(\d{5})(?::(m|a))?$/.exec(raw || "")
  if (!m) return null
  // Only an explicitly manual entry pins. Auto-detected and legacy bare
  // values are placeholders that re-detect on every visit.
  return { zip: m[1], manual: m[2] === "m" }
}

export function readSavedZip(): SavedZip | null {
  try {
    const c = document.cookie.split("; ").find((x) => x.startsWith(`${ZIP_STORAGE_KEY}=`))?.split("=")[1] || ""
    const fromCookie = parseSavedZip(c)
    if (fromCookie) return fromCookie
    return parseSavedZip(localStorage.getItem(ZIP_STORAGE_KEY) || "")
  } catch {}
  return null
}

export function saveSavedZip(zip: string, manual: boolean): void {
  try {
    const v = `${zip}:${manual ? "m" : "a"}`
    const age = manual ? `; max-age=${60 * 60 * 24 * 180}` : ""
    document.cookie = `${ZIP_STORAGE_KEY}=${v}; path=/${age}; samesite=lax`
    localStorage.setItem(ZIP_STORAGE_KEY, v)
  } catch {}
  // Notify every mounted reader in this tab (the storage event only
  // fires in OTHER tabs).
  try {
    window.dispatchEvent(new CustomEvent(ZIP_CHANGED_EVENT))
  } catch {}
}

/** Subscribe to saved-zip changes (same-tab writes + cross-tab storage
 *  events). Returns the unsubscribe. */
export function onSavedZipChange(fn: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === ZIP_STORAGE_KEY) fn()
  }
  window.addEventListener(ZIP_CHANGED_EVENT, fn)
  window.addEventListener("storage", onStorage)
  return () => {
    window.removeEventListener(ZIP_CHANGED_EVENT, fn)
    window.removeEventListener("storage", onStorage)
  }
}
