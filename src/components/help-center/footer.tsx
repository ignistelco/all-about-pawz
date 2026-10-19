// Help Center footer: the Musicosy ink footer pattern, carrying the three
// centers' link columns plus the salon's contact block. Scoped tokens make
// it independent from the main site footer's cream-and-gold design.

import { CalendarCheck, Phone, Mail, MapPin } from "lucide-react";
import { NavLink } from "@/components/help-center/nav-link";

const COLUMNS: { label: string; href: string; links: { label: string; href: string }[] }[] = [
  {
    label: "Help Guides",
    href: "/docs/help",
    links: [
      { label: "Public Website", href: "/docs/help/public-website" },
      { label: "Customer Portal", href: "/docs/help/customer-portal" },
      { label: "Seller Center", href: "/docs/help/seller-center" },
      { label: "Groomer Services", href: "/docs/help/groomer-services" },
      { label: "Learning Portal", href: "/docs/help/learning-portal" },
      { label: "Contact Us", href: "/docs/help/contact/contact-us" },
    ],
  },
  {
    label: "Legal & Policies",
    href: "/docs/legal",
    links: [
      { label: "Everyone", href: "/docs/legal/everyone" },
      { label: "Buyers", href: "/docs/legal/buyers" },
      { label: "Sellers", href: "/docs/legal/sellers" },
      { label: "Brands & Franchises", href: "/docs/legal/brands-franchises" },
      { label: "Vet & Pharmacy", href: "/docs/legal/vet-pharmacy" },
      { label: "Regulatory", href: "/docs/legal/regulatory" },
    ],
  },
  {
    label: "Developer Platform",
    href: "/docs/developers",
    links: [
      { label: "API Reference", href: "/docs/developers/api/api-reference" },
      { label: "Developer Guide", href: "/docs/developers/api/developer-guide" },
      { label: "Legal for Developers", href: "/docs/developers/legal/developers-partners" },
      { label: "Quick Start", href: "/docs/developers" },
    ],
  },
  {
    label: "Staff Operations",
    href: "/docs/staff",
    links: [
      { label: "Point of Sale", href: "/docs/staff/operations/pos" },
      { label: "CRM", href: "/docs/staff/operations/crm" },
      { label: "Accounting", href: "/docs/staff/operations/accounting" },
      { label: "Organization Settings", href: "/docs/staff/operations/org-settings" },
      { label: "Employee Portal", href: "/employee" },
    ],
  },
];

export function HelpCenterFooter() {
  return (
    <footer className="border-t border-border bg-ink text-on-dark">
      <div className="mx-auto w-full max-w-7xl px-6 py-16 lg:px-10">
        <div className="grid gap-10 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          {COLUMNS.map((group) => (
            <div key={group.href}>
              <NavLink
                href={group.href}
                className="hc-display text-xl tracking-[0.12em] text-accent transition-opacity hover:opacity-70"
              >
                {group.label}
              </NavLink>
              <ul className="mt-3 space-y-1.5">
                {group.links.map((child) => (
                  <li key={child.href}>
                    <NavLink
                      href={child.href}
                      className="text-sm text-on-dark-muted transition-colors hover:text-accent"
                    >
                      {child.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div>
            <p className="hc-display text-xl tracking-[0.12em] text-accent">The Salon</p>
            <ul className="mt-3 space-y-2 text-sm text-on-dark-muted">
              <li className="flex items-center gap-2">
                <Phone className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.6} />
                <a href="tel:+19017221114" className="transition-colors hover:text-accent">
                  (901) 722-1114
                </a>
              </li>
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.6} />
                <a href="mailto:support@aapawz.com" className="transition-colors hover:text-accent">
                  support@aapawz.com
                </a>
              </li>
              <li className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-accent" strokeWidth={1.6} />
                <span>Memphis, TN</span>
              </li>
              <li className="flex items-center gap-2 pt-2">
                <CalendarCheck className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.6} />
                <NavLink href="/book" className="font-semibold text-on-dark transition-colors hover:text-accent">
                  Book an appointment
                </NavLink>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-3 border-t border-on-dark-muted/15 pt-6 text-xs uppercase tracking-widest text-on-dark-muted/60 sm:flex-row sm:items-center sm:justify-between">
          <span className="hc-display text-2xl tracking-[0.12em] text-on-dark">
            ALL ABOUT <span className="text-accent">PAWZ</span>
          </span>
          <span>Every Pup. Every Breed. Every Detail.</span>
        </div>
      </div>
    </footer>
  );
}
