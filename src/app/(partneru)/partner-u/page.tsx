import type { Metadata } from "next";
import { DesignChrome } from "@/components/site/design-chrome";
import { PortalGate } from "@/components/site/gates/portal-gate";
import { PARTNER_PORTALS } from "@/components/help-center/text";
import { SITE_URL } from "@/lib/site-url";
import "@/app/gates.css";

// /partner-u — the Partner U gate (Step 15: Seller U rebranded and
// broadened to every partner type). Conversion of the owner's
// Partner_u__formerly_seller-u.html skeleton — same structure, classes,
// CSS and copy, adjusted only where the Step 15 spec renames Seller U
// to Partner U and splits the audience: the landing carries the top
// navigation, and each partner type gets its own dedicated portal. The
// skeleton's seller curriculum lives on in the Sellers portal.

export const metadata: Metadata = {
  title: "Partner U | All About Pawz",
  description:
    "Education and operating guides for sellers, veterinary and pharmacy partners, grooming partners, and brands and manufacturers on All About Pawz.",
  alternates: { canonical: `${SITE_URL}/partner-u` },
};

export default function PartnerUGatePage() {
  return (
    <DesignChrome>
      <PortalGate
        eyebrow="Platform / Partner U"
        headline="Build your business."
        copy="A dedicated education and operating guide for the businesses and partners who run on the All About Pawz marketplace."
        noteTitle="Part of the All About Pawz platform."
        note="This is a dedicated documentation area. Use the sections below to find the information, policies, or guides you need."
        topNav={PARTNER_PORTALS.map((p) => ({
          label: p.label,
          href: `/partner-u/${p.slug}`,
        }))}
        cards={[
          { num: "01 / SELLERS", title: "Sellers", desc: "Set up your seller account, storefront, catalog, and first products.", href: "/partner-u/sellers" },
          { num: "02 / VETERINARY", title: "Veterinary & Pharmacy", desc: "Getting started, integrations, services, prescriptions, and compliance.", href: "/partner-u/veterinary-pharmacy" },
          { num: "03 / GROOMING", title: "Grooming Partners", desc: "Services, booking, operations, and partner standards for grooming businesses.", href: "/partner-u/grooming" },
          { num: "04 / BRANDS", title: "Brands & Manufacturers", desc: "Brand management, catalog control, inventory, analytics, and integrations.", href: "/partner-u/brands-manufacturers" },
          { num: "05 / TERMS", title: "Partner terms", desc: "The agreements and standards that govern every partner type, in the Legal Center.", href: "/legal" },
          { num: "06 / HUB", title: "Partner Hub", desc: "Apply, onboard, and manage your partnership with All About Pawz.", href: "/partners" },
        ]}
        guide={{
          title: "Everything partners need in one place.",
          body: "Partner U is not a “become a partner” sales page. It is the ongoing education and operating layer for businesses already using — or preparing to use — the marketplace.",
          ctaLabel: "Start here ↗",
          ctaHref: "#library",
        }}
        libraryTitle="Partner U curriculum"
        rows={[
          { title: "Seller curriculum", desc: "Seller onboarding, listings, inventory, orders, returns, and standards.", href: "/partner-u/sellers" },
          { title: "Veterinary & pharmacy", desc: "Compliance and the terms that govern veterinary and pharmacy partners.", href: "/partner-u/veterinary-pharmacy" },
          { title: "Grooming operations", desc: "Bookings, appointments, pricing, and salon operations.", href: "/partner-u/grooming" },
          { title: "Brand & manufacturer guides", desc: "Brand registry, listing control, and manufacturer programs.", href: "/partner-u/brands-manufacturers" },
          { title: "Partner agreements", desc: "The agreements applicable to participating service and platform partners.", href: "/legal" },
          { title: "Seller standards & compliance", desc: "The rules and standards that govern marketplace participation.", href: "/partner-u/sellers/seller-standards" },
        ]}
        closing={{
          title: "Learn the platform. Run the business.",
          body: "Partner U grows with the marketplace: a living education center for the businesses that make the catalog useful.",
          ctaLabel: "Back to Find Help ↗",
          ctaHref: "/help",
        }}
      />
    </DesignChrome>
  );
}
