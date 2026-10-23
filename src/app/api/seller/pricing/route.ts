import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";
import { bustPublicShopFaces } from "@/lib/sellers/public-bust";

export const dynamic = "force-dynamic";

// GET /api/seller/pricing — the seller's pricing record: strategies
// (seller_pricing_strategies) and AutoPrice rules (seller_autoprice_rules).
// POST creates or deletes the seller's OWN AutoPrice rules — the write the
// AutoPrice surface's rule editor performs.
export async function GET() {
  const denied = await sellerSectionGuard("pricing");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [strategies, autopriceRules] = await Promise.all([
        scopedRows(c, "seller_pricing_strategies", sellerId),
        scopedRows(c, "seller_autoprice_rules", sellerId),
      ]);
      return { strategies, autopriceRules };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load pricing" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("pricing");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    const out = await withPg(async (c) => {
      // Repricer strategies (§D.4/D.5): seller_pricing_strategies had
      // NO writer anywhere — the rules surface could only ever read
      // an empty set. These are the writes: create a named strategy,
      // rename/retype/activate/deactivate it, delete it. Strategies
      // are the framing record AutoPrice rules optionally link to
      // (seller_autoprice_rules.strategy_id).
      if (action === "create_strategy") {
        const sName = typeof body.name === "string" ? body.name.trim() : "";
        if (!sName) return { badRequest: "A strategy name is required" as const };
        const sType =
          typeof body.strategy_type === "string" && body.strategy_type.trim()
            ? body.strategy_type.trim().slice(0, 60)
            : "manual";
        const ins = await c.query(
          `INSERT INTO public.seller_pricing_strategies (tenant_id, seller_id, name, strategy_type, rules, is_active)
           VALUES ($1, $2::uuid, $3, $4, '{}'::jsonb, true)
           RETURNING id, name, strategy_type, is_active, created_at`,
          [tenant, sellerId, sName, sType],
        );
        return { strategy: ins.rows[0] as Record<string, unknown> };
      }
      if (action === "update_strategy") {
        const id = typeof body.id === "string" ? body.id : "";
        if (!id) return { badRequest: "id is required" as const };
        const sets: string[] = [];
        const params: unknown[] = [id, tenant, sellerId];
        const add = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`); };
        if (typeof body.name === "string" && body.name.trim()) add("name", body.name.trim());
        if (typeof body.strategy_type === "string" && body.strategy_type.trim()) {
          add("strategy_type", body.strategy_type.trim().slice(0, 60));
        }
        if (body.is_active !== undefined) add("is_active", body.is_active === true);
        if (sets.length === 0) return { badRequest: "Nothing to update" as const };
        const upd = await c.query(
          `UPDATE public.seller_pricing_strategies
              SET ${sets.join(", ")}, updated_at = now()
            WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
            RETURNING id`,
          params,
        );
        if (!upd.rows.length) return { badRequest: "Strategy not found" as const };
        return { updated: true as const };
      }
      if (action === "delete_strategy") {
        const id = typeof body.id === "string" ? body.id : "";
        if (!id) return { badRequest: "id is required" as const };
        await c.query(
          `DELETE FROM public.seller_pricing_strategies
            WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid`,
          [id, tenant, sellerId],
        );
        return { deleted: true as const };
      }
      if (action === "delete_rule") {
        const id = typeof body.id === "string" ? body.id : "";
        if (!id) return { badRequest: "id is required" as const };
        await c.query(
          `DELETE FROM public.seller_autoprice_rules
            WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid`,
          [id, tenant, sellerId],
        );
        return { deleted: true as const };
      }
      if (action === "create_rule") {
        const rule =
          body.rule && typeof body.rule === "object" && !Array.isArray(body.rule)
            ? (body.rule as Record<string, unknown>)
            : {};
        const num = (v: unknown) => {
          const n = Number(v);
          return Number.isFinite(n) ? n : null;
        };
        const ins = await c.query(
          `INSERT INTO public.seller_autoprice_rules
             (tenant_id, seller_id, strategy_id, listing_id, min_price, max_price, rule, is_active)
           VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7::jsonb, true)
           RETURNING id, strategy_id, listing_id, min_price, max_price, rule, is_active, created_at`,
          [
            tenant,
            sellerId,
            typeof body.strategy_id === "string" ? body.strategy_id : null,
            typeof body.listing_id === "string" ? body.listing_id : null,
            num(body.min_price),
            num(body.max_price),
            JSON.stringify(rule),
          ],
        );
        return { rule: ins.rows[0] as Record<string, unknown> };
      }
      if (action === "run_repricer") {
        // Repricer (§4.4): execute the seller's ACTIVE AutoPrice rules
        // against the live catalog. A rule is machine-executable when
        // its rule json carries a strategy ("match_lowest" or
        // "undercut_lowest", with undercut_cents for the latter) — the
        // rule editor writes one on every new rule. Legacy free-text
        // rules carry no strategy and are reported as skipped, never
        // silently "applied".
        //
        // Per listing (the rule's listing_id when it names one of the
        // seller's governed listings, else every listing the seller
        // owns): the competing price is the lowest current price among
        // OTHER tenant offers carrying the same SKU (the platform's
        // canonical match key). The target is that price (match) or
        // that price minus the undercut, clamped into the rule's
        // min/max guardrails (stored in dollars, converted to cents
        // here; commerce_prices.price is DOLLARS — converted at every
        // read/write boundary below). A changed price is written exactly like the bulk
        // editor writes it — a new commerce_prices row plus the
        // governed listing's price — and reported with before/after.
        const rulesRes = await c.query(
          `SELECT id, listing_id, min_price, max_price, rule
             FROM public.seller_autoprice_rules
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND is_active IS DISTINCT FROM false
            ORDER BY created_at ASC`,
          [tenant, sellerId],
        );
        const rules = rulesRes.rows as Record<string, unknown>[];
        const applied: Record<string, unknown>[] = [];
        const skipped: Record<string, unknown>[] = [];

        const itemsRes = await c.query(
          `SELECT ci.id, ci.name,
                  COALESCE(NULLIF(ci.sku, ''), ci.metadata->>'sku', '') AS sku,
                  COALESCE(ROUND((SELECT price FROM public.commerce_prices
                             WHERE catalog_item_id = ci.id
                             ORDER BY valid_from DESC LIMIT 1) * 100), 0)::int AS price_cents
             FROM public.commerce_catalog_items ci
            WHERE ci.tenant_id = $1 AND ci.metadata->>'seller_id' = $2`,
          [tenant, sellerId],
        );
        const items = itemsRes.rows as Record<string, unknown>[];

        for (const ruleRow of rules) {
          const rule = (ruleRow.rule ?? {}) as Record<string, unknown>;
          const ruleName = typeof rule.name === "string" && rule.name ? rule.name : String(ruleRow.id);
          const strategy = typeof rule.strategy === "string" ? rule.strategy : "";
          if (strategy !== "match_lowest" && strategy !== "undercut_lowest") {
            skipped.push({ rule: ruleName, reason: "Rule has no machine-executable strategy — it is a note-only rule. Recreate it with a strategy to let the repricer run it." });
            continue;
          }
          const undercutCents = strategy === "undercut_lowest"
            ? Math.max(1, Math.trunc(Number(rule.undercut_cents) || 100))
            : 0;
          const minCents = ruleRow.min_price != null ? Math.round(Number(ruleRow.min_price) * 100) : 1;
          const maxCents = ruleRow.max_price != null ? Math.round(Number(ruleRow.max_price) * 100) : Number.MAX_SAFE_INTEGER;

          // A rule naming a governed listing targets that listing's
          // product; any other rule targets all of the seller's items.
          let targets = items;
          if (ruleRow.listing_id) {
            const lr = await c.query(
              `SELECT product_id::text AS product_id FROM public.seller_listings
                WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid LIMIT 1`,
              [tenant, sellerId, String(ruleRow.listing_id)],
            );
            const pid = (lr.rows[0] as { product_id?: string } | undefined)?.product_id;
            targets = pid ? items.filter((i) => String(i.id) === pid) : [];
            if (targets.length === 0) {
              skipped.push({ rule: ruleName, reason: "The listing this rule names is no longer yours." });
              continue;
            }
          }

          for (const item of targets) {
            const sku = String(item.sku || "");
            const current = Number(item.price_cents ?? 0);
            if (!sku) {
              skipped.push({ rule: ruleName, listing: String(item.name), reason: "Listing has no SKU, so no competing offers can be matched." });
              continue;
            }
            const comp = await c.query(
              `SELECT ROUND(min(p.price) * 100)::int AS lowest
                 FROM public.commerce_catalog_items o
                 JOIN public.commerce_prices p ON p.catalog_item_id = o.id
                WHERE o.tenant_id = $1 AND o.id <> $2::uuid
                  AND COALESCE(NULLIF(o.sku, ''), o.metadata->>'sku', '') = $3`,
              [tenant, String(item.id), sku],
            );
            const lowest = (comp.rows[0] as { lowest?: number } | undefined)?.lowest;
            if (lowest == null) {
              skipped.push({ rule: ruleName, listing: String(item.name), reason: "No competing offer for this SKU." });
              continue;
            }
            let target = strategy === "match_lowest" ? lowest : lowest - undercutCents;
            target = Math.min(Math.max(target, minCents), maxCents);
            if (target <= 0 || target === current) {
              skipped.push({
                rule: ruleName,
                listing: String(item.name),
                reason: target === current
                  ? "Already at the target price."
                  : "Target price inside the guardrails is not positive.",
              });
              continue;
            }
            // price_list_id is NOT NULL with no default (live-
            // verified): name the tenant's active RETAIL list —
            // omitting it made every repricer price write throw.
            await c.query(
              `INSERT INTO public.commerce_prices (tenant_id, price_list_id, catalog_item_id, price, valid_from)
               VALUES ($1,
                       (SELECT id FROM public.commerce_price_lists
                         WHERE tenant_id = $1 AND code = 'RETAIL' AND active = true LIMIT 1),
                       $2::uuid, $3, now())`,
              // commerce_prices.price is dollars; target is cents here.
              [tenant, String(item.id), target / 100],
            );
            await c.query(
              `UPDATE public.seller_listings SET price = $1, updated_at = now()
                WHERE tenant_id = $2 AND seller_id = $3::uuid AND product_id = $4::uuid`,
              [target / 100, tenant, sellerId, String(item.id)],
            );
            applied.push({
              rule: ruleName,
              listing: String(item.name),
              sku,
              from_cents: current,
              to_cents: target,
              competing_lowest_cents: lowest,
            });
            // Later rules in the same run see the new price.
            item.price_cents = target;
          }
        }
        return { repricer: { rules: rules.length, applied, skipped } };
      }
      return { badRequest: "Unknown action" as const };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("badRequest" in out) {
      return NextResponse.json({ error: out.badRequest }, { status: 400 });
    }
    // A repricer run that changed prices changed the public store:
    // bust the shop faces so the new prices render on the platform's
    // freshness contract instead of the daily ISR TTL.
    const repricer = (out as { repricer?: { applied?: unknown[] } }).repricer;
    if (repricer && Array.isArray(repricer.applied) && repricer.applied.length > 0) {
      bustPublicShopFaces();
    }
    return NextResponse.json({ ok: true, ...out }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update pricing" },
      { status: 500 },
    );
  }
}
