// ---------------------------------------------------------------------------
// dropship-pipe/ai-map.ts — the AI mapping step: the checking/shaping
// work a human did at the Supplier Orders desk, done by the platform's
// free-model gateway (lib/ai/gateway — the one transport; no model
// selection changes, no second path).
//
// WHAT THE MODEL DECIDES — and what it never touches:
//   • For taught-operation suppliers (PetDropshipper, PETKIT) the
//     model maps each order line to the supplier's own sku / variant
//     + option choices. That is a genuine mapping decision: our
//     catalog does not carry their skus.
//   • The ship-to is NEVER model-written. It is assembled in code
//     from parseShipTo's recovered fields, verbatim.
//   • CJ needs no model mapping: its payload is fully determined by
//     catalog facts (commerce_catalog_items.metadata cj_vid), so its
//     mapping is a deterministic assembly — validated by the same
//     code gate (core.validateMappedPayload).
//
// THE GATE: whatever the source, the assembled payload must pass
// core.validateMappedPayload (schema + every line covered once with
// matching quantities + a real US ZIP) before anything can fire. A
// malformed model output fails the attempt with the errors recorded
// — it never guesses into a live order.
//
// THE CACHE: a validated line mapping is stored per (supplier,
// product, sku) in dropship_pipe_mappings. When every line of an
// order is cached, assembly is fully deterministic and the model is
// not called at all.
// ---------------------------------------------------------------------------

import { gatewayChat } from "@/lib/ai/gateway"
import { withPg } from "@/lib/crm/enterprise"
import {
  assembleFromCache,
  lineCacheKey,
  validateMappedPayload,
  type CachedLineMapping,
  type MappedOrderPayload,
  type PipeSupplierDef,
  type ShipToLike,
  type SupplierOrderRowLike,
} from "./core"

export interface MappingResult {
  payload: MappedOrderPayload
  source: "cache" | "model" | "deterministic"
}

// ---------------------------------------------------------------------------
// Mapping cache store (dropship_pipe_mappings). Fail-soft reads: a
// missing table (pre-cutover) reads as an empty cache; writes are
// best-effort — a lost cache write costs one extra model call, never
// correctness.
// ---------------------------------------------------------------------------

async function loadLineCache(
  supplierId: string,
  row: SupplierOrderRowLike,
): Promise<Map<string, CachedLineMapping>> {
  const out = new Map<string, CachedLineMapping>()
  const rows = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT product_id, sku, supplier_sku, options
         FROM public.dropship_pipe_mappings
        WHERE supplier_id = $1 AND product_id = ANY($2::text[])`,
      [supplierId, row.items.map((l) => l.productId)],
    )
    return rows
  }).catch(() => null)
  if (!rows) return out
  for (const r of rows as any[]) {
    out.set(lineCacheKey(supplierId, String(r.product_id), r.sku ? String(r.sku) : null), {
      supplierSku: String(r.supplier_sku),
      ...(r.options && typeof r.options === "object" ? { options: r.options as Record<string, string> } : {}),
    })
  }
  return out
}

async function storeLineMappings(
  supplierId: string,
  row: SupplierOrderRowLike,
  payload: MappedOrderPayload,
  source: string,
): Promise<void> {
  await withPg(async (c) => {
    for (const line of payload.lines) {
      const orderLine = row.items.find((l) => l.productId === line.productId)
      await c.query(
        `INSERT INTO public.dropship_pipe_mappings
           (supplier_id, product_id, sku, cache_key, supplier_sku, options, source)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
         ON CONFLICT (supplier_id, product_id, sku) DO UPDATE
           SET supplier_sku = EXCLUDED.supplier_sku,
               options = EXCLUDED.options,
               source = EXCLUDED.source,
               updated_at = now()`,
        [
          supplierId,
          line.productId,
          orderLine?.sku ?? "",
          lineCacheKey(supplierId, line.productId, orderLine?.sku),
          line.supplierSku,
          JSON.stringify(line.options ?? {}),
          source,
        ],
      )
    }
  }).catch(() => {
    /* cache is an optimization; see header */
  })
}

// ---------------------------------------------------------------------------
// The model call — line mapping only, JSON out, strictly validated.
// ---------------------------------------------------------------------------

interface ModelLineMapping {
  productId: string
  supplierSku: string
  options?: Record<string, string>
}

async function modelLineMappings(
  def: PipeSupplierDef,
  row: SupplierOrderRowLike,
): Promise<ModelLineMapping[]> {
  const system = [
    `You map All About Pawz order lines to ${def.displayName} product identifiers.`,
    "For each line, return the supplier's own sku/variant id for that exact product and any option choices the supplier requires (size, color, variant) that the product name determines.",
    "Never invent an identifier you cannot derive from the product name and sku given. If a line cannot be mapped, omit it — a partial mapping fails safely, a guessed one ships the wrong product.",
    'Answer with ONLY a JSON object: {"lines":[{"productId":"...","supplierSku":"...","options":{"option":"value"}}]} — no prose, no markdown.',
  ].join("\n")
  const user = JSON.stringify(
    {
      supplier: def.displayName,
      lines: row.items.map((l) => ({
        productId: l.productId,
        ourSku: l.sku ?? null,
        name: l.name ?? null,
        quantity: Math.trunc(l.quantity),
      })),
    },
    null,
    2,
  )
  const raw = await gatewayChat(
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    { maxTokens: 900, json: true, feature: "dropship-pipe-mapping" },
  )
  if (!raw) {
    throw new Error("AI gateway returned no mapping (unconfigured or all models unavailable) — attempt fails, nothing guessed")
  }
  let parsed: any
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(`AI mapping was not valid JSON: ${raw.slice(0, 200)}`)
  }
  const lines = parsed?.lines
  if (!Array.isArray(lines)) throw new Error("AI mapping JSON has no lines array")
  return lines.map((l: any, i: number) => {
    if (!l || typeof l.productId !== "string" || typeof l.supplierSku !== "string" || !l.supplierSku.trim()) {
      throw new Error(`AI mapping line ${i + 1} lacks a productId or supplierSku`)
    }
    return {
      productId: l.productId,
      supplierSku: l.supplierSku.trim(),
      ...(l.options && typeof l.options === "object" ? { options: l.options as Record<string, string> } : {}),
    }
  })
}

// ---------------------------------------------------------------------------
// CJ's deterministic mapping — cj_vid per line from the catalog.
// A line with no cj_vid maps with an empty supplierSku ON PURPOSE:
// validateMappedPayload then fails the attempt by name instead of
// letting a partial order reach CJ (the desk's own refusal, kept).
// ---------------------------------------------------------------------------

async function cjLineRefs(row: SupplierOrderRowLike, tenantId: string): Promise<Map<string, string>> {
  const ids = row.items.map((l) => l.productId).filter(Boolean)
  const out = new Map<string, string>()
  if (!ids.length) return out
  const rows = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT id::text AS id, metadata->>'cj_vid' AS cj_vid
         FROM public.commerce_catalog_items
        WHERE tenant_id = $1 AND id::text = ANY($2::text[])`,
      [tenantId, ids],
    )
    return rows
  }).catch(() => null)
  for (const r of (rows as any[]) || []) {
    if (r.cj_vid) out.set(String(r.id), String(r.cj_vid))
  }
  return out
}

