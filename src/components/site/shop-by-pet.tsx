"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  Bird,
  Cat,
  Check,
  ChevronDown,
  Dog,
  Fish,
  PawPrint,
  Rabbit,
  Turtle,
  X,
} from "lucide-react"
import {
  DOG_SIZES,
  SPECIES_LABEL,
  SPECIES_SHOP_PATH,
  usePetProfile,
  type ActivePet,
  type PetSpecies,
} from "@/lib/pet-store"
import { BreedAutocomplete } from "@/components/pawz/customer/BreedAutocomplete"

// ---------------------------------------------------------------------------
// "Shop by pet" — the pet profile popup (spec items 74–77).
//
//   <ShopByPetButton />  — header trigger: paw + pet name, or "Shop by pet"
//   <ShopByPetModal />   — the popup itself (species, name, size, registry)
//   <ShopByPetPrompt />  — first-visit nudge for new users (item 75)
//   <PetProfileLoader /> — adopts the signed-in shopper's registry pet (74)
//
// The active pet persists in localStorage (the pet store), so it survives
// sessions and follows the shopper between shop, PDP, and booking — both
// directions (77): booking writes back through the same store.
// ---------------------------------------------------------------------------

const SPECIES_ICON: Record<PetSpecies, typeof Dog> = {
  dog: Dog,
  cat: Cat,
  fish: Fish,
  bird: Bird,
  reptile: Turtle,
  "small-pet": Rabbit,
}

const SPECIES_ORDER: PetSpecies[] = ["dog", "cat", "small-pet", "bird", "fish", "reptile"]

type RegistryPet = {
  id: string
  name: string
  breed: string | null
  breedId?: string | null
  weightLbs: string | null
  size: string | null
}

