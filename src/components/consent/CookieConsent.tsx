"use client";

// ---------------------------------------------------------------------------
// All About Pawz — Cookie Notice (Jaizon's cookie-notice.html design,
// 2026-10-21; copy rebuilt 2026-10-25 per owner directive to lead with the
// ESSENTIAL / NON-ESSENTIAL distinction and surface the four GDPR consent
// principles, plus the CCPA "Do Not Sell or Share My Personal Information"
// opt-out). Bottom-bar panel — Customize (granular toggles inline) /
// Essential Only / Accept All — presented with the system's BLOCKING
// behavior intact: while no choice is stored, the page behind is grayed
// out and body scroll is LOCKED (the page freezes) until the visitor
// chooses. There is no dismiss-without-choosing: no close button, no
// backdrop-click, no Escape. Until a choice exists, only essential
// cookies run — Consent Mode v2 defaults deny everything optional, so
// GA4 / PostHog / Clarity stay cookie-less and hit-less (the gating lives
// in consent-boot + the analytics loaders; this component's save path
// feeds it via pawz:consent-changed).
//
// THE COPY MODEL (owner directive, 2026-10-25):
//   • Essential (necessary) cookies — session, security, and
//     load-balancing — handle minimal data processing and are often
//     exempt from strict consent requirements under the GDPR and similar
//     laws. Always active; no toggle.
//   • Non-essential cookies collect additional information that enhances
//     functionality, analytics, or marketing. They are not necessary for
//     the site to operate, but help optimise performance and user
//     engagement. Each category is consented to SEPARATELY (granular).
//   • The four principles are stated on the banner: consent must be
//     freely given, informed, specific and granular, and revocable —
//     withdrawn as easily as it was given, any time, via this
//     banner's Customize panel or the Opt-Out Center (/opt-out).
//   • CCPA/CPRA: the "Do Not Sell or Share My Personal Information" link
//     records the opt-out (advertising denied; `dns` marker on the
//     consent record) and is ALSO permanently available in the
//     banner's Customize panel and the Opt-Out Center — never only
//     at first visit, and no longer in the footer (owner placement
//     2026-10-25: banner + hub are the homes).
//
// The PERSISTENCE is unchanged: one `pawz_cookie_consent` cookie mirrored
// to localStorage via src/lib/consent.ts, dispatched on window as
// `pawz:consent-changed` for the Consent Mode v2 loaders. Advertising is
// a first-class category because the platform runs advertising
// technologies (the Advertising Portal stands on it): it loads only
// within the consent state the visitor selects. The model's internal
// fields stay essential/functional/analytics/advertising, and v1
// records migrate with advertising = false.
//
// PORTALS: admin / groomer / customer portals run on essential
// cookies only — no banner is rendered there (src/lib/portal-paths.ts).
// Re-openable anytime via the `pawz:open-cookie-preferences` window
// event and via the `pawz:cookie-opt-out` event (dispatched by the
// Opt-Out Center card); the opt-out records immediately and opens
// this panel to confirm.
// ---------------------------------------------------------------------------

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { isPortalPath } from "@/lib/portal-paths";
import {
  ALL_GRANTED,
  CONSENT_COOKIE,
  CONSENT_COOKIE_MAX_AGE,
  CONSENT_VERSION,
  CUSTOMIZE_DEFAULTS,
  ESSENTIAL_ONLY,
  encodeConsentCookie,
  makeConsentId,
  readConsentCookie,
  writeConsentLocalStorage,
  type ConsentCategories,
  type ConsentRecord,
} from "@/lib/consent";
import "./cookie-notice.css";

/** Persist a choice, notify listeners, return the stored record. */
function persistConsent(
  cats: ConsentCategories,
  preferredId?: string,
  opts?: { dns?: boolean },
): ConsentRecord {
  const prior = readConsentCookie();
  const record: ConsentRecord = {
    ...cats,
    v: CONSENT_VERSION,
    ts: Date.now(),
    cid: prior?.cid ?? preferredId ?? makeConsentId(),
    ...(opts?.dns ? { dns: true } : {}),
  };
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie =
    [
      `${CONSENT_COOKIE}=${encodeConsentCookie(record)}`,
      `max-age=${CONSENT_COOKIE_MAX_AGE}`,
      "path=/",
      "SameSite=Lax",
    ].join("; ") + secure;
  writeConsentLocalStorage(record);
  (window as unknown as { __pawzConsent?: ConsentCategories }).__pawzConsent = {
    essential: true,
    functional: cats.functional,
    analytics: cats.analytics,
    advertising: cats.advertising,
  };
  window.dispatchEvent(new CustomEvent("pawz:consent-changed", { detail: cats }));
  return record;
}

