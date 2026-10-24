"use client";

// ---------------------------------------------------------------------------
// All About Pawz — Consent Mode v2 forwarder, cookie collector + GA4
// page_view dispatcher.
//
// The GA4 Google tag (G-7EVNS33CKD) is NOT installed statically. This
// component is its loader, and the loader is gated: gtag.js is injected
// only when a granted analytics state exists — a saved choice restored
// by consent-boot.ts, or a live grant in the banner (owner ruling
// 2026-10-24; the site's Cookie & Tracking Policy §5.1 commits to the
// same: an Analytics Technology shall not load until the User has
// affirmatively consented). Before that decision there is no request
// to Google at all — no script, no hit, no cookieless ping. The GTM
// container (GTM-WT35373V) stays removed entirely.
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
//      component is the single source of page_view hits: one is sent the
//      moment analytics consent is granted (returning visitors: right
//      after restore) and one on every app-router navigation while
//      granted. Never doubled.
//
//      OWNER RULING (2026-10-23, privacy posture): NOTHING fires before
//      the visitor accepts or rejects — no cookies, no hits, no
//      cookieless pings. Analytics is non-essential; a ping still hands
//      Google the visitor's IP address, which California treats as
//      personal information (CPRA exposure is per violation). The
//      grant-gated dispatch below IS the design — do not "restore"
//      standard advanced Consent Mode pings here.
//
//      THE ACTUAL OUTAGE was separate: this file read the measurement
//      ID from the env var with NO fallback while Vercel never had the
//      var set, so the dispatcher returned early for EVERY visitor —
//      granted ones included — and GA4 recorded zero page views in
//      production. The ID now falls back exactly as the root layout's
//      does (G-7EVNS33CKD).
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
import { runGa4Config } from "@/components/consent/google-tags";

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
      advertising: cats.advertising,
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
  /** True once gtag.js has been injected (the tag loads at most once). */
  const tagLoaded = useRef(false);

  /**
   * THE GATE: inject gtag.js + run its config. Called only from a
   * granted analytics state (saved choice at mount, or live grant).
   * The config commands queue behind the boot script's Consent Mode
   * defaults in the dataLayer, so when the tag attaches it boots with
   * the visitor's real consent state already in place.
   */
  const loadTag = () => {
    if (tagLoaded.current || !GA4_ID) return;
    tagLoaded.current = true;
    const s = document.createElement("script");
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${GA4_ID}`;
    document.head.appendChild(s);
    runGa4Config(GA4_ID);
  };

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
        advertising: initial.advertising === true,
      };
      applyConsent(cats, "restore");
      // Collect inventory once per session even when consent is unchanged.
      pushCookieInventory(cats, "page_load");
      analyticsOn.current = initial.analytics;
      // Returning visitor with analytics granted — their saved choice
      // IS the affirmative consent the gate requires: load the tag and
      // send this view's page_view now.
      if (initial.analytics) {
        loadTag();
        sendPageView(window.location.pathname);
      }
    }
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<ConsentCategories>).detail;
      if (!detail) return;
      applyConsent(detail, "user_choice");
      if (detail.analytics && !analyticsOn.current) {
        // First grant of this visit — the decision the gate waits for.
        // Load the tag and send the current page immediately so GA4
        // Realtime lights up on opt-in.
        loadTag();
        sendPageView(window.location.pathname);
      }
      analyticsOn.current = detail.analytics;
    };
    window.addEventListener("pawz:consent-changed", onChange);
    return () => window.removeEventListener("pawz:consent-changed", onChange);
  }, []);

  // SPA page_view hits for app-router navigation (GA4 only receives them
  // while analytics consent is granted; send_page_view is false in the
  // loader's config, so these are the only page_view hits — never doubled). Portal
  // paths are NEVER tracked: they are internal tools, not marketing pages.
  useEffect(() => {
    if (isPortalPath(pathname)) return;
    if (lastPath.current === pathname) return;

    // Landing view was a portal page — the boot script skips the consent
    // restore there so no tag ever fires on a portal. Entering the public
    // site re-applies the visitor's saved choice: the dispatch below runs
    // the consent-changed listener above (applyConsent + the first
    // page_view) synchronously and wakes PostHog / Clarity as well.
    if (!analyticsOn.current && !window.__pawzConsent) {
      const prior = readConsentCookie();
      if (prior) {
        const cats: ConsentCategories = {
          essential: true,
          functional: prior.functional,
          analytics: prior.analytics,
          advertising: prior.advertising,
        };
        window.__pawzConsent = cats;
        window.dispatchEvent(new CustomEvent("pawz:consent-changed", { detail: cats }));
      }
    }

    // The listener above may have just sent this view's page_view.
    if (lastPath.current === pathname) return;
    if (!GA4_ID) return;
    if (!analyticsOn.current) {
      // Not granted yet — remember the path so the grant handler above
      // sends exactly one page_view for the current view.
      lastPath.current = pathname;
      return;
    }
    sendPageView(pathname);
  }, [pathname]);

  return null;
}
