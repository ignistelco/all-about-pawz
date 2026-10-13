import { NextRequest } from "next/server";
import { adminList, adminCreate, adminQuery } from "@/lib/admin-api";

const TABLE = "crm_notes";
const SCHEMA = "public";
const SEARCH_COLS = ["title", "body", "note_type"];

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
    legacyKey: "notes",
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  return adminCreate(TABLE, body, { schema: SCHEMA, legacyKey: "notes" });
}
