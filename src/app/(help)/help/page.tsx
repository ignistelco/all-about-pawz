import type { Metadata } from "next";
import { DesignChrome } from "@/components/site/design-chrome";
import { PortalGate } from "@/components/site/gates/portal-gate";
import { SITE_URL } from "@/lib/site-url";
import "@/app/gates.css";

// /help — the buyer Help home (Step 15 §4). Help is the support desk for
// buyers: Find Help, How To, Open a Case, Returns, Account & Orders.
// How-To is a SEPARATE area inside Help with its own landing at
// /help/how-to — it is not this gate and it is not blended into Help's
// pool. This gate uses the same portal-gate design as the other
// dedicated portals, in the site chrome, nav riding as on-page subnav,
// every card wired to the real destination it names.

export const metadata: Metadata = {
  title: "Help | All About Pawz",
  description:
    "Buyer support for All About Pawz — find help, how-to guides, open a case, returns, and account & orders.",
  alternates: { canonical: `${SITE_URL}/help` },
};

export default function HelpGatePage() {
  return (
    <DesignChrome>
      <PortalGate
        eyebrow="Platform / Help"
        headline="Find help."
        copy="Buyer support, orders, returns, accounts and how-to guides."
        noteTitle="Part of the All About Pawz platform."
        note="Find Help, How To, Open a Case, Returns, and Account & Orders."
        subNav={[
          { label: "Find Help", href: "/help/public-website" },
          { label: "How To", href: "/help/how-to" },
          { label: "Open a Case", href: "/support" },
          { label: "Returns", href: "/customer/orders/returns" },
          { label: "Account & Orders", href: "/customer/orders" },
        ]}
        subNavRight={{ label: "Support", href: "/support" }}
        cards={[
          { num: "01 / FIND HELP", title: "Find Help", desc: "Browse buyer help topics — shopping, orders, delivery, and the marketplace.", href: "/help/public-website" },
          { num: "02 / HOW TO", title: "How To", desc: "Step-by-step guides: shop, order, track, return, book care, and manage your account.", href: "/help/how-to" },
          { num: "03 / CASES", title: "Open a Case", desc: "Raise a case with the support team and track it to resolution.", href: "/support" },
          { num: "04 / RETURNS", title: "Returns", desc: "Start a return and follow what happens after it is submitted.", href: "/customer/orders/returns" },
          { num: "05 / ORDERS", title: "Account & Orders", desc: "Your orders, account settings, payments, and subscriptions.", href: "/customer/orders" },
          { num: "06 / LEARNING", title: "Pawzsly U", desc: "Articles and learning for pet parents, from the Learning Center.", href: "/help/learning-portal" },
        ]}
        guide={{
          title: "Start with the topic.",
          body: "Find Help, How To, Open a Case, Returns, and Account & Orders.",
          ctaLabel: "Browse topics ↗",
          ctaHref: "#library",
        }}
        libraryTitle="Help topics"
        rows={[
          { title: "Find Help", desc: "Buyer help topics for the shop and the marketplace.", href: "/help/public-website" },
          { title: "How To", desc: "Task guides for shopping, orders, returns, and bookings.", href: "/help/how-to" },
          { title: "Open a Case", desc: "Contact support with an order, account, or service case.", href: "/support" },
          { title: "Returns", desc: "Begin a return or refund request.", href: "/customer/orders/returns" },
          { title: "Account & Orders", desc: "Order history, delivery status, and account management.", href: "/customer/orders" },
          { title: "Pawzsly U & Learning", desc: "Learning articles and courses for pet parents.", href: "/help/learning-portal" },
        ]}
        closing={{
          title: "Still need a hand?",
          body: "Open a case and the support team will pick it up from there.",
          ctaLabel: "Open a Case ↗",
          ctaHref: "/support",
        }}
      />
    </DesignChrome>
  );
}
