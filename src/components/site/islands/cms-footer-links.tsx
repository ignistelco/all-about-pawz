"use client"

// Footer links managed in the admin CMS (menu_key = 'footer', written by
// the "Edit Navigation" quick action into cms_navigation and served by
// /api/cms/navigation). Renders nothing until the owner publishes footer
// links — the designed footer columns are untouched.

import { useEffect, useState } from "react"
import Link from "next/link"

type NavLink = { id: string; label: string; url: string; sort_order: number }

export function CmsFooterLinks() {
  const [links, setLinks] = useState<NavLink[]>([])

  useEffect(() => {
    let alive = true
    fetch("/api/cms/navigation?menu=footer")
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => { if (alive && Array.isArray(d)) setLinks(d) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  if (!links.length) return null

  return (
    <div className="mt-6">
      <h3 className="text-sm font-bold tracking-[0.18em] text-gold-deep">QUICK LINKS</h3>
      <div className="mt-4 space-y-3">
        {links.map((l) => (
          <Link key={l.id} href={l.url} className="block text-base text-on-dark-muted hover:text-gold-deep">
            {l.label}
          </Link>
        ))}
      </div>
    </div>
  )
}
