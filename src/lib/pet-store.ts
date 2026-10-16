"use client"

import { create } from "zustand"
import { persist, createJSONStorage } from "zustand/middleware"

// ---------------------------------------------------------------------------
// Active pet profile — the pet the shopper is currently shopping for.
//
// This is the cross-app pet profile (spec items 74–77): one store, persisted
// to localStorage, readable from the shop, the PDP, grooming booking, and
// any future surface (tele-triage). Setting it in one place follows the
// shopper everywhere.
//
// - Signed-in shoppers: the header pet loader adopts their first registry
//   pet (/api/customer/pets) when nothing is set locally.
// - Guests / new users: the "Shop by pet" popup captures name + species +
//   size locally, no account required.
// - Booking writes back: selecting or saving a pet in the booking flow
//   updates the active pet here, so the shop reflects it on return.
// ---------------------------------------------------------------------------

export type PetSpecies = "dog" | "cat" | "fish" | "bird" | "reptile" | "small-pet"

export type ActivePet = {
  /** Registry id when the pet comes from the customer account. */
  id?: string | null
  name: string
  species: PetSpecies
  breed?: string | null
  /** Catalogue reference for the breed (public.breeds id) when the breed
   *  was picked from the catalogue — the chat resolves the full breed
   *  record from it, so care context reasons from the breed's actual
   *  weight range / temperament / life span, not the name alone. */
  breedId?: string | null
  /** XS / S / M / L / XL (dogs) */
  size?: string | null
  weightLbs?: string | number | null
}

type PetProfileState = {
  activePet: ActivePet | null
  setActivePet: (pet: ActivePet) => void
  clearActivePet: () => void
  /** The first-visit "add your pet" nudge was dismissed. */
  promptDismissed: boolean
  dismissPrompt: () => void
}

export const usePetProfile = create<PetProfileState>()(
  persist(
    (set) => ({
      activePet: null,
      setActivePet: (pet) => set({ activePet: { ...pet, name: pet.name.trim() } }),
      clearActivePet: () => set({ activePet: null }),
      promptDismissed: false,
      dismissPrompt: () => set({ promptDismissed: true }),
    }),
    {
      name: "pawz-active-pet",
      storage: createJSONStorage(() => localStorage),
    },
  ),
)

export const SPECIES_LABEL: Record<PetSpecies, string> = {
  dog: "Dog",
  cat: "Cat",
  fish: "Fish",
  bird: "Bird",
  reptile: "Reptile",
  "small-pet": "Small Pet",
}

/** Shop landing page per species — the "Shop for {name}" destination. */
export const SPECIES_SHOP_PATH: Record<PetSpecies, string> = {
  dog: "/shop/dog",
  cat: "/shop/cat",
  fish: "/shop/fish",
  bird: "/shop/bird",
  reptile: "/shop/reptile",
  "small-pet": "/shop/small-pet",
}

export const DOG_SIZES = ["XS", "S", "M", "L", "XL"] as const
