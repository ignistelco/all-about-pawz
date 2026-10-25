// DNSMPI path card for the /opt-out hub (owner principle 2026-10-25:
// footer DNSMPI is a LINK TO A PAGE, never a popup modal; hub DNSMPI
// is a PAGE FLOW, not a modal trigger).
//
// The card links to the dedicated Do Not Sell page (/opt-out/do-not-sell),
// which files the opt-out as a Support Desk ticket (category
// privacy_request) via the shared OptOutForm — the legal notification.
// It deliberately dispatches NO banner event: the cookie modal belongs
// to the cookie banner only. The footer links here via the #do-not-sell
// anchor. A server component: no client JS needed for links.
export function DnsmpiHubCard() {
  return (
    <div className="path-card" id="do-not-sell" aria-label="Do Not Sell or Share My Personal Information">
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
        cross-context behavioral advertising — filed as a legal request with
        a receipt — and ask for the personal data we hold about you in the
        same request.
      </p>
      <a className="card-link" href="/opt-out/do-not-sell">
        File your opt-out <span>↗</span>
      </a>
      <a className="card-link" href="/opt-out/privacy-rights">
        Or make another privacy request <span>↗</span>
      </a>
    </div>
  );
}
