import type { Metadata } from "next";
import { DesignChrome } from "@/components/site/design-chrome";
import { PortalGate } from "@/components/site/gates/portal-gate";
import { SITE_URL } from "@/lib/site-url";
import "@/app/gates.css";

// /help/how-to — the How-To area's OWN landing inside Help (Step 15 §4).
// How-To is a separate area from the Help support desk: it does not get
// a standalone top-level portal, and it is not blended into Help's pool —
// it keeps its own gate (the owner's how-to.html, converted exactly:
// structure, classes, CSS, copy), its own topic grid, and its own guide
// list, in the site chrome with the skeleton's header links riding as
// the on-page subnav. Cards and rows wire to the real guides, booking
// flows, and functions they name.

export const metadata: Metadata = {
  title: "How To | All About Pawz",
  description:
    "Practical how-to guides for using All About Pawz — shopping, orders, returns, bookings and account tasks.",
  alternates: { canonical: `${SITE_URL}/help/how-to` },
};

export default function HowToGatePage() {
  return (
    <DesignChrome>
      <PortalGate
        eyebrow="Platform / How To"
        headline="Get things done."
        copy="Practical guides for using All About Pawz — from shopping and services to accounts, orders, returns, and everyday platform tasks."
        noteTitle="Part of the All About Pawz platform."
        note="How to shop, place an order, track an order, start a return, book care, and manage your account."
        subNav={[
          { label: "Find Help", href: "/help" },
          { label: "Legal", href: "/legal" },
          { label: "How To", href: "/help/how-to" },
          { label: "Partner U", href: "/partner-u" },
          { label: "Developers", href: "/developers" },
        ]}
        subNavRight={{ label: "Documentation", href: "/support" }}
        cards={[
          { num: "01 / ORDERS", title: "Place an order", desc: "Search, compare products, add to your basket, and check out.", href: "/help/public-website/checkout-step-by-step" },
          { num: "02 / TRACKING", title: "Track an order", desc: "Track an order, understand delivery, or resolve an order issue.", href: "/help/public-website/after-you-order" },
          { num: "03 / RETURNS", title: "Start a return", desc: "Learn the return process and what happens after a return is submitted.", href: "/customer/orders/returns" },
          { num: "04 / SERVICES", title: "Book care", desc: "Find and book grooming, veterinary care, and other services.", href: "/book/appointment" },
          { num: "05 / GIFT CARDS", title: "Gift cards", desc: "Learn how All About Pawz gift cards work and where they can be redeemed.", href: "/gift-cards" },
          { num: "06 / SUBSCRIPTIONS", title: "Subscriptions", desc: "Understand account settings, payments, subscriptions, and access.", href: "/subscriptions" },
        ]}
        guide={{
          title: "One task at a time.",
          body: "Shopping, orders, tracking, returns, bookings, and account tasks.",
          ctaLabel: "Start here ↗",
          ctaHref: "#library",
        }}
        libraryTitle="Popular guides"
        rows={[
          { title: "How to place an order", desc: "A simple walkthrough from product discovery through checkout.", href: "/help/public-website/checkout-step-by-step" },
          { title: "How to track an order", desc: "Understand order status, delivery updates, and next steps.", href: "/help/public-website/after-you-order" },
          { title: "How to start a return", desc: "Learn when and how to begin a return or refund request.", href: "/customer/orders/returns" },
          { title: "How to book grooming", desc: "Find a provider, choose a service, and request an appointment.", href: "/book/appointment" },
          { title: "How to book veterinary care", desc: "Understand available veterinary service pathways and booking.", href: "/book/vet" },
          { title: "How to manage subscriptions", desc: "Manage recurring orders, deliveries, and subscription settings.", href: "/subscriptions" },
        ]}
        closing={{
          title: "Everything should have a next step.",
          body: "Clear task-based documentation keeps support useful without turning the help center into a maze.",
          ctaLabel: "Back to Find Help ↗",
          ctaHref: "/help",
        }}
      />
    </DesignChrome>
  );
}
