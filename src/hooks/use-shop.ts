import { useState } from 'react'

export interface EnterpriseProduct {
  id: string
  name: string
  slug: string
  description: string
  shortDescription: string | null
  basePrice: string
  salePrice: string | null
  compareAtPrice: string | null
  image: string | null
  alt: string | null
  badge: string | null
  category: string | null
  featured: boolean
  isHidden: boolean
  inventoryCount: number
  specs: string | null
  materials: string | null
  ingredients: string | null
  directions: string | null
  warranty: string | null
  stripePriceId: string | null
  stripeProductId: string | null
  sortOrder: number
}

const ENTERPRISE_FALLBACKS: EnterpriseProduct[] = [
  { id: 'ep-1', name: 'Grooming Brush', slug: 'grooming-brush', description: 'Balanced, comfortable, and built to last.', shortDescription: 'Professional wooden grooming brush.', basePrice: '$26.00', salePrice: null, compareAtPrice: null, image: null, alt: 'Grooming brush', badge: null, category: 'Grooming', featured: false, isHidden: false, inventoryCount: 30, specs: null, materials: null, ingredients: null, directions: null, warranty: null, stripePriceId: null, stripeProductId: null, sortOrder: 0 },
  { id: 'ep-2', name: 'Soothing Oatmeal & Honey Shampoo', slug: 'soothing-oatmeal-honey-shampoo', description: 'Premium skin care shampoo.', shortDescription: 'Soothing formula for sensitive skin.', basePrice: '$32.00', salePrice: null, compareAtPrice: null, image: null, alt: 'Oatmeal shampoo', badge: null, category: 'Bath & Spa', featured: true, isHidden: false, inventoryCount: 35, specs: null, materials: null, ingredients: null, directions: null, warranty: null, stripePriceId: null, stripeProductId: null, sortOrder: 1 },
]

// NOTE: this hook deliberately opens NO Supabase Realtime socket. It
// previously subscribed to postgres_changes on commerce_products per
// mounted instance; it currently has no callers, and if it is ever
// mounted on a public page again it must still open zero sockets —
// catalog updates arrive via page data, not a per-visitor socket.
export function useShop() {
  const [products] = useState<EnterpriseProduct[]>(ENTERPRISE_FALLBACKS)

  return { products, loading: false }
}
