import { NextResponse } from "next/server";
import { getArticleBySlugForSite } from "@/lib/docs-center";

export const dynamic = "force-dynamic";

// GET /api/docs/article?slug=setting-up-resend-key — one published article.
// Bound to the host-resolved tenant with master fallback (S5).
// 404 when missing or the table doesn't exist yet.
export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get("slug") || "";
  if (!slug) return NextResponse.json({ error: "slug is required" }, { status: 400 });
  const article = await getArticleBySlugForSite(slug);
  if (!article) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ data: article });
}
