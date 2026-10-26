import Link from "next/link";
import { KeyRound, ArrowRight } from "lucide-react";

/**
 * Sticky "Get your API key" call-to-action pinned to the bottom of the
 * docs sidebar — ported from the reference docs design (Stripe / Twilio /
 * Vercel docs pattern: a persistent reminder that the next step in the
 * developer journey is credentials). Pawz adaptation: key management is
 * self-service — the CTA routes to the developer sign-in, which returns
 * the developer to the dashboard keys page.
 */
export function GetKeyCta() {
  return (
    <div className="sticky bottom-0 -mx-5 mt-8 border-t border-border bg-background/95 px-5 py-4 backdrop-blur">
      <Link
        href="/developers/signin?next=/developers/dashboard/keys"
        className="group flex items-center gap-3 border border-brand-teal/40 p-3 transition-colors hover:bg-brand-teal/5 hover:text-brand-teal"
      >
        <span
          className="flex size-8 shrink-0 items-center justify-center border border-current"
          aria-hidden="true"
        >
          <KeyRound className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-sm font-semibold">
            Get your API key
          </span>
          <span className="mt-0.5 block text-[11px] leading-tight opacity-70">
            Create and manage your own API keys — sign in and your first key is
            ready in seconds.
          </span>
        </span>
        <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1" />
      </Link>
    </div>
  );
}
