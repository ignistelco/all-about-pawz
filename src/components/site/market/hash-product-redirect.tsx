"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"

// ---------------------------------------------------------------------------
// HashProductRedirect — the migration off SPA hash routing (owner directive
// 2026-10-22: path-based routing only, "you can't run app router and SPA
// routes"). The old quick-look wrote #product-<slug> into the URL; any link
// still carrying that hash lands here ONCE and is redirected (router.replace
// — no history entry) to the product's REAL /products/<slug> page, which
// carries its own metadata, canonical, and JSON-LD.
// ---------------------------------------------------------------------------

export function HashProductRedirect() {
  const router = useRouter()
  useEffect(() => {
    const m = window.location.hash.match(/^#product-(.+)$/)
    if (!m) return
    const slug = decodeURIComponent(m[1])
    // Strip the hash first so a back-navigation never re-triggers it.
    window.history.replaceState(null, "", window.location.pathname + window.location.search)
    router.replace(`/products/${slug}`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}
