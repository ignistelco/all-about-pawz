import { NextRequest } from "next/server";
import { adminList, adminCreate, adminQuery } from "@/lib/admin-api";

const TABLE = "crm_appointments";
const SCHEMA = "public";
const SEARCH_COLS = ["status", "service_name"];

export async function GET(req: NextRequest) {
  const q = adminQuery(req);
  return adminList(TABLE, {
    schema: SCHEMA,
    search: q.search,
    searchCols: SEARCH_COLS,
    limit: q.limit,
    offset: q.offset,
    filters: q.filters,
    ...(q.order ? { order: q.order } : {}),
    legacyKey: "appointments",
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  return adminCreate(TABLE, body, { schema: SCHEMA, legacyKey: "appointments" });
}
