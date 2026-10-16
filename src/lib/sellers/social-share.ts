// ---------------------------------------------------------------------------
// sellers/social-share.ts — the share-intent layer for seller social push.
//
// "Post once, push out": a seller promotes a listing from one place and
// every network carries the listing's REAL public URL + title back to the
// platform. The network set is the one the codebase already references in
// its footers (src/components/site/footer.tsx, seopages/Footer.tsx,
// site-chrome.tsx): Facebook, Instagram, TikTok, Pinterest.
//
// Only networks with a real web share-intent endpoint get an intent link:
//   * Facebook  — sharer/sharer.php?u=
//   * X         — intent/tweet (the footers predate X; the intent endpoint
//                 is the live successor of the Twitter share URL)
//   * Pinterest — pin/create/button (for the API push see the
//                 /api/seller/social route; this is the no-API fallback)
//   * Email     — mailto:
//   * Copy link — clipboard, no network endpoint needed
// Instagram and TikTok publish NO web share-intent endpoint, so they get
// no fake button here — a seller reaches them via copy-link. Inventing a
// dead intent URL would be a stub, so there is none.
// ---------------------------------------------------------------------------

import { SITE_URL } from "@/lib/site-url";

/** The listing's canonical public URL — PDPs resolve at /products/{slug}. */
export function listingPublicUrl(slug: string): string {
  return `${SITE_URL}/products/${slug}`;
}

/** The seller's canonical public storefront URL. */
export function storefrontPublicUrl(sellerSlug: string): string {
  return `${SITE_URL}/seller/${sellerSlug}`;
}

export interface ShareTarget {
  /** Absolute public URL being shared (the listing's PDP). */
  url: string;
  /** The listing's real title. */
  title: string;
  /** The listing's real primary image URL, when it has one. */
  imageUrl?: string | null;
  /** Optional real description text (listing description, when present). */
  description?: string | null;
}

export interface ShareIntent {
  network: "facebook" | "x" | "pinterest" | "email";
  label: string;
  href: string;
}

/** Build every share-intent link for a target from its real fields only. */
export function shareIntents(target: ShareTarget): ShareIntent[] {
  const url = target.url;
  const text = target.title;
  const intents: ShareIntent[] = [
    {
      network: "facebook",
      label: "Share on Facebook",
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    },
    {
      network: "x",
      label: "Share on X",
      href: `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
    },
  ];
  // Pinterest's create-button intent needs the media it will pin; without
  // a real image there is nothing honest to prefill, so it is omitted.
  if (target.imageUrl) {
    const desc = target.description?.trim() || text;
    intents.push({
      network: "pinterest",
      label: "Pin on Pinterest",
      href:
        `https://www.pinterest.com/pin/create/button/` +
        `?url=${encodeURIComponent(url)}` +
        `&media=${encodeURIComponent(target.imageUrl)}` +
        `&description=${encodeURIComponent(desc)}`,
    });
  }
  intents.push({
    network: "email",
    label: "Share by email",
    href:
      `mailto:?subject=${encodeURIComponent(text)}` +
      `&body=${encodeURIComponent(`${text}\n${url}`)}`,
  });
  return intents;
}
