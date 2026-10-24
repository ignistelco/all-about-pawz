// ---------------------------------------------------------------------------
// checkout/cart-metadata.ts — the Stripe-metadata-safe form of a cart.
//
// Stripe caps every metadata VALUE at 500 characters. The shop
// checkout routes used to put `JSON.stringify(orderItems)` (productId,
// name, quantity, unitPrice per line) into PaymentIntent / Checkout
// Session metadata: a 3-item cart with real product names serializes
// past 800 characters, Stripe rejects the create with "Metadata
// values can have up to 500 characters", and checkout dies before a
// client secret exists — the page sits on "Preparing…" and no
// payment element (card, wallets, PayPal) can ever mount.
//
// The full items are ALWAYS persisted server-side before the Stripe
// object is created (commerce_order_items rows + the order's own
// metadata.cart_items JSONB), and the Stripe webhook resolves the
// items from the order (see resolveCartItems in the webhook route).
// Metadata therefore only needs the richest form that FITS:
// full JSON when it fits, else compact id+quantity lines, else a
// count summary. Never an over-limit value, never a truncated one
// (a truncated string is invalid JSON for every downstream parser).
// ---------------------------------------------------------------------------

export interface CartItemLine {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: string;
}

const STRIPE_METADATA_VALUE_LIMIT = 500;
// Stay clear of the cap with margin for Stripe's own accounting.
const SAFE_LIMIT = 480;

export function cartItemsMetadata(items: CartItemLine[]): string {
  const full = JSON.stringify(items);
  if (full.length <= SAFE_LIMIT) return full;
  const compact = JSON.stringify(
    items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
  );
  if (compact.length <= SAFE_LIMIT) return compact;
  return JSON.stringify({
    items: items.length,
    units: items.reduce((n, i) => n + (Number(i.quantity) || 1), 0),
  });
}
