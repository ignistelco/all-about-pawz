import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { rxSessionUser } from "@/lib/telemedicine/patients"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §5.3 — the Vet Care Referral Terms document. The
// designed article ('vet-care-referral-terms') lives in the same
// doc_articles store the §12 instruments publish from. This read
// returns it when published and says so honestly when it isn't —
// the terms text is the owner's to publish; nothing is fabricated
// here, and no acceptance is recorded (no acceptance store exists).

export async function GET() {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const result = await withPg(async (client) => {
    const res = await client.query(
      `SELECT id, number, title, slug, content_type, body, portal_link,
              published_at
         FROM public.doc_articles
        WHERE tenant_id = $1 AND slug = 'vet-care-referral-terms'
          AND status = 'published'
        ORDER BY published_at DESC NULLS LAST
        LIMIT 1`,
      [MASTER_TENANT()],
    )
    return res.rows[0] ?? null
  }).catch(() => undefined)
  if (result === undefined) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
  if (!result) {
    return NextResponse.json({ published: false, document: null })
  }
  return NextResponse.json({
    published: true,
    document: {
      id: result.id,
      number: result.number ?? null,
      title: result.title,
      slug: result.slug,
      body: result.body ?? null,
      portalLink: result.portal_link ?? null,
      publishedAt: result.published_at ?? null,
    },
  })
}
