// ============================================================================
// /shared/[token] — the public resolver for Learn share links
// (Customer Portal Tree §6.16.14.1). A share link is only real if it
// resolves: this page looks the token up in lms.shared_links, honors
// is_active + expiry, counts the view, and renders the shared
// resource read-only — a note's text, a reading list with its items,
// or a notebook page. Anything else (unknown token, deactivated,
// expired) renders the honest unavailable state. Tokens are never
// listed or exposed anywhere else; creating one returns it once.
// ============================================================================

import { pgQuery } from "@/lib/pg";

export const dynamic = "force-dynamic";

const str = (v: unknown): string | null => (v == null ? null : String(v));

function fmtDate(v: unknown): string | null {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-2xl p-6 md:p-10">
      <p className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-primary">
        All About Pawz · Learning Center
      </p>
      {children}
    </main>
  );
}

export default async function SharedResourcePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const safeToken = String(token || "").slice(0, 128);

  const linkRows = await pgQuery<Record<string, any>>(
    `SELECT id, resource_type, resource_id, access_level, expires_at,
            is_active, created_at
       FROM lms.shared_links
      WHERE share_token = $1
      LIMIT 1`,
    [safeToken],
  ).catch(() => [] as Record<string, any>[]);
  const link = linkRows[0];

  if (!link || !link.is_active) {
    return (
      <Shell>
        <h1 className="mt-3 text-[24px] font-semibold text-foreground">
          This link isn&apos;t available
        </h1>
        <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
          The shared link may have been turned off or never existed. Ask
          the person who shared it for a new link.
        </p>
      </Shell>
    );
  }
  if (link.expires_at && new Date(link.expires_at as any).getTime() < Date.now()) {
    return (
      <Shell>
        <h1 className="mt-3 text-[24px] font-semibold text-foreground">
          This link has expired
        </h1>
        <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
          The person who shared it set an expiry date that has passed.
          Ask them for a fresh link if you still need access.
        </p>
      </Shell>
    );
  }

  await pgQuery(
    `UPDATE lms.shared_links SET current_views = COALESCE(current_views, 0) + 1
      WHERE id = $1`,
    [String(link.id)],
  ).catch(() => []);

  const resourceType = str(link.resource_type);
  const resourceId = String(link.resource_id);

  if (resourceType === "note") {
    const rows = await pgQuery<Record<string, any>>(
      `SELECT note_body, updated_at FROM lms.learner_notes WHERE id = $1::uuid LIMIT 1`,
      [resourceId],
    ).catch(() => [] as Record<string, any>[]);
    const note = rows[0];
    if (!note) {
      return (
        <Shell>
          <h1 className="mt-3 text-[24px] font-semibold text-foreground">Shared note unavailable</h1>
          <p className="mt-2 text-[14px] text-muted-foreground">The note behind this link is gone.</p>
        </Shell>
      );
    }
    const body = str(note.note_body) ?? "";
    const firstLine = body.split("\n").map((s) => s.trim()).find(Boolean);
    return (
      <Shell>
        <h1 className="mt-3 text-[24px] font-semibold leading-snug text-foreground">
          {firstLine || "Shared note"}
        </h1>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          Shared note{fmtDate(note.updated_at) ? ` · Updated ${fmtDate(note.updated_at)}` : ""}
        </p>
        <article className="mt-5 rounded-xl border bg-card p-6 shadow-sm">
          <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed text-foreground/90">{body}</p>
        </article>
      </Shell>
    );
  }

  if (resourceType === "reading_list") {
    const [listRows, itemRows] = await Promise.all([
      pgQuery<Record<string, any>>(
        `SELECT name, description FROM lms.reading_lists WHERE id = $1::uuid LIMIT 1`,
        [resourceId],
      ).catch(() => [] as Record<string, any>[]),
      pgQuery<Record<string, any>>(
        `SELECT i.title AS own_title, ci.title AS item_title, i.item_type
           FROM lms.reading_list_items i
           LEFT JOIN lms.content_library_items ci ON ci.id = i.content_item_id
          WHERE i.reading_list_id = $1::uuid
          ORDER BY i.sort_order LIMIT 200`,
        [resourceId],
      ).catch(() => [] as Record<string, any>[]),
    ]);
    const list = listRows[0];
    if (!list) {
      return (
        <Shell>
          <h1 className="mt-3 text-[24px] font-semibold text-foreground">Shared list unavailable</h1>
          <p className="mt-2 text-[14px] text-muted-foreground">The reading list behind this link is gone.</p>
        </Shell>
      );
    }
    return (
      <Shell>
        <h1 className="mt-3 text-[24px] font-semibold leading-snug text-foreground">
          {str(list.name) || "Shared reading list"}
        </h1>
        {str(list.description) && (
          <p className="mt-1.5 text-[13.5px] text-muted-foreground">{str(list.description)}</p>
        )}
        <div className="mt-5 space-y-2.5">
          {itemRows.length === 0 ? (
            <p className="text-[13.5px] text-muted-foreground">This list is empty.</p>
          ) : (
            itemRows.map((r, i) => (
              <article key={i} className="rounded-xl border bg-card px-5 py-4 shadow-sm">
                <p className="text-[14px] font-semibold text-foreground">
                  {str(r.own_title) || str(r.item_title) || "Untitled item"}
                </p>
                {str(r.item_type) && (
                  <p className="mt-0.5 text-[11.5px] uppercase tracking-wide text-muted-foreground">
                    {String(str(r.item_type)).replace(/_/g, " ")}
                  </p>
                )}
              </article>
            ))
          )}
        </div>
      </Shell>
    );
  }

  if (resourceType === "notebook_page") {
    const rows = await pgQuery<Record<string, any>>(
      `SELECT title, page_type, updated_at FROM lms.notebook_pages WHERE id = $1::uuid LIMIT 1`,
      [resourceId],
    ).catch(() => [] as Record<string, any>[]);
    const page = rows[0];
    if (!page) {
      return (
        <Shell>
          <h1 className="mt-3 text-[24px] font-semibold text-foreground">Shared page unavailable</h1>
          <p className="mt-2 text-[14px] text-muted-foreground">The notebook page behind this link is gone.</p>
        </Shell>
      );
    }
    return (
      <Shell>
        <h1 className="mt-3 text-[24px] font-semibold leading-snug text-foreground">
          {str(page.title) || "Shared notebook page"}
        </h1>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          Shared notebook page
          {str(page.page_type) ? ` · ${String(str(page.page_type)).replace(/_/g, " ")}` : ""}
          {fmtDate(page.updated_at) ? ` · Updated ${fmtDate(page.updated_at)}` : ""}
        </p>
        <article className="mt-5 rounded-xl border bg-card p-6 shadow-sm">
          <p className="text-[13.5px] leading-relaxed text-muted-foreground">
            This notebook page was shared with you. Its contents live in
            the owner&apos;s notebook inside the Learning Center.
          </p>
        </article>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="mt-3 text-[24px] font-semibold text-foreground">Shared resource</h1>
      <p className="mt-2 text-[14px] text-muted-foreground">
        This kind of resource can&apos;t be previewed outside the Learning
        Center yet.
      </p>
    </Shell>
  );
}
