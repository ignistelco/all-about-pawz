"use client"

// DNSMPI path card for the /opt-out hub — the persistent entry point
// for "Do Not Sell or Share My Personal Information" once the cookie
// banner is dismissed (owner placement 2026-10-25: banner + hub are the
// homes; the footer buttons were moved out, not deleted as features).
//
// Two paths on one card, same as the other pathways:
//  • Immediate opt-out — dispatches `pawz:cookie-opt-out`, which the
//    globally mounted CookieConsent honors at once (essential-only +
//    dns marker) and opens its panel with the confirmation. This is
//    also the REOPEN path: after the footer buttons are gone, this card
//    alone reopens banner customization (panel opens; toggles + Save
//    Preferences there can re-grant, i.e. revoke the opt-out).
//  • Filed, trackable request — the Privacy & personal data pathway
//    (/opt-out/privacy-rights), which files a Support Desk ticket via
//    the shared OptOutForm (category privacy_request).
export function DnsmpiHubCard() {
  return (
    <div className="path-card" aria-label="Do Not Sell or Share My Personal Information">
      <div className="path-top">
        <span className="path-number">08 / PRIVACY CHOICES</span>
        <span className="path-icon">
          <svg viewBox="0 0 24 24">
            <path d="M12 3 20 6v6c0 4.5-3 7.5-8 9-5-1.5-8-4.5-8-9V6l8-3Z" />
            <path d="M9 12h6m-3-3v6" />
          </svg>
        </span>
      </div>
      <h3>Do Not Sell or Share My Personal Information</h3>
      <p>
        Opt out of the sale and sharing of your personal information for
        cross-context behavioral advertising, right now — advertising and
        cross-context sharing turn off immediately and only essential
        cookies keep running.
      </p>
      <button
        type="button"
        className="card-link"
        onClick={() => window.dispatchEvent(new CustomEvent("pawz:cookie-opt-out"))}
      >
        Opt out now <span>↗</span>
      </button>
      <a className="card-link" href="/opt-out/privacy-rights">
        Or file a trackable privacy request <span>↗</span>
      </a>
    </div>
  );
}
