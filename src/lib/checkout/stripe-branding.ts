// ---------------------------------------------------------------------------
// checkout/stripe-branding.ts — the hosted Stripe Checkout page's brand
// (owner directive 2026-10-24: "Install the Stripe native thing back.
// Add the logo. Make it pretty.").
//
// Stripe-hosted Checkout renders the merchant's logo + colors from the
// session's branding_settings. The logo must be a Stripe Files id
// (purpose "business_logo") — the storefront logo is uploaded ONCE and
// the file id cached in app_settings (stripe.checkout_logo_file_id) +
// in module memory, so a checkout never pays the upload twice. Every
// step is failure-isolated: any error degrades to the colors/name-only
// branding, never to a failed checkout.
// ---------------------------------------------------------------------------

import Stripe from "stripe"
import { pgQuery, pgQueryStrict } from "@/lib/pg"

const SETTINGS_KEY = "stripe.checkout_logo_file_id"
const LOGO_PATH = "/AaPAWZFOOGTERLOGOTRANAPARENT.png"

let memoryCached: string | null | undefined

async function resolveLogoFileId(stripe: Stripe, origin: string): Promise<string | null> {
  if (memoryCached !== undefined) return memoryCached
  try {
    const rows = await pgQuery<{ value: unknown }>(
      `SELECT value FROM app_settings WHERE key = $1`,
      [SETTINGS_KEY],
    )
    const v = rows?.[0]?.value
    const fromSettings =
      typeof v === "string"
        ? v
        : v && typeof v === "object" && typeof (v as { file_id?: unknown }).file_id === "string"
          ? (v as { file_id: string }).file_id
          : null
    if (fromSettings) {
      memoryCached = fromSettings
      return fromSettings
    }
  } catch {
    /* settings read is best-effort */
  }
  try {
    const res = await fetch(`${origin}${LOGO_PATH}`)
    if (!res.ok) {
      memoryCached = null
      return null
    }
    const data = Buffer.from(await res.arrayBuffer())
    const file = await stripe.files.create({
      purpose: "business_logo",
      file: { data, name: "aapawz-logo.png", type: "image/png" },
    })
    if (file?.id) {
      memoryCached = file.id
      try {
        await pgQueryStrict(
          `INSERT INTO app_settings (key, value) VALUES ($1, $2::jsonb)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [SETTINGS_KEY, JSON.stringify(file.id)],
        )
      } catch {
        /* persistence is best-effort; module memory already holds it */
      }
      return file.id
    }
  } catch {
    /* upload is best-effort */
  }
  memoryCached = null
  return null
}

/** The branding_settings block for a Checkout Session create. */
export async function getCheckoutBranding(
  stripe: Stripe,
  origin: string,
): Promise<{ branding_settings: Record<string, unknown> }> {
  const branding: Record<string, unknown> = {
    display_name: "All About Pawz",
    background_color: "#FFFFFF",
    button_color: "#F05A24",
    border_style: "rounded",
  }
  const logo = await resolveLogoFileId(stripe, origin).catch(() => null)
  if (logo) branding.logo = logo
  return { branding_settings: branding }
}
