import { NextRequest } from "next/server";
import { adminList, adminCreate, adminQuery, resolveTenantId } from "@/lib/admin-api";

// Generated 2026-10-23 (LMS census fix 3): this store had an admin
// surface panel shaped to it but no route, so the panel could only
// render its "API pending" placeholder. Same family pattern as the
// other /api/admin/lms/* collection routes; lib/admin-api serves
// schema "lms" pg-native.
const TABLE = "delivery_schedule_templates";
const SCHEMA = "lms";
const SEARCH_COLS = ["name"];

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
