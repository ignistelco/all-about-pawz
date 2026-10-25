"use client"

// Reopen-banner control for the Do Not Sell page (owner principle
// 2026-10-25: page → banner panel is allowed; footer → modal is not).
// Dispatches the banner's own open event so the visitor can adjust
// cookie toggles (including advertising) without any footer button.
export function ReopenCookiePanelButton() {
  return (
    <button
      type="button"
      className="btn btn-secondary"
      onClick={() => window.dispatchEvent(new CustomEvent("pawz:open-cookie-preferences"))}
    >
      Cookie settings
    </button>
  );
}
