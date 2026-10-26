"use client"

// The Breed Library's "Ask Pawzsly about this breed" action — opens the
// real Pawzsly drawer through the same "pawzsly:open" window event
// every other surface dispatches (the root layout owns the drawer).

export function AskPawzslyBreedButton({ breedName }: { breedName: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("pawzsly:open"))}
      className="inline-flex items-center justify-center gap-2 rounded-full bg-[#f05a24] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#d94e1e]"
    >
      Ask Pawzsly about the {breedName}
    </button>
  )
}
