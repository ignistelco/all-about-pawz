'use client'

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import { LucideIcon } from "lucide-react"

export type SellerTab = {
  id: string
  label: string
  href: string
  icon?: LucideIcon
}

export function SellerSectionShell({
  title,
  description,
  tabs,
  children,
}: {
  title: string
  description?: string
  tabs: SellerTab[]
  children: React.ReactNode
}) {
  const pathname = usePathname()

  return (
    <div className="min-h-full bg-background">
      <div className="border-b bg-card">
        <div className="mx-auto max-w-7xl px-6 py-6 lg:px-8">
          <h1 className="text-2xl font-bold">{title}</h1>
          {description && (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          )}
          <nav className="mt-4 flex gap-1 overflow-x-auto">
            {tabs.map((tab) => {
              const isActive =
                pathname === tab.href ||
                (tab.href !== `/seller/${title.toLowerCase()}` &&
                  pathname.startsWith(tab.href))
              return (
                <Link
                  key={tab.id}
                  href={tab.href}
                  className={cn(
                    "flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  {tab.icon && <tab.icon className="h-4 w-4" />}
                  {tab.label}
                </Link>
              )
            })}
          </nav>
        </div>
      </div>
      <div className="mx-auto max-w-7xl px-6 py-6 lg:px-8">{children}</div>
    </div>
  )
}

export function SellerLeafEmpty({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon
  title: string
  description: string
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border bg-card py-16 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
        <Icon className="h-6 w-6 text-muted-foreground" />
      </div>
      <h3 className="mt-4 text-lg font-semibold">{title}</h3>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">{description}</p>
    </div>
  )
}
