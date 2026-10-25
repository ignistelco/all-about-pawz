// ---------------------------------------------------------------------------
// All About Pawz — cookie consent model.
//
// One JSON cookie (`pawz_cookie_consent`) is the single source of truth for
// the visitor's privacy choices. Everything else derives from it:
//   • the Consent Management Center UI (banner + granular dialog)
//   • Google Consent Mode v2 signals (gtag consent update) → GA4 / Google Ads
//   • the gtag.js loader (analytics tag only loads after analytics consent)
//   • the cookie inventory collector pushed to the dataLayer
// ---------------------------------------------------------------------------

export const CONSENT_COOKIE = "pawz_cookie_consent";
export const CONSENT_COOKIE_MAX_AGE = 60 * 60 * 24 * 180; // 180 days
export const CONSENT_VERSION = 2;

/** The three categories shown in the Consent Management Center. */
export type ConsentCategories = {
  /** Strictly Necessary (Cookie & Tracking Policy §3.2) — always
   *  active, cannot be disabled. Field name kept for record compat. */
  essential: true;
  /** Functional (§3.3) — preferences and enhanced features. */
  functional: boolean;
  /** Analytics (§3.4) — Google Analytics 4, PostHog, Microsoft
   *  Clarity. */
  analytics: boolean;
  /** Advertising (§3.5) — cross-context behavioral advertising.
   *  Loads only within the consent state the User has selected;
   *  the Tag Manager gateway and the platform's advertising
   *  technologies stand on this category. */
  advertising: boolean;
};

export type ConsentRecord = ConsentCategories & {
  /** Schema version, so future changes can migrate old records. */
  v: number;
  /** Epoch ms when the choice was saved. */
  ts: number;
  /** Public consent id shown in the UI, e.g. "A4P-8B92-F1C3". */
  cid: string;
  /** CCPA/CPRA "Do Not Sell or Share My Personal Information" opt-out
   *  marker — recorded when the visitor exercised the opt-out link
   *  (footer or banner). Compliance evidence only: the operative state
   *  is advertising=false, which IS the opt-out. Optional; absent in
   *  records saved by ordinary consent choices. */
  dns?: boolean;
};

export const ESSENTIAL_ONLY: ConsentCategories = {
  essential: true,
  functional: false,
  analytics: false,
  advertising: false,
};

/** The state recorded by the "Do Not Sell or Share My Personal Information"
 *  opt-out: essential only, advertising denied — no sale/share of
 *  cross-context behavioral identifiers. */
export const OPT_OUT_DNSH: ConsentCategories = { ...ESSENTIAL_ONLY };

export const ALL_GRANTED: ConsentCategories = {
  essential: true,
  functional: true,
  analytics: true,
  advertising: true,
};

/** Defaults the Consent Management Center opens with (from the design mock). */
export const CUSTOMIZE_DEFAULTS: ConsentCategories = {
  essential: true,
  functional: true,
  analytics: false,
  advertising: false,
};

// ---------------------------------------------------------------------------
// Cookie codec — stored URL-encoded so it survives `document.cookie` intact.
// ---------------------------------------------------------------------------

export function encodeConsentCookie(c: ConsentRecord): string {
  return encodeURIComponent(JSON.stringify(c));
}

export function decodeConsentCookie(raw: string): ConsentRecord | null {
  try {
    const parsed = JSON.parse(decodeURIComponent(raw)) as Partial<ConsentRecord>;
    if (typeof parsed.functional !== "boolean" || typeof parsed.analytics !== "boolean") return null;
    return {
      v: typeof parsed.v === "number" ? parsed.v : CONSENT_VERSION,
      essential: true,
      functional: parsed.functional,
      analytics: parsed.analytics,
      // v1 records predate the Advertising category — they carry no
      // grant, so the honest migration is false, never an upgrade.
      advertising: typeof parsed.advertising === "boolean" ? parsed.advertising : false,
      ts: typeof parsed.ts === "number" ? parsed.ts : Date.now(),
      cid: typeof parsed.cid === "string" ? parsed.cid : makeConsentId(),
      dns: parsed.dns === true,
    };
  } catch {
    return null;
  }
}

export function readConsentCookie(): ConsentRecord | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${CONSENT_COOKIE}=([^;]*)`));
  if (m) {
    const rec = decodeConsentCookie(m[1]);
    if (rec) return rec;
  }
  // Fallback: localStorage mirror (written alongside the cookie on every
  // choice — survives cookie clears and is readable pre-paint by the boot
  // script). Cookie remains the server-readable source of truth.
  try {
    const raw = window.localStorage.getItem(CONSENT_COOKIE);
    if (raw) return decodeConsentCookie(raw);
  } catch {
    /* storage unavailable — ignore */
  }
  return null;
}

/** Mirror the consent record to localStorage (best-effort, client only). */
export function writeConsentLocalStorage(record: ConsentRecord): void {
  try {
    window.localStorage.setItem(CONSENT_COOKIE, encodeConsentCookie(record));
  } catch {
    /* storage unavailable (private mode) — cookie is the source of truth */
  }
}

export function makeConsentId(): string {
  const hex = (n: number) =>
    Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("").toUpperCase();
  return `A4P-${hex(4)}-${hex(4)}`;
}

// ---------------------------------------------------------------------------
// Google Consent Mode v2 mapping.
//
// This is the exact signal dictionary GA4 / Google Ads read out of the box —
// pushing this via `gtag('consent', 'update', …)` is what makes the visitor's
// choice show up in the Google console (GA4 Realtime / DebugView, Google Ads
// consent reporting, and Cookie/Tag coverage in Tag Assistant).
//
// The Advertising category (§3.5) drives the ad_* signals: granted only
// when the visitor has granted Advertising, denied in every other state
// — an Advertising Technology loads only within the consent state the
// User has selected.
// ---------------------------------------------------------------------------

export type ConsentModeState = {
  ad_storage: "granted" | "denied";
  ad_user_data: "granted" | "denied";
  ad_personalization: "granted" | "denied";
  analytics_storage: "granted" | "denied";
  functionality_storage: "granted" | "denied";
  personalization_storage: "granted" | "denied";
  security_storage: "granted" | "denied";
};

export function toConsentMode(c: ConsentCategories): ConsentModeState {
  const b = (x: boolean): "granted" | "denied" => (x ? "granted" : "denied");
  return {
    ad_storage: b(c.advertising),
    ad_user_data: b(c.advertising),
    ad_personalization: b(c.advertising),
    analytics_storage: b(c.analytics),
    functionality_storage: b(c.functional),
    personalization_storage: b(c.functional),
    security_storage: "granted",
  };
}