async function fetchRegistryPets(): Promise<RegistryPet[]> {
  try {
    const res = await fetch("/api/customer/pets", { cache: "no-store" })
    if (!res.ok) return []
    const d = await res.json()
    return Array.isArray(d?.pets) ? d.pets : []
  } catch {
    return []
  }
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export function ShopByPetModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { activePet, setActivePet, clearActivePet } = usePetProfile()
  const [species, setSpecies] = useState<PetSpecies>(activePet?.species ?? "dog")
  const [name, setName] = useState(activePet?.name ?? "")
  const [breedName, setBreedName] = useState(activePet?.breed ?? "")
  const [breedId, setBreedId] = useState<string | null>(activePet?.breedId ?? null)
  const [size, setSize] = useState<string>(activePet?.size ?? "")
  const [registryPets, setRegistryPets] = useState<RegistryPet[] | null>(null)
  const [signedIn, setSignedIn] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)

  // Reset the form whenever the modal opens.
  useEffect(() => {
    if (!open) return
    const current = usePetProfile.getState().activePet
    setSpecies(current?.species ?? "dog")
    setName(current?.name ?? "")
    setBreedName(current?.breed ?? "")
    setBreedId(current?.breedId ?? null)
    setSize(current?.size ?? "")
    let alive = true
    fetch("/api/auth/portal-session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return
        if (d?.user) {
          setSignedIn(true)
          fetchRegistryPets().then((list) => alive && setRegistryPets(list))
        } else {
          setSignedIn(false)
          setRegistryPets([])
        }
      })
      .catch(() => alive && setRegistryPets([]))
    return () => {
      alive = false
    }
  }, [open ])

  // Esc closes; click on the scrim closes.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = ""
    }
  }, [open, onClose])

  if (!open) return null

  const save = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    // The breed belongs to the species it was picked for — a breed
    // captured here carries its catalogue id into the pet store, so
    // Pawzsly resolves the full breed record for this pet whether the
    // shopper is signed in or a guest.
    const breeded = species === "dog" || species === "cat"
    setActivePet({
      id: activePet?.id ?? null,
      name: trimmed,
      species,
      breed: breeded ? breedName.trim() || null : null,
      breedId: breeded ? breedId : null,
      size: species === "dog" && size ? size : null,
      weightLbs: activePet?.weightLbs ?? null,
    })
    onClose()
  }

  const pickRegistryPet = (p: RegistryPet) => {
    const pet: ActivePet = {
      id: p.id,
      name: p.name,
      species: "dog",
      breed: p.breed,
      breedId: p.breedId ?? null,
      size: p.size,
      weightLbs: p.weightLbs,
    }
    setActivePet(pet)
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Shop by pet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-[440px] rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-ink-soft">
              <PawPrint className="h-3.5 w-3.5 text-black" aria-hidden="true" />
              Shop by pet
            </p>
            <h2 className="mt-1.5 font-display text-[22px] font-bold text-ink">
              Who are you shopping for?
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full text-ink-soft hover:bg-cream hover:text-black"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Registry pets — signed-in shoppers pick from their own pets. */}
        {signedIn && registryPets != null && registryPets.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-soft">
              My pets
            </p>
            <ul className="space-y-2">
              {registryPets.map((p) => {
                const isActive = activePet?.id === p.id
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => pickRegistryPet(p)}
                      className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                        isActive
                          ? "border-black bg-cream"
                          : "border-ink/15 bg-white hover:border-black/40"
                      }`}
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-cream-deep">
                        <Dog className="h-5 w-5 text-black" aria-hidden="true" />
                      </span>
                      <span className="flex-1">
                        <span className="block text-[13.5px] font-bold text-ink">{p.name}</span>
                        <span className="block text-[11px] text-ink-soft">
                          {[p.breed, p.size ? `Size ${p.size}` : null].filter(Boolean).join(" · ") || "Dog"}
                        </span>
                      </span>
                      {isActive && <Check className="h-4 w-4 text-black" aria-hidden="true" />}
                    </button>
                  </li>
                )
              })}
            </ul>
            <div className="my-4 flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.16em] text-neutral-400">
              <span className="h-px flex-1 bg-ink/10" />
              or add a pet
              <span className="h-px flex-1 bg-ink/10" />
            </div>
          </div>
        )}

        {/* Species */}
        <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-soft">
          Pet type
        </p>
        <div className="grid grid-cols-3 gap-2">
          {SPECIES_ORDER.map((s) => {
            const Icon = SPECIES_ICON[s]
            const selected = species === s
            return (
              <button
                key={s}
                type="button"
                onClick={() => {
                  if (s !== species) {
                    // A breed picked for one species never rides
                    // along to another.
                    setBreedName("")
                    setBreedId(null)
                  }
                  setSpecies(s)
                }}
                aria-pressed={selected}
                className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-[11.5px] font-bold transition-colors ${
                  selected
                    ? "border-brand-teal bg-brand-teal/10 text-brand-teal"
                    : "border-ink/15 bg-white text-ink-soft hover:border-black/40 hover:text-black"
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
                {SPECIES_LABEL[s]}
              </button>
            )
          })}
        </div>

        {/* Name */}
        <label htmlFor="shop-by-pet-name" className="mb-2 mt-4 block text-[11px] font-bold uppercase tracking-[0.14em] text-ink-soft">
          Pet&apos;s name
        </label>
        <input
          id="shop-by-pet-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Terry"
          maxLength={40}
          className="w-full rounded-xl border border-ink/15 bg-white px-3.5 py-2.5 text-[13.5px] text-ink placeholder:text-ink-soft/50 focus:border-black focus:outline-none"
        />

        {/* Breed (dogs + cats — the catalogue carries both). Picking a
            breed stores its catalogue id with the pet, so the pet's
            care context knows the breed's real weight range, life span
            and temperament. Free text stays allowed for mixes. */}
        {(species === "dog" || species === "cat") && (
          <>
            <label htmlFor="shop-by-pet-breed" className="mb-2 mt-4 block text-[11px] font-bold uppercase tracking-[0.14em] text-ink-soft">
              Breed
            </label>
            <BreedAutocomplete
              id="shop-by-pet-breed"
              value={breedName}
              breedId={breedId}
              species={species}
              onChange={(nextName, nextId) => {
                setBreedName(nextName)
                setBreedId(nextId)
              }}
              placeholder={species === "cat" ? "e.g. Maine Coon" : "e.g. Cane Corso"}
              className="w-full rounded-xl border border-ink/15 bg-white px-3.5 py-2.5 text-[13.5px] text-ink placeholder:text-ink-soft/50 focus:border-black focus:outline-none"
            />
          </>
        )}

        {/* Size (dogs) */}
        {species === "dog" && (
          <>
            <p className="mb-2 mt-4 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-soft">
              Size
            </p>
            <div className="flex gap-2">
              {DOG_SIZES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSize(s)}
                  aria-pressed={size === s}
                  className={`h-10 flex-1 rounded-xl border text-[12.5px] font-bold transition-colors ${
                    size === s
                      ? "border-brand-teal bg-brand-teal/10 text-brand-teal"
                      : "border-ink/15 bg-white text-ink-soft hover:border-black/40 hover:text-black"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="mt-5 flex gap-2.5">
          <button
            type="button"
            onClick={save}
            disabled={!name.trim()}
            className="h-11 flex-1 rounded-xl border border-border bg-white text-[12px] font-bold tracking-[0.12em] text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {activePet ? "UPDATE PET" : "START SHOPPING"}
          </button>
          {activePet && (
            <button
              type="button"
              onClick={() => {
                clearActivePet()
                onClose()
              }}
              className="h-11 rounded-xl border border-ink/15 px-4 text-[12px] font-bold tracking-[0.12em] text-ink-soft transition-colors hover:border-black/40 hover:text-black"
            >
              CLEAR
            </button>
          )}
        </div>

        {name.trim() && (
          <Link
            href={SPECIES_SHOP_PATH[species]}
            onClick={onClose}
            className="mt-3 block text-center text-[12px] font-semibold text-ink-soft underline-offset-2 hover:text-black hover:underline"
          >
            Shop {SPECIES_LABEL[species].toLowerCase()} supplies for {name.trim()} →
          </Link>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Header trigger button
// ---------------------------------------------------------------------------

export function ShopByPetButton() {
  const activePet = usePetProfile((s) => s.activePet)
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={activePet ? `Shopping for ${activePet.name} — change pet` : "Shop by pet — tell us about your pet"}
        aria-haspopup="dialog"
        className="hidden h-9 shrink-0 items-center gap-2 rounded-full border border-gold/35 bg-cream-deep/60 px-3 text-ink-soft transition-colors hover:border-gold-deep/60 hover:text-black sm:flex"
      >
        <PawPrint className="h-4 w-4 shrink-0 text-black" strokeWidth={1.7} aria-hidden="true" />
        <span className="max-w-[110px] truncate text-[10px] font-bold tracking-[0.14em]">
          {activePet ? activePet.name.toUpperCase() : "SHOP BY PET"}
        </span>
        <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
      </button>
      {/* Mobile: icon only */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={activePet ? `Shopping for ${activePet.name} — change pet` : "Shop by pet"}
        aria-haspopup="dialog"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gold/35 bg-cream-deep/60 text-ink-soft transition-colors hover:border-gold-deep/60 hover:text-black sm:hidden"
      >
        <PawPrint className="h-4 w-4 text-black" strokeWidth={1.7} aria-hidden="true" />
      </button>
      <ShopByPetModal open={open} onClose={() => setOpen(false)} />
    </>
  )
}

// ---------------------------------------------------------------------------
// First-visit nudge (item 75) — new users get prompted to add their pet.
// Shows on shop pages only, until dismissed or a pet is set.
// ---------------------------------------------------------------------------

export function ShopByPetPrompt() {
  const pathname = usePathname()
  const activePet = usePetProfile((s) => s.activePet)
  const promptDismissed = usePetProfile((s) => s.promptDismissed)
  const dismissPrompt = usePetProfile((s) => s.dismissPrompt)
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)

  // Wait for the persisted store to hydrate before deciding to show.
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 400)
    return () => clearTimeout(t)
  }, [])

  const onShop = pathname === "/shop" || pathname.startsWith("/shop/")
  const show = ready && onShop && !activePet && !promptDismissed

  if (!show) return null

  return (
    <>
      <div className="border-b border-gold/25 bg-cream-deep/70">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5 lg:px-12">
          <PawPrint className="h-4 w-4 shrink-0 text-black" aria-hidden="true" />
          <p className="flex-1 text-[12px] text-ink">
            <span className="font-bold">Shopping for a furry friend?</span>{" "}
            <span className="text-ink-soft">Tell us about your pet and we&apos;ll tailor the shop for them.</span>
          </p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="shrink-0 rounded-full border border-border bg-white px-3.5 py-1.5 text-[10.5px] font-bold tracking-[0.1em] text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5"
          >
            ADD MY PET
          </button>
          <button
            type="button"
            onClick={dismissPrompt}
            aria-label="Dismiss"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-black/5 hover:text-black"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <ShopByPetModal open={open} onClose={() => setOpen(false)} />
    </>
  )
}

// ---------------------------------------------------------------------------
// Species-specific experience (item 74) — a returning shopper who has done
// business with Pawz gets their registry pet adopted as the active pet, so
// the shop is species-aware from the first visit.
// ---------------------------------------------------------------------------

export function PetProfileLoader() {
  const setActivePet = usePetProfile((s) => s.setActivePet)
  const load = useCallback(async () => {
    if (usePetProfile.getState().activePet) return
    let user: { name?: string } | null = null
    try {
      const r = await fetch("/api/auth/portal-session", { cache: "no-store" })
      const d = r.ok ? await r.json() : null
      user = d?.user ?? null
    } catch {
      return
    }
    if (!user) return
    const pets = await fetchRegistryPets()
    if (pets.length === 0) return
    const p = pets[0]
    setActivePet({
      id: p.id,
      name: p.name,
      species: "dog",
      breed: p.breed,
      breedId: p.breedId ?? null,
      size: p.size,
      weightLbs: p.weightLbs,
    })
  }, [setActivePet])

  useEffect(() => {
    load()
  }, [load])

  return null
}
