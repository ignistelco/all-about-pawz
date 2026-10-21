// GET /api/catalog/categories — the taxonomy nodes that actually carry
// products in the key's tenant catalog.
import { apiError, requireApiKey, withUsageLog } from "@/lib/partner-api";
import { pgQueryStrict } from "@/lib/pg";

export const dynamic = "force-dynamic";

async function handleGET(req: Request) {
  const auth = await requireApiKey(req);
  if ("error" in auth) return auth.error;
  const { scope } = auth;

  try {
    const rows = await pgQueryStrict<{
      id: string;
      parent_id: string | null;
      name: string;
      slug: string | null;
      depth: number;
      product_count: number;
    }>(
      `SELECT tn.id,
              tn.parent_id,
              COALESCE(tn.display_name, tn.name) AS name,
              tn.slug,
              tn.depth,
              COUNT(DISTINCT ci.id)::int AS product_count
         FROM public.taxonomy_nodes tn
         JOIN public.commerce_catalog_items ci
           ON ci.tenant_id = tn.tenant_id
          AND ci.metadata->'taxonomy_node_ids' ? tn.id::text
        WHERE tn.tenant_id = $1
          AND ci.active = true
        GROUP BY tn.id, tn.parent_id, tn.display_name, tn.name, tn.slug, tn.depth, tn.sort_order
        ORDER BY tn.depth, tn.sort_order, tn.name`,
      [scope.tenantId],
    );
    return Response.json({ data: rows, next_cursor: null });
  } catch {
    return apiError(503, "unavailable", "The category tree could not be read just now.");
  }
}

export const GET = withUsageLog(handleGET as (req: Request, ctx: unknown) => Promise<Response>);
