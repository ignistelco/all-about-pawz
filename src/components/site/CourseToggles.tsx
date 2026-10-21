"use client"

import { useEffect } from "react"

/**
 * Wires the course template's accordion toggles (module + faq) with one
 * delegated listener — the design renders the first item open; clicks
 * toggle .open on the item's content and flip aria-expanded.
 */
export function CourseToggles() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement).closest(".module-toggle, .faq-toggle")
      if (!btn) return
      const article = btn.closest(".module, .faq-item")
      const content = article?.querySelector(".module-content, .faq-answer")
      if (!content) return
      const open = content.classList.toggle("open")
      btn.setAttribute("aria-expanded", open ? "true" : "false")
    }
    document.addEventListener("click", onClick)
    return () => document.removeEventListener("click", onClick)
  }, [])
  return null
}
