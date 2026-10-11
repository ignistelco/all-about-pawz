"use client"

export function OpenPawzslyButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("pawzsly:open"))}
      className="btn-gold"
    >
      🐾 ASK PAWZSLY NOW
    </button>
  )
}
