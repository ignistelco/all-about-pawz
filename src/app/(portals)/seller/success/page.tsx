'use client'

// Success Hub — the playbook index (Tree A: /seller/success). Every
// playbook opens its own page with the seller's real standing in
// that program.

import Link from "next/link"
import { ArrowRight, Rocket } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { PLAYBOOKS } from "@/lib/sellers/playbooks"

export default function SuccessIndexPage() {
  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Success Hub"
        description="Playbooks and programs that help you grow sales, win the buy box, and keep customers happy."
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PLAYBOOKS.map((p) => (
          <Link
            key={p.id}
            href={`/seller/success/${p.id}`}
            className="group rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40"
          >
            <span className="flex items-center gap-2">
              <Rocket className="h-5 w-5 text-primary" />
              <span className="font-semibold">{p.name}</span>
            </span>
            <span className="mt-2 block text-sm text-muted-foreground">{p.desc}</span>
            <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">
              Open playbook <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  )
}
