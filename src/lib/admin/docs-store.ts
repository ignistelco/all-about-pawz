// Shared helpers for /api/admin/docs/* routes (Document Center management).
// Detects the "schema not run yet" state so every route degrades to an
// honest 503 instead of a 500.

export const DOCS_SCHEMA_MSG =
  "The Document Center tables are missing — run the Document Center schema in Supabase first.";

export function isMissingTable(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  const msg = e instanceof Error ? e.message : String(e);
  return code === "42P01" || (/doc_\w+/i.test(msg) && /does not exist/i.test(msg));
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/['']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}
