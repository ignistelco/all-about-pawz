"use client";

// ---------------------------------------------------------------------------
// All About Pawz: Cookie Notice (Jaizon's cookie-notice.html design,
// 2026-10-21; copy rewritten 2026-10-25 in plain words: essential
// cookies always on, optional cookies by choice, one Do Not Sell link
// at the top). Bottom-bar panel: Customize (granular toggles inline) /
// Essential Only / Accept All: presented with the system's BLOCKING
// behavior intact: while no choice is stored, the page behind is grayed
// out and body scroll is LOCKED (the page freezes) until the visitor
// chooses. There is no dismiss-without-choosing: no close button, no
// backdrop-click, no Escape. Until a choice exists, only essential
// cookies run: Consent Mode v2 defaults deny everything optional, so
// GA4 / PostHog / Clarity stay cookie-less and hit-less (the gating lives
// in consent-boot + the analytics loaders; this component's save path
// feeds it via pawz:consent-changed).
//
// THE COPY MODEL (owner directive, 2026-10-25):
//   • Essential cookies keep the site working. Always on; no toggle.
//   • Optional cookies (Functional, Analytics, Advertising) run only
//     if the visitor says yes, and can be changed anytime.
//   • CCPA/CPRA: the "Do Not Sell or Share My Personal Information" link
//     goes to the dedicated page (/opt-out/do-not-sell); the page flow
//     records the opt-out legally. Two surfaces, never conflated (owner
//     principle 2026-10-25): the footer DNSMPI control is a LINK TO
//     A PAGE (/opt-out#do-not-sell), never a popup modal; the cookie
//     modal belongs to this banner only and is never popped from the
//     footer. The Do Not Sell reference here links to that page.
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
// cookies only: no banner is rendered there (src/lib/portal-paths.ts).
// Re-openable anytime via the `pawz:open-cookie-preferences` window
// event: including from the Do Not Sell page itself (page → banner
// panel is allowed; footer → modal is not).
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
  // opt-out (banner link or Opt-Out Center card): surfaces the confirmation.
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
    // CCPA/CPRA opt-out: the banner / hub control must honor the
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
  // BLOCKING gate: while no choice is stored, freeze the page: lock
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

  // DNSMPI reference (owner principle 2026-10-25, superseding the
  // banner-attached in-modal opt-out): the Do Not Sell reference in
  // this banner is a LINK to the dedicated opt-out page
  // (/opt-out/do-not-sell), never an in-modal opt-out trigger. The
  // page flow records the opt-out legally; cookie toggles here control
  // cookies only. The banner's own `pawz:cookie-opt-out` listener
  // below is retained but no UI surface dispatches that event anymore.

  return (
    <>
      {blocking && <div className="pawz-cookie-backdrop" aria-hidden="true" />}
    <div className="pawz-cookie show" role="dialog" aria-labelledby="pawzCookieTitle" aria-describedby="pawzCookieText">
      <div className="pawz-cookie-panel">
        <div>
          <p className="pawz-cookie-eyebrow">Your privacy matters</p>
          <h2 className="pawz-cookie-title" id="pawzCookieTitle">A little help from cookies.</h2>
          <p className="pawz-cookie-text" id="pawzCookieText">
            Some cookies keep All About Pawz working. Those are always on. The rest
            only run if you say yes. You can change your mind anytime.
          </p>
          <p className="pawz-cookie-links">
            <Link href="/docs/legal">Cookie &amp; Tracking Policy</Link>
            <span aria-hidden="true"> · </span>
            <Link
              href="/opt-out/do-not-sell"
              className="pawz-cookie-textlink"
            >
              Do Not Sell or Share My Personal Information
            </Link>
          </p>
        </div>

        <div className="pawz-cookie-actions">
          <button type="button" className="pawz-cookie-btn" onClick={() => setSettingsOpen((v) => !v)}>Customize</button>
          <button type="button" className="pawz-cookie-btn" onClick={() => save({ ...ESSENTIAL_ONLY })}>Essential Only</button>
          <button type="button" className="pawz-cookie-btn primary" onClick={() => save({ ...ALL_GRANTED })}>Accept All</button>
        </div>

        {optOutNotice && (
          <p className="pawz-cookie-notice" role="status">
            Opt-out recorded. Advertising and cross-context sharing are off, and only
            essential cookies will run. You can change this anytime below or from the
            Opt-Out Center.
          </p>
        )}

        <div className={`pawz-cookie-settings${settingsOpen ? " open" : ""}`}>
          {/* ESSENTIAL: no toggle, by law and by design. */}
          <div className="pawz-cookie-grouplabel">Essential cookies. Always on.</div>
          <div className="pawz-cookie-choice essential">
            <span className="pawz-cookie-toggle on" aria-hidden="true" />
            <strong>Essential</strong>
            <small>
              These keep you signed in, keep the site secure, and keep it running.
              The site does not work without them.
            </small>
          </div>

          {/* NON-ESSENTIAL: each category consented to separately. */}
          <div className="pawz-cookie-grouplabel">Optional cookies. Your choice.</div>
          <div className="pawz-cookie-choices">
            <div className="pawz-cookie-choice">
              <button type="button" role="switch" aria-checked={personalization} aria-label="Toggle functional cookies" className={`pawz-cookie-toggle${personalization ? " on" : ""}`} onClick={() => setPersonalization((v) => !v)} />
              <strong>Functional</strong>
              <small>Remembers your settings, like language and currency, and what you recently looked at. Only used on this site, never for ads.</small>
            </div>
            <div className="pawz-cookie-choice">
              <button type="button" role="switch" aria-checked={analytics} aria-label="Toggle analytics cookies" className={`pawz-cookie-toggle${analytics ? " on" : ""}`} onClick={() => setAnalytics((v) => !v)} />
              <strong>Analytics</strong>
              <small>Tells us how the site is doing, overall, so we can fix problems and make it better. Only used for our own measurement.</small>
            </div>
            <div className="pawz-cookie-choice">
              <button type="button" role="switch" aria-checked={advertising} aria-label="Toggle advertising cookies" className={`pawz-cookie-toggle${advertising ? " on" : ""}`} onClick={() => setAdvertising((v) => !v)} />
              <strong>Advertising</strong>
              <small>Used to show you ads on other sites based on what you do here. Leave it off and your data stays out of ad profiles.</small>
            </div>
          </div>
          <div className="pawz-cookie-save">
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
