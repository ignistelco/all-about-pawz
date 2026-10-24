"use client";

// ---------------------------------------------------------------------------
// All About Pawz — the Tag Manager GATEWAY, CONSENT-GATED (2026-10-22
// owner directive: "It is against the law to allow a customer into a
// site when it's tracking without giving their consent"; gateway setup
// completed 2026-10-24 on the owner's instruction).
//
// The container (GTM-WT35373V) is the delivery gateway for the site's
// Analytics and Advertising technologies — including the advertising
// stack the Advertising Portal stands on. It is NOT server-rendered:
// the container fires EVERY tag configured inside it, including
// third-party pixels that do NOT read Google Consent Mode v2, so it
// loads ONLY within a granted consent state — a saved or live grant
// of Analytics OR Advertising (Cookie & Tracking Policy §3.5/§5.1:
// an Advertising Technology loads only within the consent state the
// User has selected, never by default). Until then: no container, no
// tags, no cookies, no request to Google at all.
//
// The consent state is queued on the dataLayer (consent-boot defaults
// + GoogleAnalytics.tsx updates) BEFORE the container processes its
// first tag, and every later choice is forwarded as a Consent Mode
// update the container's tags read. A withdrawal mid-session stops
// future loads from the next visit; tags already injected in the
// live session receive the denied update and stand down per Consent
// Mode. Note for whoever configures the container: do NOT add a GA4
// configuration tag for G-7EVNS33CKD inside it — GA4 loads directly
// through the same gate in GoogleAnalytics.tsx, and a second config
// would double-count every hit.
// ---------------------------------------------------------------------------

import { useEffect } from "react";
import { readConsentCookie } from "@/lib/consent";
import { gtmContainerScript } from "@/components/consent/google-tags";

const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID || "GTM-WT35373V";

export function GtmContainer() {
  useEffect(() => {
    if (!GTM_ID) return;

    const inject = () => {
      if (document.getElementById("pawz-gtm-container")) return;
      const s = document.createElement("script");
      s.id = "pawz-gtm-container";
      s.async = true;
      s.innerHTML = gtmContainerScript(GTM_ID);
      document.head.appendChild(s);
    };

    // 1. Returning visitor with a saved Analytics or Advertising
    //    grant → container now.
    const saved = readConsentCookie();
    if (saved?.analytics || saved?.advertising) inject();

    // 2. Fresh grant while browsing → container immediately after the
    //    consent update lands on the dataLayer.
    const onConsent = (e: Event) => {
      const cats = (e as CustomEvent).detail ?? readConsentCookie();
      if (cats?.analytics || cats?.advertising) inject();
    };
    window.addEventListener("pawz:consent-changed", onConsent);
    return () => window.removeEventListener("pawz:consent-changed", onConsent);
  }, []);

  return null;
}
