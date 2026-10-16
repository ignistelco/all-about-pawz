import { NextRequest } from "next/server";
import { lmsTableGet, lmsTableUpdate, lmsTableDelete } from "@/lib/lms/admin-tables";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return lmsTableGet(req, "pathways", id);
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return lmsTableUpdate(req, "pathways", id);
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return lmsTableDelete(req, "pathways", id);
}