export function CookieConsent() {
  const pathname = usePathname();
  const emptySubscribe = () => () => {};
  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const [, setTick] = useState(0);
  const [reopened, setReopened] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [analytics, setAnalytics] = useState(CUSTOMIZE_DEFAULTS.analytics);
  const [personalization, setPersonalization] = useState(CUSTOMIZE_DEFAULTS.functional);
  const [advertising, setAdvertising] = useState(CUSTOMIZE_DEFAULTS.advertising);
  // Set when the visitor arrives here through the "Do Not Sell or Share"
  // opt-out (banner link or Opt-Out Center card) — surfaces the confirmation.
  const [optOutNotice, setOptOutNotice] = useState(false);

  // Footer / any external controls.
  useEffect(() => {
    const open = () => {
      const p = readConsentCookie();
      setAnalytics(p ? p.analytics : CUSTOMIZE_DEFAULTS.analytics);
      setPersonalization(p ? p.functional : CUSTOMIZE_DEFAULTS.functional);
      setAdvertising(p ? p.advertising : CUSTOMIZE_DEFAULTS.advertising);
      setOptOutNotice(false);
      setSettingsOpen(true);
      setReopened(true);
    };
    // CCPA/CPRA opt-out — the banner / hub control must honor the
    // request immediately (no dark patterns): record essential-only with the
    // dns marker, then open the panel so the visitor sees it worked.
    const optOut = () => {
      const p = readConsentCookie();
      setAnalytics(false);
      setPersonalization(false);
      setAdvertising(false);
      persistConsent({ ...ESSENTIAL_ONLY }, undefined, { dns: true });
      setOptOutNotice(true);
      setSettingsOpen(true);
      setReopened(true);
      if (p) setTick((t) => t + 1);
    };
    window.addEventListener("pawz:open-cookie-preferences", open);
    window.addEventListener("pawz:cookie-opt-out", optOut);
    return () => {
      window.removeEventListener("pawz:open-cookie-preferences", open);
      window.removeEventListener("pawz:cookie-opt-out", optOut);
    };
  }, []);

  const hasChoice = hydrated ? !!readConsentCookie() : false;
  // BLOCKING gate: while no choice is stored, freeze the page — lock
  // scroll on both the document element and body; restored the moment a
  // choice is saved (or on unmount).
  const blocking = hydrated && !isPortalPath(pathname) && !hasChoice;
  useEffect(() => {
    if (!blocking) return;
    const doc = document.documentElement;
    const body = document.body;
    const prevDoc = doc.style.overflow;
    const prevBody = body.style.overflow;
    doc.style.overflow = "hidden";
    body.style.overflow = "hidden";
    return () => {
      doc.style.overflow = prevDoc;
      body.style.overflow = prevBody;
    };
  }, [blocking]);

  if (!hydrated || isPortalPath(pathname)) return null;
  if (hasChoice && !reopened) return null;

  const save = (cats: ConsentCategories) => {
    persistConsent(cats);
    setReopened(false);
    setSettingsOpen(false);
    setOptOutNotice(false);
    setTick((t) => t + 1);
  };

  // Immediate DNSMPI opt-out, shared by the banner link and the
  // Customize-panel control: essential-only + dns marker, panel stays
  // open on the confirmation (unlike save(), which closes + clears it).
  // This is the banner-attached home of "Do Not Sell or Share" — the
  // control lives here, not in the footer (owner placement 2026-10-25).
  const doNotSell = () => {
    persistConsent({ ...ESSENTIAL_ONLY }, undefined, { dns: true });
    setAnalytics(false);
    setPersonalization(false);
    setAdvertising(false);
    setOptOutNotice(true);
    setSettingsOpen(true);
    setTick((t) => t + 1);
  };

  return (
    <>
      {blocking && <div className="pawz-cookie-backdrop" aria-hidden="true" />}
    <div className="pawz-cookie show" role="dialog" aria-labelledby="pawzCookieTitle" aria-describedby="pawzCookieText">
      <div className="pawz-cookie-panel">
        <div>
          <p className="pawz-cookie-eyebrow">Your privacy matters</p>
          <h2 className="pawz-cookie-title" id="pawzCookieTitle">A little help from cookies.</h2>
          <p className="pawz-cookie-text" id="pawzCookieText">
            Essential cookies — sessions, security, load balancing — keep All About
            Pawz working and are always active. Non-essential cookies (preferences,
            analytics, marketing) load only with your consent: freely given, informed,
            granular, and revocable anytime from the Opt-Out Center.
          </p>
          <p className="pawz-cookie-links">
            <Link href="/docs/legal">Cookie &amp; Tracking Policy</Link>
            <span aria-hidden="true"> · </span>
            <button
              type="button"
              className="pawz-cookie-textlink"
              onClick={doNotSell}
            >
              Do Not Sell or Share My Personal Information
            </button>
          </p>
        </div>

        <div className="pawz-cookie-actions">
          <button type="button" className="pawz-cookie-btn" onClick={() => setSettingsOpen((v) => !v)}>Customize</button>
          <button type="button" className="pawz-cookie-btn" onClick={() => save({ ...ESSENTIAL_ONLY })}>Essential Only</button>
          <button type="button" className="pawz-cookie-btn primary" onClick={() => save({ ...ALL_GRANTED })}>Accept All</button>
        </div>

        {optOutNotice && (
          <p className="pawz-cookie-notice" role="status">
            Opt-out recorded — advertising and cross-context sharing are off, and only
            essential cookies will run. You can change this anytime below or from the
            Opt-Out Center.
          </p>
        )}

        <div className={`pawz-cookie-settings${settingsOpen ? " open" : ""}`}>
          {/* ESSENTIAL — no toggle, by law and by design. */}
          <div className="pawz-cookie-grouplabel">Essential (necessary) cookies — always active</div>
          <div className="pawz-cookie-choice essential">
            <span className="pawz-cookie-toggle on" aria-hidden="true" />
            <strong>Essential</strong>
            <small>
              <strong>Session cookies</strong> maintain user sessions and authentication
              during browsing. <strong>Security cookies</strong> protect against
              fraudulent activity or unauthorised access. <strong>Load-balancing
              cookies</strong> ensure website stability and performance. They handle
              minimal data processing and are often exempt from strict consent
              requirements under the GDPR and similar laws. The site cannot run without
              these — no consent is asked, and none is needed.
            </small>
          </div>

          {/* NON-ESSENTIAL — each category consented to separately. */}
          <div className="pawz-cookie-grouplabel">Non-essential cookies — your choice, category by category</div>
          <div className="pawz-cookie-choices">
            <div className="pawz-cookie-choice">
              <button type="button" role="switch" aria-checked={personalization} aria-label="Toggle functional cookies" className={`pawz-cookie-toggle${personalization ? " on" : ""}`} onClick={() => setPersonalization((v) => !v)} />
              <strong>Functional</strong>
              <small>Remembers your preferences and provides enhanced features: language, currency, regional settings, recently viewed items, and interface state. First-party only — never used for advertising profiles.</small>
            </div>
            <div className="pawz-cookie-choice">
              <button type="button" role="switch" aria-checked={analytics} aria-label="Toggle analytics cookies" className={`pawz-cookie-toggle${analytics ? " on" : ""}`} onClick={() => setAnalytics((v) => !v)} />
              <strong>Analytics</strong>
              <small>Collects aggregated usage data so we can measure site performance, diagnose technical failures, and improve the platform. Used only for our internal measurement.</small>
            </div>
            <div className="pawz-cookie-choice">
              <button type="button" role="switch" aria-checked={advertising} aria-label="Toggle advertising cookies" className={`pawz-cookie-toggle${advertising ? " on" : ""}`} onClick={() => setAdvertising((v) => !v)} />
              <strong>Advertising</strong>
              <small>Used for cross-context behavioral advertising: identifiers that follow behavior across sites to serve targeted advertisements and measure advertising performance. Enabling this is how sale/sharing happens under CCPA — leave it off to keep your data out of ad profiles, or use the Do Not Sell or Share link anytime.</small>
            </div>
          </div>
          <div className="pawz-cookie-dnsmpi">
            <button
              type="button"
              className="pawz-cookie-btn"
              onClick={doNotSell}
              aria-label="Do Not Sell or Share My Personal Information"
            >
              Do Not Sell or Share My Personal Information
            </button>
            <small>
              Records the opt-out immediately: advertising and cross-context sharing
              off, essential cookies only. You can change this anytime from the
              Opt-Out Center.
            </small>
          </div>
          <div className="pawz-cookie-save">
            <p className="pawz-cookie-principles">Freely given · Informed · Specific &amp; granular · Revocable anytime</p>
            <button
              type="button"
              className="pawz-cookie-btn primary"
              onClick={() => save({ essential: true, functional: personalization, analytics, advertising })}
            >
              Save Preferences
            </button>
          </div>
        </div>
      </div>
    </div>
    </>
  );
}
