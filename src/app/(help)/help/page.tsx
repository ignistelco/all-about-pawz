import type { Metadata } from "next";
import { DesignChrome } from "@/components/site/design-chrome";
import { PortalGate } from "@/components/site/gates/portal-gate";
import { SITE_URL } from "@/lib/site-url";
import "@/app/gates.css";

// /help — the buyer Help home (Step 15). The owner's how-to.html skeleton
// folds INTO Help (there is no standalone /how-to portal): this gate is
// its exact conversion (structure, classes, CSS, copy) in the repo
// chrome, with cards and guide rows wired to the real buyer guides,
// booking flows, and policies they describe.

export const metadata: Metadata = {
  title: "Help | All About Pawz",
  description:
    "How-to guides, orders, returns, bookings and account help for All About Pawz buyers.",
  alternates: { canonical: `${SITE_URL}/help` },
};

export default function HelpGatePage() {
  return (
    <DesignChrome>
      <PortalGate
        eyebrow="Platform / Help"
        headline="Get things done."
        copy="Practical guides for using All About Pawz — from shopping and services to accounts, orders, returns, and everyday platform tasks."
        noteTitle="Part of the All About Pawz platform."
        note="This is a dedicated documentation area. Use the sections below to find the information, policies, or guides you need."
        cards={[
          { num: "01 / SHOP", title: "Shop the marketplace", desc: "Search, compare products, add to your basket, and check out.", href: "/help/public-website" },
          { num: "02 / ORDERS", title: "Manage an order", desc: "Track an order, understand delivery, or resolve an order issue.", href: "/help/public-website/after-you-order" },
          { num: "03 / SERVICES", title: "Book care", desc: "Find and book grooming, veterinary care, and other services.", href: "/book/appointment" },
          { num: "04 / ACCOUNT", title: "Manage your account", desc: "Understand account settings, payments, subscriptions, and access.", href: "/access-customer" },
          { num: "05 / RETURNS", title: "Start a return", desc: "Learn the return process and what happens after a return is submitted.", href: "/legal/everyone/returns-and-refunds-policy" },
          { num: "06 / GIFTS", title: "Use gift cards", desc: "Learn how All About Pawz gift cards work and where they can be redeemed.", href: "/gift-cards" },
        ]}
        guide={{
          title: "One task at a time.",
          body: "How To is the practical layer of the platform. It answers the question: “How do I do this?” without mixing operational guides with legal terms or technical developer documentation.",
          ctaLabel: "Start here ↗",
          ctaHref: "#library",
        }}
        libraryTitle="Popular guides"
        rows={[
          { title: "How to shop by animal", desc: "Find products by dog, cat, bird, small pet, reptile, fish, and more.", href: "/help/public-website/browsing-the-shop" },
          { title: "How to place an order", desc: "A simple walkthrough from product discovery through checkout.", href: "/help/public-website/checkout-step-by-step" },
          { title: "How to track an order", desc: "Understand order status, delivery updates, and next steps.", href: "/help/public-website/after-you-order" },
          { title: "How to start a return", desc: "Learn when and how to begin a return or refund request.", href: "/legal/everyone/returns-and-refunds-policy" },
          { title: "How to book grooming", desc: "Find a provider, choose a service, and request an appointment.", href: "/book/appointment" },
          { title: "How to book veterinary care", desc: "Understand available veterinary service pathways and booking.", href: "/book/vet" },
        ]}
        closing={{
          title: "Everything should have a next step.",
          body: "Clear task-based documentation keeps support useful without turning the help center into a maze.",
          ctaLabel: "Back to Find Help ↗",
          ctaHref: "/support",
        }}
      />
    </DesignChrome>
  );
}
