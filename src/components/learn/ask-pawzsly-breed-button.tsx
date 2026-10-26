"use client"

// The Breed Library's "Ask Pawzsly about this breed" action — opens the
// real Pawzsly drawer through the same "pawzsly:open" window event
// every other surface dispatches (the root layout owns the drawer).

export function AskPawzslyBreedButton({ breedName }: { breedName: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("pawzsly:open"))}
      className="inline-flex items-center justify-center gap-2 rounded-full border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-6 py-3 text-sm font-bold transition-colors"
    >
      Ask Pawzsly about the {breedName}
    </button>
  )
}
