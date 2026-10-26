import type { Metadata } from "next";
import Link from "next/link";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import InviteGrid, { type InviteProduct } from "./InviteGrid";

export const dynamic = "force-dynamic";

// ============================================================================
// §06 Shop Invite landing — the public page an affiliate's invite link
// (/r/<link code>) lands on. It renders the affiliate's own curated
// picks with live catalog data, records the view, and product clicks
// beacon back to /api/invites/<code>/event before heading to the PDP.
// Attribution rides the aap_aff cookie /r set on the way in. An unknown,
// archived, or expired invite renders an honest unavailable state at
// HTTP 200 (the no-404 doctrine) with a path into the shop.
// ============================================================================

interface InviteRow {
  id: string;
  title: string;
  message: string | null;
  invite_type: string;
  product_ids: string[];
  expires_at: string | null;
  affiliate_name: string | null;
}

async function loadInvite(code: string): Promise<InviteRow | null> {
  const rows = await pgQueryStrict<InviteRow>(
    `SELECT inv.id, inv.title, inv.message, inv.invite_type, inv.product_ids,
            inv.expires_at, pr.display_name AS affiliate_name
       FROM public.affiliate_invites inv
       JOIN public.affiliate_profiles pr ON pr.id = inv.affiliate_id
      WHERE inv.code = $1 AND inv.status = 'active'
        AND (inv.expires_at IS NULL OR inv.expires_at > now())
      LIMIT 1`,
    [code],
  );
  return rows[0] ?? null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const invite = await loadInvite(code).catch(() => null);
  return {
    title: invite
      ? `${invite.title} | All About Pawz`
      : "A curated pick list | All About Pawz",
    description:
      invite?.message ??
      "A hand-picked list of pet products, curated by an All About Pawz affiliate.",
  };
}

export default async function InvitePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const invite = await loadInvite(code).catch(() => null);

  if (!invite) {
    return (
      <main className="mx-auto w-full max-w-3xl px-6 py-20 text-center">
        <h1 className="text-3xl font-semibold tracking-tight">This invite is no longer available</h1>
        <p className="mt-4 text-[15px] leading-relaxed opacity-70">
          The pick list you followed has ended or was withdrawn by its curator.
          The full shop is open — come find something your pet will love.
        </p>
        <Link
          href="/shop"
          className="mt-8 inline-block rounded-full border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-6 py-3 text-sm font-semibold"
        >
          Browse the shop
        </Link>
      </main>
    );
  }

  // Record the view (best-effort — the page never fails on analytics).
  await pgQueryStrict(
    `INSERT INTO public.affiliate_invite_events (invite_id, kind) VALUES ($1, 'view')`,
    [invite.id],
  ).catch(() => undefined);

  let products: InviteProduct[] = [];
  if (invite.product_ids.length) {
    const rows = await pgQueryStrict<{
      id: string;
      name: string;
      brand: string | null;
      slug: string | null;
      price: number | null;
      image: string | null;
    }>(
      `SELECT i.id, i.name, i.brand, i.metadata->>'slug' AS slug,
              p.price::float AS price,
              (SELECT m.url FROM public.commerce_product_media m
                WHERE m.catalog_item_id = i.id
                ORDER BY m.is_primary DESC, m.sort_order ASC LIMIT 1) AS image
         FROM public.commerce_catalog_items i
         LEFT JOIN public.commerce_prices p
           ON p.catalog_item_id = i.id AND p.tenant_id = i.tenant_id
        WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])
          AND i.active = true AND i.ecommerce_enabled = true`,
      [MASTER_TENANT_ID, invite.product_ids],
    ).catch(() => []);
    // Preserve the curator's chosen order.
    const byId = new Map(rows.map((r) => [r.id, r]));
    products = invite.product_ids
      .map((id) => byId.get(id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r))
      .map((r) => ({
        id: r.id,
        name: r.name,
        brand: r.brand,
        slug: r.slug,
        price: r.price,
        image: r.image,
      }));
  }

  const curator = invite.affiliate_name || "An All About Pawz affiliate";

  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-14">
      <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-[#126e68]">
        Curated for you by {curator}
      </p>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight">{invite.title}</h1>
      {invite.message ? (
        <p className="mt-4 max-w-2xl text-[16px] leading-relaxed opacity-80">{invite.message}</p>
      ) : null}
      {invite.expires_at ? (
        <p className="mt-3 text-[13px] opacity-60">
          This list is available until{" "}
          {new Date(invite.expires_at).toLocaleDateString("en-US", {
            month: "long",
            day: "numeric",
            year: "numeric",
          })}
          .
        </p>
      ) : null}

      {products.length ? (
        <InviteGrid code={code} products={products} />
      ) : (
        <p className="mt-12 text-[15px] opacity-70">
          The picks on this list are being refreshed — check back shortly, or{" "}
          <Link href="/shop" className="font-medium underline">
            browse the full shop
          </Link>
          .
        </p>
      )}
    </main>
  );
}
