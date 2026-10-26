import { NextRequest, NextResponse } from "next/server"
import { requireModuleApi } from "@/lib/admin/modules"
import { getGooglePropertiesStatus } from "@/lib/google-properties/client"

// ---------------------------------------------------------------------------
// GET /api/admin/settings/google-properties — the Google property
// consumers' admin face, in the admin settings family (the
// google-indexing pattern). State only:
//
//   armed + the service account's email / project id (identifiers —
//   credential material is NEVER returned; the credential itself is
//   managed on the google-indexing settings surface, the ONE gate),
//   which of the 20261200 tables are installed,
//   the resolved account/property ids (app_settings when stored,
//   else the owner's known ids seeded in lib/google-properties —
//   merchant account, Search Console property, GA4 property +
//   account; discovery refreshes the stored values when its API
//   is enabled),
//   per-API reachability from the latest recorded sync run:
//   enabled (pulling) / disabled (the API is not enabled in the
//   Cloud project yet — 403 SERVICE_DISABLED) / error (with the
//   classified detail) / never_run,
//   last-pull stats: merchant approval counts + the disapproved
//   list, Search Console rows + sitemap errors, GA4 rows.
//
// The merchant read (feed health) rides this GET: summary counts
// plus ?disapproved=1 returns the disapproved products with their
// issue codes — the list the XML feed alone can never produce.
// ---------------------------------------------------------------------------

import { pgQuery } from "@/lib/pg"

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("administration", "read")
  if (gate) return gate

  try {
    const status = await getGooglePropertiesStatus()
    const wantDisapproved = new URL(req.url).searchParams.get("disapproved") === "1"
    let disapproved: unknown[] | undefined
    if (wantDisapproved && status.tables.merchant) {
      const rows = await pgQuery<{
        offer_id: string
        product_id: string
        title: string | null
        approval_status: string
        issues: unknown
        pulled_at: string
      }>(
        `SELECT offer_id, product_id, title, approval_status, issues,
                pulled_at::text AS pulled_at
           FROM google_merchant_product_status
          WHERE approval_status IN ('disapproved', 'not_approved')
          ORDER BY issue_count DESC, offer_id ASC
          LIMIT 500`,
      )
      disapproved = rows.map((r) => ({
        offerId: r.offer_id,
        productId: r.product_id,
        title: r.title,
        approvalStatus: r.approval_status,
        issues: r.issues,
        pulledAt: r.pulled_at,
      }))
    }
    return NextResponse.json({ ok: true, ...status, ...(disapproved ? { disapproved } : {}) })
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to load Google properties status" },
      { status: 500 },
    )
  }
}
