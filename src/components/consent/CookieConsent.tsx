"use client";

// ---------------------------------------------------------------------------
// All About Pawz — Cookie Notice (Jaizon's cookie-notice.html design,
// 2026-10-21). His bottom-bar panel — Customize (granular toggles
// inline) / Strictly Necessary Only / Accept All — presented with the system's
// BLOCKING behavior intact: while no choice is stored, the page behind
// is grayed out and body scroll is LOCKED (the page freezes) until the
// visitor chooses. There is no dismiss-without-choosing: no close
// button, no backdrop-click, no Escape. Until a choice exists, only
// strictly necessary cookies run — Consent Mode v2 defaults deny
// everything optional, so GA4 / PostHog / Clarity stay cookie-less and
// hit-less (the gating lives in consent-boot + the analytics loaders;
// this component's save path feeds it via pawz:consent-changed).
//
// The PERSISTENCE is unchanged: one `pawz_cookie_consent` cookie mirrored
// to localStorage via src/lib/consent.ts, dispatched on window as
// `pawz:consent-changed` for the Consent Mode v2 loaders. The language
// of this interface is the Cookie & Tracking Policy's (Article 3):
// Strictly Necessary (§3.2, locked on), Functional (§3.3), Analytics
// (§3.4), Advertising (§3.5) — the policy's names and its
// plain-language-by-function descriptions (§5.4), in the policy's
// order. Advertising is a first-class category because the platform
// runs advertising technologies (the Advertising Portal stands on
// it): it loads only within the consent state the visitor selects.
// The model's internal fields stay essential/functional/analytics/
// advertising, and v1 records migrate with advertising = false.
//
// PORTALS: admin / groomer / customer portals run on strictly-necessary
// cookies only — no banner is rendered there (src/lib/portal-paths.ts).
// Re-openable anytime via the `pawz:open-cookie-preferences` window
// event (footer "Cookie Preferences").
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
function persistConsent(cats: ConsentCategories, preferredId?: string): ConsentRecord {
  const prior = readConsentCookie();
  const record: ConsentRecord = {
    ...cats,
    v: CONSENT_VERSION,
    ts: Date.now(),
    cid: prior?.cid ?? preferredId ?? makeConsentId(),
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

  // Footer / any external "Cookie Preferences" control.
  useEffect(() => {
    const open = () => {
      const p = readConsentCookie();
      setAnalytics(p ? p.analytics : CUSTOMIZE_DEFAULTS.analytics);
      setPersonalization(p ? p.functional : CUSTOMIZE_DEFAULTS.functional);
      setAdvertising(p ? p.advertising : CUSTOMIZE_DEFAULTS.advertising);
      setSettingsOpen(true);
      setReopened(true);
    };
    window.addEventListener("pawz:open-cookie-preferences", open);
    return () => window.removeEventListener("pawz:open-cookie-preferences", open);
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
    setTick((t) => t + 1);
  };

  return (
    <>
      {blocking && <div className="pawz-cookie-backdrop" aria-hidden="true" />}
    <div className="pawz-cookie show" role="dialog" aria-labelledby="pawzCookieTitle">
      <div className="pawz-cookie-panel">
        <div>
          <p className="pawz-cookie-eyebrow">Your privacy matters</p>
          <h2 className="pawz-cookie-title" id="pawzCookieTitle">A little help from cookies.</h2>
          <p className="pawz-cookie-text">
            Strictly Necessary technologies keep All About Pawz working — they are
            always active. With your consent, we also use Functional, Analytics,
            and Advertising technologies — to remember your preferences, understand
            how the site is used, and serve and measure advertising. Nothing beyond
            Strictly Necessary loads until you choose.{" "}
            <Link href="/legal">Learn more in our Legal Center.</Link>
          </p>
        </div>

        <div className="pawz-cookie-actions">
          <button type="button" className="pawz-cookie-btn" onClick={() => setSettingsOpen((v) => !v)}>Customize</button>
          <button type="button" className="pawz-cookie-btn" onClick={() => save({ ...ESSENTIAL_ONLY })}>Strictly Necessary Only</button>
          <button type="button" className="pawz-cookie-btn primary" onClick={() => save({ ...ALL_GRANTED })}>Accept All</button>
        </div>

        <div className={`pawz-cookie-settings${settingsOpen ? " open" : ""}`}>
          <div className="pawz-cookie-choices">
            <div className="pawz-cookie-choice">
              <span className="pawz-cookie-toggle on" aria-hidden="true" />
              <strong>Strictly Necessary</strong>
              <small>Required for the basic operation of the site: authentication, session security, load balancing, shopping cart and checkout, fraud prevention, and recording your consent choices. Always active — the site cannot run without these, and no consent is required.</small>
            </div>
            <div className="pawz-cookie-choice">
              <button type="button" aria-label="Toggle functional technologies" className={`pawz-cookie-toggle${personalization ? " on" : ""}`} onClick={() => setPersonalization((v) => !v)} />
              <strong>Functional</strong>
              <small>Remembers your preferences and provides enhanced features: language, currency, regional settings, recently viewed items, and interface state. First-party only — never used for advertising profiles.</small>
            </div>
            <div className="pawz-cookie-choice">
              <button type="button" aria-label="Toggle analytics technologies" className={`pawz-cookie-toggle${analytics ? " on" : ""}`} onClick={() => setAnalytics((v) => !v)} />
              <strong>Analytics</strong>
              <small>Collects aggregated usage data so we can measure site performance, diagnose technical failures, and improve the platform. Used only for our internal measurement.</small>
            </div>
            <div className="pawz-cookie-choice">
              <button type="button" aria-label="Toggle advertising technologies" className={`pawz-cookie-toggle${advertising ? " on" : ""}`} onClick={() => setAdvertising((v) => !v)} />
              <strong>Advertising</strong>
              <small>Used for cross-context behavioral advertising: identifiers that follow behavior across sites to serve targeted advertisements and measure advertising performance. Loads only within the consent state you select.</small>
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
