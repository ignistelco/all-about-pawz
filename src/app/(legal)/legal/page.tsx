import type { Metadata } from "next";
import { DesignChrome } from "@/components/site/design-chrome";
import { PortalGate } from "@/components/site/gates/portal-gate";
import { SITE_URL } from "@/lib/site-url";
import "@/app/gates.css";

// /legal — the Legal Center gate (Step 15). Exact conversion of the
// owner's legal.html skeleton (structure, classes, CSS, copy) with the
// repo chrome replacing the skeleton's header/footer, wired to the real
// legal corpus: cards and library rows resolve to the legal sections and
// articles that live under /legal/*. Sustainability is listed per the
// owner's Step 15 contents — no statement exists in the corpus yet, so
// its row renders honestly unpublished instead of inventing a policy.

export const metadata: Metadata = {
  title: "Legal Center | All About Pawz",
  description:
    "Terms, policies, agreements, accessibility and sustainability: the authoritative Legal Center for All About Pawz.",
  alternates: { canonical: `${SITE_URL}/legal` },
};

export default function LegalGatePage() {
  return (
    <DesignChrome>
      <PortalGate
        eyebrow="Platform / Legal"
        headline="Know the rules."
        copy="The All About Pawz Legal Center is the authoritative home for policies, agreements, notices, standards, and other platform terms."
        noteTitle="Part of the All About Pawz platform."
        note="Terms, policies, accessibility, and sustainability."
        subNav={[
          { label: "Find Help", href: "/help" },
          { label: "Shop", href: "/shop" },
          { label: "Services", href: "/services" },
          { label: "Developers", href: "/developers" },
        ]}
        subNavRight={{ label: "Documentation", href: "/support" }}
        cards={[
          { num: "01 / TERMS", title: "Terms of Service", desc: "The core terms governing use of All About Pawz.", href: "/legal/everyone" },
          { num: "02 / PRIVACY", title: "Privacy", desc: "How information is handled, used, protected, and governed.", href: "/legal/everyone/privacy-policy" },
          { num: "03 / MARKETPLACE", title: "Marketplace terms", desc: "Rules and standards that apply to marketplace activity.", href: "/legal/everyone" },
          { num: "04 / SELLERS", title: "Seller terms", desc: "Agreements and obligations for businesses selling on the platform.", href: "/legal/sellers" },
          { num: "05 / PARTNERS", title: "Partner terms", desc: "Terms and standards for service and platform partners.", href: "/legal/vet-pharmacy" },
          { num: "06 / ACCESSIBILITY", title: "Accessibility", desc: "Accessibility commitments, standards, and related information.", href: "/legal/everyone/accessibility-policy" },
        ]}
        guide={{
          title: "One source of truth.",
          body: "Terms of service, privacy policy, marketplace terms, seller agreement, partner agreements, accessibility, and sustainability.",
          ctaLabel: "Start here ↗",
          ctaHref: "#library",
        }}
        libraryTitle="Legal library"
        rows={[
          { title: "Terms of Service", desc: "The primary agreement governing use of the platform.", href: "/legal/everyone/terms-of-use" },
          { title: "Privacy Policy", desc: "The primary privacy notice and information practices.", href: "/legal/everyone/privacy-policy" },
          { title: "Marketplace Terms", desc: "Rules governing marketplace participation and transactions.", href: "/legal/everyone" },
          { title: "Seller Agreement", desc: "Terms applicable to sellers and marketplace businesses.", href: "/legal/sellers" },
          { title: "Partner Agreements", desc: "Terms applicable to participating service and platform partners.", href: "/legal/vet-pharmacy" },
          { title: "Accessibility Statement", desc: "Accessibility information, commitments, and support.", href: "/legal/everyone/accessibility-policy" },
          { title: "Sustainability", desc: "Sustainability commitments and reporting. Statement not yet published." },
        ]}
        closing={{
          title: "Clear rules make a better platform.",
          body: "Legal documentation belongs here: centralized, versionable, discoverable, and separate from ordinary “how do I?” support.",
          ctaLabel: "Back to Find Help ↗",
          ctaHref: "/help",
        }}
      />
    </DesignChrome>
  );
}
