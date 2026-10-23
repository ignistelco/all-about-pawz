import { NextRequest } from "next/server";
import { adminList, adminCreate, adminQuery, resolveTenantId } from "@/lib/admin-api";

// lms.ai_content_drafts — the AI drafting store. The writer is the
// authoring ai-draft route (every generated draft lands here with
// status 'draft'); this collection route is its read/manage surface
// in the same family pattern as the other /api/admin/lms/* routes.
const TABLE = "ai_content_drafts";
const SCHEMA = "lms";
const SEARCH_COLS = ["generation_prompt"];

export async function GET(req: NextRequest) {
  const q = adminQuery(req);
  return adminList(TABLE, { tenantId: resolveTenantId(req),
    schema: SCHEMA,
    search: q.search,
    searchCols: SEARCH_COLS,
    limit: q.limit,
    offset: q.offset,
    filters: q.filters,
    ...(q.order ? { order: q.order } : {}),
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  return adminCreate(TABLE, body, { tenantId: resolveTenantId(req), schema: SCHEMA });
}
