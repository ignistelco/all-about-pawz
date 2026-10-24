"use client";

// ---------------------------------------------------------------------------
// All About Pawz — Consent Mode v2 forwarder, cookie collector + GA4
// page_view dispatcher.
//
// The GA4 Google tag (G-7EVNS33CKD) and the GTM container (GTM-WT35373V) are
// installed STATICALLY in <head> by the root layout — Google's official
// install position, right AFTER the Consent Mode v2 defaults that
// consent-boot.ts declares pre-paint. That ordering is Google's documented
// consent-mode pattern: the tags load, but while `analytics_storage` is
// "denied" gtag.js sets no cookies and sends no GA4 analytics hits.
//
// This component is the live bridge for everything that happens AFTER load:
//
//   1. CONSENT MODE v2 — every choice is forwarded with
//      `gtag('consent', 'update', …)`. GA4 / Google Ads read these signals
//      natively; consent states appear in GA4 Admin → Privacy (Consent Mode)
//      reporting and in Google Ads consent reporting.
//
//   2. AUDIT TRAIL — every choice pushes `pawz_consent_update` and the
//      collected (masked) cookie inventory `pawz_cookie_inventory` onto the
//      dataLayer, visible in Google Tag Assistant Preview + GA4 DebugView.
//
//   3. PAGE VIEWS — the head config uses `send_page_view: false`, so this
//      component is the single source of page_view hits: one is dispatched
//      for every PUBLIC view (landing + every app-router navigation), in
//      EVERY consent state. Consent Mode governs what gtag may STORE —
//      while denied, the hit leaves as a cookieless ping (Google's
//      standard behavioral-modeling pattern); once granted, hits are
//      full. Never doubled, and never re-sent on grant (the view was
//      already counted once, as a ping).
//
//      HISTORY (owner decision 2026-10-23): page_views used to be
//      withheld until grant — and this file read the measurement ID
//      from the env var with no fallback while Vercel never had the
//      var set, so the dispatcher returned early for EVERY visitor and
//      GA4 recorded zero page views in production. Withholding is
//      retired; the ID now falls back exactly as the root layout's
//      does. The salon's OWN funnel beacon (trackPageViewBeacon)
//      keeps its grant-only rule — that is a first-party pipeline,
//      separate from GA4.
//
//   4. PORTALS — the admin / groomer / customer portals are internal tools:
//      no page_view is ever sent for a portal path, and a landing on a portal
//      (where the boot script deliberately skips the consent restore) is
//      recovered the moment the visitor enters the public site — their saved
//      choice is re-applied and PostHog / Clarity hydrate as on a direct
//      public visit.
// ---------------------------------------------------------------------------

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { toConsentMode, readConsentCookie, type ConsentCategories } from "@/lib/consent";
import { isPortalPath } from "@/lib/portal-paths";
import { trackPageViewBeacon } from "@/lib/analytics";

declare global {
  interface Window {
    dataLayer?: unknown[];
    __pawzGtag?: (...args: unknown[]) => void;
    __pawzConsent?: ConsentCategories | null;
  }
}

const GA4_ID = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID || "G-7EVNS33CKD";

/** Cookie names whose VALUES must never leave the browser. */
const SENSITIVE_COOKIE = /session|csrf|oauth|token|secret|nonce|__host/i;

type CollectedCookie = { name: string; value: string };

/** Parse `document.cookie` into name/value pairs with sensitive masking. */
function collectCookies(): CollectedCookie[] {
  return document.cookie
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const eq = part.indexOf("=");
      const name = eq === -1 ? part : part.slice(0, eq);
      const value = eq === -1 ? "" : part.slice(eq + 1);
      return {
        name,
        value: SENSITIVE_COOKIE.test(name) ? `<redacted ${value.length} chars>` : value,
      };
    });
}

