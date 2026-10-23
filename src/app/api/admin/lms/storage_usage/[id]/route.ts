import { NextRequest } from "next/server";
import { adminGet, adminUpdate, adminDelete, resolveTenantId } from "@/lib/admin-api";

// Single-row surface for lms.storage_usage (added 2026-10-23, LMS census fix 4:
// the collection route existed with no [id] sibling). lib/admin-api
// serves schema "lms" pg-native.
const TABLE = "storage_usage";
const SCHEMA = "lms";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return adminGet(TABLE, id, { tenantId: resolveTenantId(req), schema: SCHEMA });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const body = await req.json().catch(() => null);
  return adminUpdate(TABLE, id, body, { tenantId: resolveTenantId(req), schema: SCHEMA });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return adminDelete(TABLE, id, { tenantId: resolveTenantId(req), schema: SCHEMA });
}