function assemblePayload(
  row: SupplierOrderRowLike,
  shipTo: ShipToLike,
  lines: { productId: string; supplierSku: string; options?: Record<string, string> }[],
): MappedOrderPayload {
  return {
    orderRef: row.orderId,
    shipTo: {
      name: shipTo.name,
      address1: shipTo.street1,
      city: shipTo.city,
      state: shipTo.state,
      zip: shipTo.zip,
      country: "United States",
      ...(row.customerEmail ? { email: row.customerEmail } : {}),
    },
    lines: lines.map((l) => ({
      productId: l.productId,
      supplierSku: l.supplierSku,
      quantity: Math.trunc(row.items.find((i) => i.productId === l.productId)?.quantity ?? 0),
      ...(l.options ? { options: l.options } : {}),
    })),
  }
}

/**
 * Produce the validated supplier payload for one supplier-order row.
 * Throws (with the reason) when no valid mapping exists — the caller
 * records the attempt as failed; nothing is ever guessed into an
 * order.
 */
export async function mapOrderForSupplier(
  def: PipeSupplierDef,
  row: SupplierOrderRowLike,
  shipTo: ShipToLike,
): Promise<MappingResult> {
  if (def.transport === "cj-api") {
    const vids = await cjLineRefs(row, row.tenantId)
    const payload = assemblePayload(
      row,
      shipTo,
      row.items.map((l) => ({ productId: l.productId, supplierSku: vids.get(l.productId) ?? "" })),
    )
    const check = validateMappedPayload(payload, row.items)
    if (!check.ok) throw new Error(`CJ mapping invalid: ${check.errors.join("; ")}`)
    return { payload, source: "deterministic" }
  }

  // Taught-operation suppliers: cache first, model on a miss.
  const cache = await loadLineCache(def.supplierId, row)
  const cached = assembleFromCache(row, shipTo, cache)
  if (cached) {
    const check = validateMappedPayload(cached, row.items)
    if (check.ok) return { payload: cached, source: "cache" }
  }
  const mapped = await modelLineMappings(def, row)
  const payload = assemblePayload(row, shipTo, mapped)
  const check = validateMappedPayload(payload, row.items)
  if (!check.ok) throw new Error(`AI mapping invalid: ${check.errors.join("; ")}`)
  await storeLineMappings(def.supplierId, row, payload, "model")
  return { payload, source: "model" }
}
