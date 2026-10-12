"use client"

import { useState, type ReactNode } from "react"

export type PdpTab = { id: string; label: string; content: ReactNode }

export function PdpTabs({ tabs }: { tabs: PdpTab[] }) {
  const [active, setActive] = useState(tabs[0]?.id)
  if (tabs.length === 0) return null
  return (
    <section className="border-t border-neutral-200 bg-white px-4 py-8 sm:px-6 lg:px-10 lg:py-10" aria-label="Product information">
      <div className="mx-auto max-w-7xl">
        <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-neutral-300">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              id={`pdp-tab-${t.id}`}
              aria-selected={active === t.id}
              aria-controls={`pdp-panel-${t.id}`}
              onClick={() => setActive(t.id)}
              className={`-mb-px whitespace-nowrap border-b-[3px] px-5 py-3 text-[13px] font-bold uppercase tracking-[0.1em] transition-colors ${
                active === t.id ? "border-[#0A0A0A] text-[#0A0A0A]" : "border-transparent text-neutral-500 hover:text-neutral-900"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tabs.map((t) => (
          <div
            key={t.id}
            role="tabpanel"
            id={`pdp-panel-${t.id}`}
            aria-labelledby={`pdp-tab-${t.id}`}
            hidden={active !== t.id}
            className="pt-6"
          >
            {t.content}
          </div>
        ))}
      </div>
    </section>
  )
}
