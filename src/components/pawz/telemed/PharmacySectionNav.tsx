"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

// The pharmacy partner's tree children, carried as in-page navigation
// on every pharmacy surface (design standard: a page's tree children
// are reachable from the page itself, not only from the portal rail).
// Queue is the partner's home (§16.2); Storefront carries §15;
// Payouts carries §17; the audit trail is §20.4's partner face.
const LINKS: { href: string; label: string; hint: string }[] = [
  { href: "/vet/pharmacy", label: "Fulfillment queue", hint: "§16" },
  { href: "/vet/pharmacy/storefront", label: "Storefront & formulary", hint: "§15" },
  { href: "/vet/pharmacy/payouts", label: "Payouts", hint: "§17" },
  { href: "/vet/pharmacy-audit", label: "Audit trail", hint: "§20.4" },
];

export function PharmacySectionNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Pharmacy sections" className="flex flex-wrap gap-2">
      {LINKS.map((l) => {
        const active = pathname === l.href;
        return (
          <Link
            key={l.href}
            href={l.href}
            className={cn(
              "rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors",
              active
                ? "border-[#126e68] bg-[#126e68]/10 text-[#126e68]"
                : "border-border text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            {l.label}
            <span className="ml-1.5 text-[11px] text-muted-foreground">{l.hint}</span>
          </Link>
        );
      })}
    </nav>
  );
}
