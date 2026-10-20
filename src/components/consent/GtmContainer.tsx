"use client";

// ---------------------------------------------------------------------------
// All About Pawz — GTM container, CONSENT-GATED (2026-10-22 owner directive:
// "It is against the law to allow a customer into a site when it's tracking
// without giving their consent").
//
// The container script (GTM-WT35373V, google-tags.ts — Google's official
// snippet verbatim) is NOT server-rendered into <head> anymore. The container
// fires EVERY tag configured inside it — including third-party pixels like
// Microsoft Clarity that do NOT read Google Consent Mode v2 — so loading it
// pre-consent set tracking cookies (_clck/_clsk) before any choice was made.
//
// It now injects exactly like PostHog and Clarity.tsx: only after the visitor
// granted the Analytics category (via the BLOCKING consent gate restored
// from the original repo). Until then: no container, no tags, no cookies.
// The GA4 gtag.js itself stays in <head> — Google's own consent-mode
// behavior keeps it cookie-less and hit-less while analytics_storage is
// "denied", so Google's install-position contract still holds.
//
// The consent update is queued on the dataLayer (by GoogleAnalytics.tsx /
// consent-boot) BEFORE the container processes its first tag.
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

    // 1. Returning visitor with a saved analytics grant → container now.
    if (readConsentCookie()?.analytics) inject();

    // 2. Fresh grant while browsing → container immediately after the
    //    consent update lands on the dataLayer.
    const onConsent = (e: Event) => {
      const cats = (e as CustomEvent).detail ?? readConsentCookie();
      if (cats?.analytics) inject();
    };
    window.addEventListener("pawz:consent-changed", onConsent);
    return () => window.removeEventListener("pawz:consent-changed", onConsent);
  }, []);

  return null;
}
