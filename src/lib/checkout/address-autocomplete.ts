// ---------------------------------------------------------------------------
// checkout/address-autocomplete.ts — the address-suggestion PROVIDER
// HOOK for the checkout shipping form.
//
// The repo has NO address-autocomplete facility today (its only
// autocomplete is the breed field, a different data shape), and no
// paid provider key is invented here. The contract instead:
//
//   • The checkout form always works as plain inputs (the fallback —
//     every field stays directly editable, suggestions only ever
//     FILL the store's fields, never gate them).
//   • A provider is any GET endpoint that answers the documented
//     shape below for ?q=<partial street address>:
//       { "suggestions": [ { "label": "1315 Winchester Dr, Memphis,
//         TN 38116", "street": "1315 Winchester Dr", "city":
//         "Memphis", "state": "TN", "postalCode": "38116" } ] }
//     Point NEXT_PUBLIC_ADDRESS_AUTOCOMPLETE_URL at such an endpoint
//     (the business's own proxy to whichever provider it contracts —
//     e.g. its Google Places or Smarty key, held server-side there)
//     and the checkout's street field gains live suggestions with no
//     code change. Unset → no suggestions, plain input, nothing
//     hidden or faked.
// ---------------------------------------------------------------------------

export type AddressSuggestion = {
  label: string
  street: string
  city: string
  state: string
  postalCode: string
}

export function addressAutocompleteConfigured(): boolean {
  return !!process.env.NEXT_PUBLIC_ADDRESS_AUTOCOMPLETE_URL
}

/** Fetch suggestions for a partial street address. Any failure —
 *  unconfigured, network, bad shape — answers [] (plain input). */
export async function fetchAddressSuggestions(query: string): Promise<AddressSuggestion[]> {
  const base = process.env.NEXT_PUBLIC_ADDRESS_AUTOCOMPLETE_URL
  const q = query.trim()
  if (!base || q.length < 3) return []
  try {
    const res = await fetch(`${base}${base.includes("?") ? "&" : "?"}q=${encodeURIComponent(q)}`, {
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return []
    const d = await res.json()
    const list = Array.isArray(d?.suggestions) ? d.suggestions : []
    return list
      .map((s: any) => ({
        label: String(s?.label || ""),
        street: String(s?.street || ""),
        city: String(s?.city || ""),
        state: String(s?.state || ""),
        postalCode: String(s?.postalCode || ""),
      }))
      .filter((s: AddressSuggestion) => s.label && s.street)
      .slice(0, 6)
  } catch {
    return []
  }
}
