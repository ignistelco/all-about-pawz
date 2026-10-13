"use client";

// ---------------------------------------------------------------------------
// All About Pawz — Cookie Consent UI (BLOCKING, CCPA/GDPR compliant).
//
//   • ConsentBanner — BLOCKING full-screen modal shown on load when the
//     visitor has no stored choice: the page is grayed out and body scroll
//     is locked until the visitor picks "Accept All Cookies" or
//     "Essential Only" (or opens Customize and saves a choice there). There
//     is no dismiss-without-choosing: no close button, no backdrop-click,
//     no Escape dismissal. Until a choice is stored, only strictly
//     necessary cookies run (Consent Mode v2 defaults deny everything
//     optional; GA4/PostHog/Clarity stay cookie-less and hit-less).
//   • ConsentCenter — the "Consent Management Center" dialog with three
//     granular categories, locked-essential toggle, key-token metadata rows,
//     jurisdiction bar and Save Custom Choices. Re-openable anytime via the
//     footer ("Cookie Preferences") after a choice exists.
//
// Both share one persistence layer (src/lib/consent.ts): a single
// `pawz_cookie_consent` cookie mirrored to localStorage. Every choice is
// dispatched on `window` as `pawz:consent-changed` so the GoogleAnalytics
// loader can translate it into Google Consent Mode v2 signals.
//
// PORTALS: the admin / groomer / customer portals run on strictly-necessary
// cookies only — no banner, no consent center, no cookie statement is
// rendered there at all (see src/lib/portal-paths.ts).
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Shield, ShieldCheck, Lock, X, SlidersHorizontal, Globe } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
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

// --------------------------------------------------------------------- utils

/** Persist a choice, notify listeners, return the stored record. */
function persistConsent(cats: ConsentCategories, preferredId?: string): ConsentRecord {
  const prior = readConsentCookie();
  const record: ConsentRecord = {
    ...cats,
    v: CONSENT_VERSION,
    ts: Date.now(),
    cid: prior?.cid ?? preferredId ?? makeConsentId(),
  };
  // `Secure` only when actually served over https (local http previews
  // would otherwise silently drop the cookie).
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = [
    `${CONSENT_COOKIE}=${encodeConsentCookie(record)}`,
    `max-age=${CONSENT_COOKIE_MAX_AGE}`,
    "path=/",
    "SameSite=Lax",
  ].join("; ") + secure;
  // Mirror to localStorage: the boot script reads it pre-paint as a fallback
  // when the cookie is unavailable, and the UI re-hydrates from either.
  writeConsentLocalStorage(record);
  // Keep the live window state in sync so consent-gated loaders (PostHog,
  // Clarity, the analytics fan-out) see the new choice immediately — not
  // just after a reload.
  window.__pawzConsent = {
    essential: true,
    functional: cats.functional,
    analytics: cats.analytics,
  };
  // Notify the GA4 / Consent Mode loader (and anything else listening).
  window.dispatchEvent(new CustomEvent("pawz:consent-changed", { detail: cats }));
  return record;
}

// ------------------------------------------------------------------ category

type CategoryDef = {
  n: string;
  title: string;
  badge: "ALWAYS ACTIVE" | "OPTIONAL";
  key: keyof ConsentCategories;
  locked?: boolean;
  description: string;
  meta: { label: string; value: string }[];
};

const CATEGORIES: CategoryDef[] = [
  {
    n: "1",
    title: "Strictly Necessary & Essential",
    badge: "ALWAYS ACTIVE",
    key: "essential",
    locked: true,
    description:
      "These cookies are mandatory for authentication, secure appointment booking, payment gateway tokenization, fraud detection, and keeping your session active. They cannot be turned off.",
    meta: [
      { label: "Key Tokens", value: "session_token · csrf_protect · stripe_id" },
      { label: "Duration", value: "Session to 1 year" },
    ],
  },
  {
    n: "2",
    title: "Functional & User Preferences",
    badge: "OPTIONAL",
    key: "functional",
    description:
      "Enables personalized memory, such as your selected groomer and breed preferences, preferred pet stylist, currency formats, regional store locale defaults, and dark / light interface state.",
    meta: [
      { label: "Key Tokens", value: "pet_profile_prefs · preferred_location" },
      { label: "Duration", value: "6 months" },
    ],
  },
  {
    n: "3",
    title: "Performance & Analytics Cookies",
    badge: "OPTIONAL",
    key: "analytics",
    description:
      "Helps us analyze aggregate visitor interactions, bounce rates, page load metrics, and checkout flow drop-offs to improve server response times and user flow. All data is aggregated and anonymized.",
    meta: [
      { label: "Telemetry Partners", value: "Google Analytics 4 · Google Tag Manager · PostHog · Microsoft Clarity" },
      { label: "Duration", value: "13 months" },
    ],
  },
];