/** Push the collected cookies + consent state where the Google console reads. */
function pushCookieInventory(cats: ConsentCategories, trigger: string) {
  const cookies = collectCookies();
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: "pawz_cookie_inventory",
    pawz_trigger: trigger,
    consent: {
      essential: true,
      functional: cats.functional,
      analytics: cats.analytics,
    },
    cookie_count: cookies.length,
    cookie_names: cookies.map((c) => c.name),
    cookies,
  });
}

/** Apply a consent decision everywhere Google looks for it. */
function applyConsent(cats: ConsentCategories, trigger: string) {
  // 1. Google Consent Mode v2 — the signal GA4 / Google Ads read natively.
  window.__pawzGtag?.("consent", "update", toConsentMode(cats));

  // 2. Audit trail on the dataLayer (Tag Assistant / DebugView).
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: "pawz_consent_update",
    pawz_trigger: trigger,
    ...toConsentMode(cats),
  });

  // 3. Collect the browser's cookies and hand them to the dataLayer.
  pushCookieInventory(cats, trigger);
}

export function GoogleAnalytics() {
  const pathname = usePathname();
  /** Current path the last page_view was sent for (dedupe). */
  const lastPath = useRef<string | null>(null);
  /** Live analytics-consent flag for the SPA page_view effect. */
  const analyticsOn = useRef(false);

  const sendPageView = (path: string) => {
    lastPath.current = path;
    window.__pawzGtag?.("event", "page_view", {
      page_path: path,
      page_title: document.title,
    });
    // The salon's OWN funnel (crm_funnel_events.website_visit) reads the
    // same single-source page view via the events beacon — GA4's hit
    // goes to Google only and never reaches the own-analytics pipeline.
    // trackPageViewBeacon re-checks consent and beacons only.
    trackPageViewBeacon(path);
  };

  // Initial state (restored by the boot script) + live updates from the UI.
  useEffect(() => {
    const initial = window.__pawzConsent;
    if (initial) {
      const cats: ConsentCategories = {
        essential: true,
        functional: initial.functional,
        analytics: initial.analytics,
      };
      applyConsent(cats, "restore");
      // Collect inventory once per session even when consent is unchanged.
      pushCookieInventory(cats, "page_load");
      analyticsOn.current = initial.analytics;
      // No page_view is sent here: the navigation effect below owns
      // every dispatch (it runs for the landing view too), in every
      // consent state.
    }
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<ConsentCategories>).detail;
      if (!detail) return;
      applyConsent(detail, "user_choice");
      // No catch-up page_view on grant: the current view was already
      // dispatched (as a cookieless ping while denied). Re-sending
      // would double-count the view; the grant upgrades FUTURE hits.
      analyticsOn.current = detail.analytics;
    };
    window.addEventListener("pawz:consent-changed", onChange);
    return () => window.removeEventListener("pawz:consent-changed", onChange);
  }, []);

  // SPA page_view hits for app-router navigation — dispatched for EVERY
  // public view in EVERY consent state (send_page_view is false in the
  // head config, so these are the only page_view hits — never doubled).
  // Consent Mode decides what the hit may store; while denied it leaves
  // as a cookieless ping. Portal paths are NEVER tracked: they are
  // internal tools, not marketing pages.
  useEffect(() => {
    if (isPortalPath(pathname)) return;
    if (lastPath.current === pathname) return;

    // Landing view was a portal page — the boot script skips the consent
    // restore there so no tag ever fires on a portal. Entering the public
    // site re-applies the visitor's saved choice: the dispatch below runs
    // the consent-changed listener above (applyConsent) synchronously and
    // wakes PostHog / Clarity as well.
    if (!analyticsOn.current && !window.__pawzConsent) {
      const prior = readConsentCookie();
      if (prior) {
        const cats: ConsentCategories = {
          essential: true,
          functional: prior.functional,
          analytics: prior.analytics,
        };
        window.__pawzConsent = cats;
        window.dispatchEvent(new CustomEvent("pawz:consent-changed", { detail: cats }));
      }
    }

    if (lastPath.current === pathname) return;
    if (!GA4_ID) return;
    sendPageView(pathname);
  }, [pathname]);

  return null;
}
