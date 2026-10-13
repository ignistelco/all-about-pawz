import { NextRequest } from "next/server";
import { adminGet, adminUpdate, adminDelete, resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";

const TABLE = "acct_estimates";
const SCHEMA = "public";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("accounting", "read");
  if (gate) return gate;
  const { id } = await ctx.params;
  return adminGet(TABLE, id, { tenantId: resolveTenantId(req), schema: SCHEMA });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("accounting", "write");
  if (gate) return gate;
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  return adminUpdate(TABLE, id, body, { tenantId: resolveTenantId(req), schema: SCHEMA });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("accounting", "write");
  if (gate) return gate;
  const { id } = await ctx.params;
  return adminDelete(TABLE, id, { tenantId: resolveTenantId(req), schema: SCHEMA });
}