// -------------------------------------------------------------------- banner

function ConsentBanner({
  onAcceptAll,
  onRejectNonEssential,
  onCustomize,
}: {
  onAcceptAll: () => void;
  onRejectNonEssential: () => void;
  onCustomize: () => void;
}) {
  return (
    // BLOCKING consent gate (CCPA/GDPR): full-screen overlay that grays out
    // the page and cannot be dismissed without choosing. There is no close
    // button, no backdrop-click dismissal, and no Escape dismissal — the
    // visitor must pick "Accept All" or "Essential Only" (or open Customize
    // and save a choice there). The root component also locks body scroll
    // while no choice is stored, so nothing behind the modal is reachable.
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cookie consent — please choose to continue"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-[2px] sm:p-6"
    >
      <div className="consent-rise max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-stone-200 bg-stone-950 px-5 py-4">
          <Shield className="h-5 w-5 shrink-0 text-orange-500" strokeWidth={1.8} aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-[0.18em] text-white">
              ALL ABOUT PAWZ &middot; PRIVACY
            </p>
            <p className="mt-0.5 text-[9px] font-bold tracking-[0.14em] text-orange-400/90">
              YOUR CHOICE IS REQUIRED TO CONTINUE
            </p>
          </div>
        </div>

        <div className="px-5 py-6 sm:px-7">
          <h2 className="text-[22px] font-bold leading-tight text-stone-950 sm:text-[24px]">
            We value your privacy
          </h2>
          <p className="mt-2.5 text-[13px] leading-[1.7] text-stone-600">
            Before you browse, tell us how we may use cookies. Essential cookies
            keep sign-in, your cart, booking, and checkout working and are
            always on. Anything beyond that only runs with your permission.
          </p>

          {/* Choice explainer */}
          <ul className="mt-4 space-y-2.5">
            <li className="flex gap-3 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" strokeWidth={2} aria-hidden="true" />
              <p className="text-[12px] leading-[1.6] text-stone-600">
                <span className="font-bold text-stone-950">Accept All</span>
                {" "}&mdash; personalization plus analytics that help us improve
                the shop. Nothing is sold to third parties.
              </p>
            </li>
            <li className="flex gap-3 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-stone-500" strokeWidth={2} aria-hidden="true" />
              <p className="text-[12px] leading-[1.6] text-stone-600">
                <span className="font-bold text-stone-950">Essential Only</span>
                {" "}&mdash; strictly necessary cookies only. No analytics, no
                personalization, no tracking.
              </p>
            </li>
          </ul>

          {/* Actions */}
          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onAcceptAll}
              className="w-full rounded-full bg-orange-600 px-5 py-3.5 text-[13px] font-bold tracking-wide text-white transition-colors hover:bg-orange-700"
            >
              Accept All Cookies
            </button>
            <button
              type="button"
              onClick={onRejectNonEssential}
              className="w-full rounded-full border border-stone-300 bg-white px-5 py-3.5 text-[13px] font-bold tracking-wide text-stone-800 transition-colors hover:border-stone-950"
            >
              Essential Only
            </button>
            <button
              type="button"
              onClick={onCustomize}
              className="mx-auto mt-1 inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-semibold text-stone-500 underline decoration-stone-300 underline-offset-4 hover:text-orange-700"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              Customize Preferences
            </button>
          </div>

          <p className="mt-4 text-center text-[11px] leading-[1.6] text-stone-500">
            You can change your mind anytime from &ldquo;Cookie Preferences&rdquo;
            in the footer. Read our{" "}
            <Link href="/policies/privacy-policy" className="font-semibold text-orange-700 underline decoration-orange-300 underline-offset-2 hover:text-orange-600">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------- center

function ConsentCenter({
  initial,
  consentId,
  onClose,
  onSaved,
}: {
  initial: ConsentCategories;
  consentId: string;
  onClose: () => void;
  onSaved: (cats: ConsentCategories) => void;
}) {
  const [draft, setDraft] = useState<ConsentCategories>(initial);
  const ref = useRef<HTMLDivElement>(null);

  // Esc AND backdrop click close without saving; focus starts inside the dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    ref.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const setCat = (key: keyof ConsentCategories, value: boolean) =>
    setDraft((d) => (key === "essential" ? d : { ...d, [key]: value }));

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-stone-950/60 backdrop-blur-[2px] sm:items-center sm:px-6"
      onClick={onClose}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Cookie and privacy preferences"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="consent-rise flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl outline-none sm:max-h-[88dvh]"
      >
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-stone-200 bg-stone-950 px-4 py-3 sm:px-6">
          <ShieldCheck className="h-5 w-5 shrink-0 text-orange-600" strokeWidth={1.7} aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[10px] font-bold tracking-[0.22em] text-white sm:text-[11px]">
              CONSENT MANAGEMENT CENTER
            </p>
            <p className="mt-0.5 text-[8px] font-bold tracking-[0.18em] text-orange-600/80">
              GDPR &amp; CCPA COMPLIANT
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close cookie preferences"
            className="ml-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-stone-300 text-stone-500 transition-colors hover:border-orange-600 hover:text-orange-600"
          >
            <X className="h-5 w-5" strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="consent-scroll overflow-y-auto">
          <div className="px-5 py-5 sm:px-7 sm:py-6">
            <h2 className="text-[24px] leading-[1.15] text-stone-950 sm:text-[28px]">
              Cookie &amp; Privacy Preferences
            </h2>
            <p className="mt-3 max-w-[62ch] text-[11.5px] leading-[1.75] text-stone-600 sm:text-[12px]">
              We respect your right to privacy. Customize which cookies and tracking technologies
              you permit while using our grooming and boutique services. Essential cookies cannot
              be disabled as they are required for security, appointment reservations, and core
              site functionality.
            </p>
          </div>

          {/* Jurisdiction bar */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-stone-200 bg-stone-50 px-5 py-3 sm:px-7">
            <span className="flex items-center gap-1.5 text-[9.5px] font-bold tracking-[0.14em] text-stone-600">
              <Globe className="h-3.5 w-3.5 text-orange-700" strokeWidth={1.8} aria-hidden="true" />
              JURISDICTION: GLOBAL / EU / US-CA
            </span>
            <Link
              href="/policies/privacy-policy"
              className="text-[9.5px] font-bold tracking-[0.14em] text-orange-700 underline decoration-orange-300 underline-offset-2 hover:text-orange-600"
            >
              READ FULL PRIVACY POLICY →
            </Link>
            <span className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDraft({ ...ESSENTIAL_ONLY })}
                className="border border-ink/25 px-3 py-2 text-[8.5px] font-bold tracking-[0.14em] text-stone-600 transition-colors hover:border-orange-700 hover:text-orange-700"
              >
                REJECT NON-ESSENTIAL
              </button>
              <button
                type="button"
                onClick={() => setDraft({ ...ALL_GRANTED })}
                className="bg-stone-950 px-3 py-2 text-[8.5px] font-bold tracking-[0.14em] text-white transition-colors hover:bg-orange-600"
              >
                ENABLE ALL
              </button>
            </span>
          </div>

          {/* Categories */}
          <div className="divide-y divide-stone-200">
            {CATEGORIES.map((cat) => {
              const checked = draft[cat.key];
              return (
                <section key={cat.key} className="px-5 py-5 sm:px-7">
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] font-bold tracking-[0.2em] text-orange-700">
                      {cat.n}.
                    </span>
                    <h3 className="text-[16px] text-stone-950 sm:text-[18px]">{cat.title}</h3>
                    {cat.badge === "ALWAYS ACTIVE" ? (
                      <span className="ml-1 inline-flex items-center gap-1 border border-orange-600/50 bg-orange-50 px-2 py-0.5 text-[7.5px] font-bold tracking-[0.16em] text-orange-700">
                        <Lock className="h-2.5 w-2.5" strokeWidth={2.2} aria-hidden="true" />
                        ALWAYS ACTIVE
                      </span>
                    ) : (
                      <span className="ml-1 border border-ink/20 px-2 py-0.5 text-[7.5px] font-bold tracking-[0.16em] text-stone-600">
                        OPTIONAL
                      </span>
                    )}
                    <span className="ml-auto">
                      <Switch
                        checked={checked}
                        disabled={cat.locked}
                        onCheckedChange={(v) => setCat(cat.key, v)}
                        aria-label={`${cat.title} cookies`}
                        className="data-[state=checked]:bg-orange-600 data-[state=unchecked]:bg-stone-300 h-5 w-9 disabled:opacity-100"
                      />
                    </span>
                  </div>
                  <p className="mt-2.5 max-w-[64ch] text-[11px] leading-[1.7] text-stone-600">
                    {cat.description}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 border-t border-stone-200 pt-2.5">
                    {cat.meta.map((m) => (
                      <p key={m.label} className="text-[9px] font-bold tracking-[0.1em] text-stone-500">
                        <span className="text-orange-700">{m.label}:</span>{" "}
                        <span className="font-semibold">{m.value}</span>
                      </p>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-stone-200 bg-stone-50 px-5 py-3 sm:px-7">
          <p className="text-[8.5px] font-bold tracking-[0.14em] text-stone-500">
            CONSENT ID: {consentId} · UPDATED ACCORDING TO GLOBAL REGULATORY STANDARDS
          </p>
          <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => onSaved(draft)}
              className="border border-orange-600/70 bg-transparent px-5 py-3 text-[9.5px] font-bold tracking-[0.16em] text-orange-700 transition-colors hover:bg-orange-50"
            >
              SAVE CUSTOM CHOICES
            </button>
            <button
              type="button"
              onClick={() => onSaved({ ...ALL_GRANTED })}
              className="bg-orange-600 px-5 py-3 text-[9.5px] font-bold tracking-[0.16em] text-white transition-colors hover:bg-stone-950 hover:text-orange-600"
            >
              ACCEPT ALL COOKIES
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------- root

export function CookieConsent() {
  const { toast } = useToast();
  const pathname = usePathname();
  // Hydration gate — the codebase's own idiom (see site-chrome): false during
  // SSR and the first client render (markup matches the server exactly),
  // then flips to true and re-renders so the banner can appear client-only.
  const emptySubscribe = () => () => {};
  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false);
  // Re-render trigger for after a choice is saved (cookie is re-read in
  // render — reading document.cookie is pure and gives the current state).
  const [, setTick] = useState(0);
  const [centerOpen, setCenterOpen] = useState(false);
  const [draft, setDraft] = useState<ConsentCategories>({ ...CUSTOMIZE_DEFAULTS });
  // Stable "pending" consent id shown in the center before the first save
  // (lazy initializer → generated once per mount).
  const [pendingId] = useState(() => makeConsentId());

  const prior = hydrated ? readConsentCookie() : null;
  const hasChoice = !hydrated || !!prior;
  const consentId = prior?.cid ?? pendingId;

  // Footer / any external "Cookie Preferences" control.
  useEffect(() => {
    const openCenter = () => {
      const p = readConsentCookie();
      setDraft(
        p
          ? { essential: true, functional: p.functional, analytics: p.analytics }
          : { ...CUSTOMIZE_DEFAULTS },
      );
      setCenterOpen(true);
    };
    window.addEventListener("pawz:open-cookie-preferences", openCenter);
    return () => window.removeEventListener("pawz:open-cookie-preferences", openCenter);
  }, []);

  // BLOCKING gate (CCPA): while no choice is stored, lock page scroll so the
  // visitor cannot scroll or interact with the grayed-out page behind the
  // consent modal. Restored the moment a choice is saved (or on unmount).
  const blocking = hydrated && !isPortalPath(pathname) && !prior;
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

  const save = (cats: ConsentCategories, message?: string) => {
    persistConsent(cats, pendingId);
    setCenterOpen(false);
    setTick((t) => t + 1);
    toast({
      title: message ?? "Cookie preferences saved",
      description: cats.analytics
        ? "Analytics cookies are enabled — thank you."
        : "Only essential and functional cookies are active.",
    });
  };

  // Pre-hydration (and SSR) render nothing — the boot script already
  // restored a returning visitor's consent, so there is never a flash.
  // Portal pages never render ANY cookie statement: they run on
  // strictly-necessary cookies only, so there is nothing to consent to.
  if (!hydrated || isPortalPath(pathname)) return null;

  return (
    <>
      {!hasChoice && !centerOpen && (
        <ConsentBanner
          onAcceptAll={() => save({ ...ALL_GRANTED }, "All cookies accepted")}
          onRejectNonEssential={() => save({ ...ESSENTIAL_ONLY }, "Only essential cookies active")}
          onCustomize={() => {
            setDraft({ ...CUSTOMIZE_DEFAULTS });
            setCenterOpen(true);
          }}
        />
      )}
      {centerOpen && (
        <ConsentCenter
          initial={draft}
          consentId={consentId}
          onClose={() => setCenterOpen(false)}
          onSaved={(cats) => save(cats)}
        />
      )}
    </>
  );
}
