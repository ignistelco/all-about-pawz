"use client";

// ---------------------------------------------------------------------------
// All About Pawz — Cookie Notice (Jaizon's cookie-notice.html design,
// 2026-10-21). His bottom-bar panel — Customize (granular toggles
// inline) / Essential Only / Accept All — presented with the system's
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
// `pawz:consent-changed` for the Consent Mode v2 loaders. Category map:
// his Analytics → analytics; his Personalization → functional (the
// model's "Functional & User Preferences" — preferences remembered
// across visits). Essential is locked on, as before.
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

  // Footer / any external "Cookie Preferences" control.
  useEffect(() => {
    const open = () => {
      const p = readConsentCookie();
      setAnalytics(p ? p.analytics : CUSTOMIZE_DEFAULTS.analytics);
      setPersonalization(p ? p.functional : CUSTOMIZE_DEFAULTS.functional);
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
            We use cookies and similar technologies to keep All About Pawz working,
            understand how the site is used, and improve your experience.{" "}
            <Link href="/legal">Learn more in our Legal Center.</Link>
          </p>
        </div>

        <div className="pawz-cookie-actions">
          <button type="button" className="pawz-cookie-btn" onClick={() => setSettingsOpen((v) => !v)}>Customize</button>
          <button type="button" className="pawz-cookie-btn" onClick={() => save({ ...ESSENTIAL_ONLY })}>Essential Only</button>
          <button type="button" className="pawz-cookie-btn primary" onClick={() => save({ ...ALL_GRANTED })}>Accept All</button>
        </div>

        <div className={`pawz-cookie-settings${settingsOpen ? " open" : ""}`}>
          <div className="pawz-cookie-choices">
            <div className="pawz-cookie-choice">
              <span className="pawz-cookie-toggle on" aria-hidden="true" />
              <strong>Essential</strong>
              <small>Required for security, navigation, accounts, and core site functions.</small>
            </div>
            <div className="pawz-cookie-choice">
              <button type="button" aria-label="Toggle analytics cookies" className={`pawz-cookie-toggle${analytics ? " on" : ""}`} onClick={() => setAnalytics((v) => !v)} />
              <strong>Analytics</strong>
              <small>Helps us understand site usage and improve the experience.</small>
            </div>
            <div className="pawz-cookie-choice">
              <button type="button" aria-label="Toggle personalization cookies" className={`pawz-cookie-toggle${personalization ? " on" : ""}`} onClick={() => setPersonalization((v) => !v)} />
              <strong>Personalization</strong>
              <small>Allows preferences and experiences to be remembered across visits.</small>
            </div>
          </div>
          <div className="pawz-cookie-save">
            <button
              type="button"
              className="pawz-cookie-btn primary"
              onClick={() => save({ essential: true, functional: personalization, analytics })}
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
