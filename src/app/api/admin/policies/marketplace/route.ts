import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// F4 · Policy Management + H1 · Policy Authoring + H3 · Acceptance Tracking
// — the ADMIN authoring side of marketplace seller policies.
//
// Three different things are called "policies" on this platform; this route
// is ONLY the third:
//   1. Document Center articles — authored at /admin/docs.
//   2. SITE policies (public.policies, the legal pages) — edited in place
//      via /api/admin/policies. Separate store; never touched here.
//   3. MARKETPLACE SELLER POLICIES (public.seller_policies) — the
//      governance rules sellers read and accept. Stores (verified live via
//      information_schema 2026-10-14; every one of them carries ONLY a
//      primary key — no CHECKs, no FKs, no uniques — so the vocabularies
//      and integrity below are enforced by this writer):
//        seller_policies           registry: slug/title/category/scope/
//                                  precedence/status/current_version/
//                                  requires_acceptance/effective_at
//        seller_policy_versions    the body lives HERE (version, body,
//                                  change_notes, published_by, published_at;
//                                  published_at NULL = unpublished draft)
//        seller_policy_acceptances seller accepts land here (policy_id,
//                                  version, audience, seller_id, user_id)
//        seller_policy_precedence  F4 precedence matrix as DATA:
//                                  rule_key -> winner_scope
//
// The seller consumption contract (data graph H3; seller portal's
// /api/seller/policies): a policy is acceptable exactly when
// status = 'published' under the seller's tenant, at its current_version,
// with the current version's body; acceptance dedupes on
// (tenant, seller, policy, version). Status vocabulary written here is
// exactly {draft, published} (column default + the seller read) — nothing
// else is ever stamped. Scope vocabulary: platform | tenant | seller
// (the column default is 'platform'; the three layers are Sunny's policy
// model). Precedence is data — a per-policy integer plus the per-rule
// winner store — no global order is invented.
//
// H1's Review queue / Legal sign-off leaves have NO fields on these
// stores (no reviewer or sign-off state exists) — publish is
// draft -> published directly; the review/sign-off workflow is a named
// schema gap, not faked here.
//
// Gate: "policies" — the module the sibling policy routes use.
// Tenancy: tenant_id is a predicate in every statement; authored rows are
// born under the acting tenant (marketplace principle: policy config is
// per-tenant, never a global lifted from the first tenant).
// ---------------------------------------------------------------------------

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const SCOPES = ["platform", "tenant", "seller"] as const

const POLICY_COLS = `
  p.id, p.slug, p.title, p.category, p.scope, p.precedence, p.status,
  p.current_version, p.requires_acceptance, p.effective_at,
  p.created_by_staff_id, p.created_at, p.updated_at
`

const POLICY_COLS_PLAIN = `
  id, slug, title, category, scope, precedence, status,
  current_version, requires_acceptance, effective_at,
  created_by_staff_id, created_at, updated_at
`

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : ""
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
}

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("policies", "read")
  if (denied) return denied
  const tenant = resolveTenantId(req)
  const id = (req.nextUrl.searchParams.get("id") || "").trim()

  const out = await withPg(async (c) => {
    const policies = (
      await c.query(
        `SELECT ${POLICY_COLS},
                (SELECT count(*)::int FROM public.seller_policy_acceptances a
                  WHERE a.tenant_id = p.tenant_id AND a.policy_id = p.id
                ) AS acceptance_count,
                EXISTS (
                  SELECT 1 FROM public.seller_policy_versions v
                   WHERE v.tenant_id = p.tenant_id AND v.policy_id = p.id
                     AND v.version = p.current_version + 1
                     AND v.published_at IS NULL
                ) AS has_draft
           FROM public.seller_policies p
          WHERE p.tenant_id = $1
          ORDER BY p.precedence ASC, p.title ASC
          LIMIT 200`,
        [tenant],
      )
    ).rows
    const precedence = (
      await c.query(
        `SELECT id, rule_key, winner_scope, notes, updated_by_staff_id,
                created_at, updated_at
           FROM public.seller_policy_precedence
          WHERE tenant_id = $1
          ORDER BY rule_key ASC
          LIMIT 200`,
        [tenant],
      )
    ).rows
    const acceptances = (
      await c.query(
        `SELECT a.id, a.policy_id, p.title AS policy_title, a.version,
                a.audience, a.seller_id,
                s.display_name AS seller_display_name,
                a.user_id, a.accepted_at
           FROM public.seller_policy_acceptances a
           JOIN public.seller_policies p
             ON p.id = a.policy_id AND p.tenant_id = a.tenant_id
           LEFT JOIN public.sellers s ON s.id = a.seller_id
          WHERE a.tenant_id = $1
          ORDER BY a.accepted_at DESC
          LIMIT 100`,
        [tenant],
      )
    ).rows

    let policy: Record<string, unknown> | null = null
    let versions: unknown[] = []
    if (id) {
      if (!UUID_RE.test(id)) return { error: "Policy not found", status: 404 }
      policy =
        policies.find((p: Record<string, unknown>) => p.id === id) ?? null
      if (!policy) return { error: "Policy not found", status: 404 }
      versions = (
        await c.query(
          `SELECT id, version, body, change_notes, published_by,
                  published_at, created_at
             FROM public.seller_policy_versions
            WHERE tenant_id = $1 AND policy_id = $2::uuid
            ORDER BY version DESC`,
          [tenant, id],
        )
      ).rows
    }
    return { policies, precedence, acceptances, policy, versions }
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  if ("error" in out) {
    return NextResponse.json({ error: out.error }, { status: out.status || 400 })
  }
  return NextResponse.json(out)
}

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("policies", "write")
  if (denied) return denied
  const b = await req.json().catch(() => ({}))
  const tenant = resolveTenantId(req)
  const actorId = await getActorIdFromRequest(req).catch(() => null)
  const ipAddress = requestIp(req)
  const action = typeof b.action === "string" ? b.action : ""

  const fail = (error: string, status = 400) =>
    NextResponse.json({ error }, { status })

  // Action callbacks return either a success object or { error, status }.
  const errOf = (r: unknown): { error: string; status: number } | null =>
    r && typeof r === "object" && "error" in r
      ? {
          error: String((r as { error?: unknown }).error ?? "Action failed"),
          status: Number((r as { status?: unknown }).status) || 400,
        }
      : null

  // The acting staff row in this tenant (created_by / updated_by stamps).
  const staffIdOf = async (
    c: { query: (t: string, p?: unknown[]) => Promise<{ rows: any[] }> },
  ): Promise<string | null> => {
    if (!actorId || !UUID_RE.test(actorId)) return null
    const { rows } = await c.query(
      `SELECT id FROM public.crm_staff
        WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
      [tenant, actorId],
    )
    return rows[0]?.id ?? null
  }

  const loadPolicy = async (
    c: { query: (t: string, p?: unknown[]) => Promise<{ rows: any[] }> },
    policyId: string,
  ) => {
    const { rows } = await c.query(
      `SELECT ${POLICY_COLS} FROM public.seller_policies p
        WHERE p.tenant_id = $1 AND p.id = $2::uuid LIMIT 1`,
      [tenant, policyId],
    )
    return rows[0] ?? null
  }

  // ---- Create a draft policy + its v1 working draft ----------------------
  if (action === "create_policy") {
    const title = str(b.title, 200)
    const category = str(b.category, 120)
    const body = typeof b.body === "string" ? b.body.trim() : ""
    const changeNotes = str(b.change_notes, 2000)
    const scope = str(b.scope, 40) || "platform"
    if (!title) return fail("Title is required")
    if (!category) return fail("Category is required")
    if (!body) return fail("Body is required — a policy without text governs nothing")
    if (!(SCOPES as readonly string[]).includes(scope)) {
      return fail(`Scope must be one of: ${SCOPES.join(", ")}`)
    }
    const precedence = Number.isFinite(Number(b.precedence))
      ? Math.trunc(Number(b.precedence))
      : 100
    const requiresAcceptance =
      typeof b.requires_acceptance === "boolean" ? b.requires_acceptance : true
    const slug = slugify(str(b.slug, 120) || title)
    if (!slug) return fail("Slug is required")

    const result = await withPg(async (c) => {
      const dupe = await c.query(
        `SELECT id FROM public.seller_policies
          WHERE tenant_id = $1 AND slug = $2 LIMIT 1`,
        [tenant, slug],
      )
      if (dupe.rows[0]) {
        return {
          error: `A policy with slug "${slug}" already exists for this tenant`,
          status: 400,
        }
      }
      const staffId = await staffIdOf(c)
      const { rows } = await c.query(
        `INSERT INTO public.seller_policies
           (tenant_id, slug, title, category, scope, precedence, status,
            current_version, requires_acceptance, created_by_staff_id)
         VALUES ($1, $2, $3, $4, $5, $6, 'draft', 0, $7, $8::uuid)
         RETURNING ${POLICY_COLS_PLAIN}`,
        [tenant, slug, title, category, scope, precedence, requiresAcceptance, staffId],
      )
      const policy = rows[0]
      await c.query(
        `INSERT INTO public.seller_policy_versions
           (tenant_id, policy_id, version, body, change_notes)
         VALUES ($1, $2::uuid, 1, $3, $4)`,
        [tenant, policy.id, body, changeNotes || null],
      )
      await writeSellerAudit(c, {
        tenantId: tenant,
        actorId,
        ipAddress,
        action: "policy.created",
        entityType: "seller_policy",
        entityId: policy.id,
        afterState: { slug, title, category, scope, precedence, status: "draft", version: 1 },
      })
      return { ok: true, policy }
    })
    if (!result) return fail("Database unavailable", 503)
    const err = errOf(result)
    if (err) return fail(err.error, err.status)
    return NextResponse.json(result, { status: 201 })
  }

  // ---- Edit metadata and/or the working draft body -----------------------
  if (action === "update_policy") {
    const policyId = str(b.id, 40)
    if (!UUID_RE.test(policyId)) return fail("Missing policy id")
    const hasBody = typeof b.body === "string"
    const body = hasBody ? (b.body as string).trim() : ""
    if (hasBody && !body) return fail("Body cannot be emptied")
    const changeNotes = str(b.change_notes, 2000)

    const result = await withPg(async (c) => {
      const policy = await loadPolicy(c, policyId)
      if (!policy) return { error: "Policy not found", status: 404 }

      const sets: string[] = []
      const params: unknown[] = [tenant, policyId]
      const push = (col: string, v: unknown) => {
        params.push(v)
        sets.push(`${col} = $${params.length}`)
      }
      if (typeof b.title === "string" && str(b.title, 200)) push("title", str(b.title, 200))
      if (typeof b.category === "string" && str(b.category, 120)) push("category", str(b.category, 120))
      if (typeof b.scope === "string" && str(b.scope, 40)) {
        const scope = str(b.scope, 40)
        if (!(SCOPES as readonly string[]).includes(scope)) {
          return { error: `Scope must be one of: ${SCOPES.join(", ")}`, status: 400 }
        }
        push("scope", scope)
      }
      if (b.precedence !== undefined && Number.isFinite(Number(b.precedence))) {
        push("precedence", Math.trunc(Number(b.precedence)))
      }
      if (typeof b.requires_acceptance === "boolean") {
        push("requires_acceptance", b.requires_acceptance)
      }
      if (sets.length > 0) {
        await c.query(
          `UPDATE public.seller_policies SET ${sets.join(", ")}, updated_at = now()
            WHERE tenant_id = $1 AND id = $2::uuid`,
          params,
        )
      }

      let draftVersion: number | null = null
      if (hasBody || changeNotes) {
        const nextVersion = Number(policy.current_version ?? 0) + 1
        const { rows: draftRows } = await c.query(
          `SELECT id, published_at FROM public.seller_policy_versions
            WHERE tenant_id = $1 AND policy_id = $2::uuid AND version = $3
            LIMIT 1`,
          [tenant, policyId, nextVersion],
        )
        const draft = draftRows[0]
        if (draft && draft.published_at == null) {
          await c.query(
            `UPDATE public.seller_policy_versions
                SET body = CASE WHEN $4 THEN $5 ELSE body END,
                    change_notes = CASE WHEN $6 <> '' THEN $6 ELSE change_notes END
              WHERE tenant_id = $1 AND policy_id = $2::uuid AND version = $3`,
            [tenant, policyId, nextVersion, hasBody, body, changeNotes],
          )
        } else if (hasBody) {
          await c.query(
            `INSERT INTO public.seller_policy_versions
               (tenant_id, policy_id, version, body, change_notes)
             VALUES ($1, $2::uuid, $3, $4, $5)`,
            [tenant, policyId, nextVersion, body, changeNotes || null],
          )
        }
        draftVersion = nextVersion
      }

      await writeSellerAudit(c, {
        tenantId: tenant,
        actorId,
        ipAddress,
        action: "policy.updated",
        entityType: "seller_policy",
        entityId: policyId,
        beforeState: {
          title: policy.title, category: policy.category, scope: policy.scope,
          precedence: policy.precedence, status: policy.status,
          current_version: policy.current_version,
        },
        afterState: { draft_version: draftVersion, fields: sets.length },
      })
      return { ok: true, policy: await loadPolicy(c, policyId) }
    })
    if (!result) return fail("Database unavailable", 503)
    const err = errOf(result)
    if (err) return fail(err.error, err.status)
    return NextResponse.json(result)
  }

  // ---- Publish the working draft (H1 Publish) -----------------------------
  if (action === "publish_policy") {
    const policyId = str(b.id, 40)
    if (!UUID_RE.test(policyId)) return fail("Missing policy id")
    const result = await withPg(async (c) => {
      const policy = await loadPolicy(c, policyId)
      if (!policy) return { error: "Policy not found", status: 404 }
      if (policy.status === "published") {
        return { error: "Policy is already published", status: 400 }
      }
      const nextVersion = Number(policy.current_version ?? 0) + 1
      const { rows: draftRows } = await c.query(
        `SELECT id, version FROM public.seller_policy_versions
          WHERE tenant_id = $1 AND policy_id = $2::uuid AND version = $3
            AND published_at IS NULL
          LIMIT 1`,
        [tenant, policyId, nextVersion],
      )
      let version = Number(policy.current_version ?? 0)
      if (draftRows[0]) {
        await c.query(
          `UPDATE public.seller_policy_versions
              SET published_at = now(), published_by = $4
            WHERE tenant_id = $1 AND policy_id = $2::uuid AND version = $3`,
          [tenant, policyId, nextVersion, actorId || null],
        )
        version = nextVersion
      } else if (version < 1) {
        return { error: "Policy has no version to publish", status: 400 }
      }
      const { rows } = await c.query(
        `UPDATE public.seller_policies
            SET status = 'published', current_version = $3,
                effective_at = COALESCE(effective_at, now()), updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING ${POLICY_COLS_PLAIN}`,
        [tenant, policyId, version],
      )
      await writeSellerAudit(c, {
        tenantId: tenant,
        actorId,
        ipAddress,
        action: "policy.published",
        entityType: "seller_policy",
        entityId: policyId,
        beforeState: { status: policy.status, current_version: policy.current_version },
        afterState: { status: "published", version, slug: policy.slug },
      })
      return { ok: true, policy: rows[0] }
    })
    if (!result) return fail("Database unavailable", 503)
    const err = errOf(result)
    if (err) return fail(err.error, err.status)
    return NextResponse.json(result)
  }

  // ---- Unpublish (back to draft; leaves the seller read immediately) -----
  if (action === "unpublish_policy") {
    const policyId = str(b.id, 40)
    if (!UUID_RE.test(policyId)) return fail("Missing policy id")
    const result = await withPg(async (c) => {
      const policy = await loadPolicy(c, policyId)
      if (!policy) return { error: "Policy not found", status: 404 }
      if (policy.status !== "published") {
        return { error: "Policy is not published", status: 400 }
      }
      const { rows } = await c.query(
        `UPDATE public.seller_policies
            SET status = 'draft', updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING ${POLICY_COLS_PLAIN}`,
        [tenant, policyId],
      )
      await writeSellerAudit(c, {
        tenantId: tenant,
        actorId,
        ipAddress,
        action: "policy.unpublished",
        entityType: "seller_policy",
        entityId: policyId,
        beforeState: { status: "published", current_version: policy.current_version },
        afterState: { status: "draft", slug: policy.slug },
      })
      return { ok: true, policy: rows[0] }
    })
    if (!result) return fail("Database unavailable", 503)
    const err = errOf(result)
    if (err) return fail(err.error, err.status)
    return NextResponse.json(result)
  }

  // ---- F4 precedence matrix: set a rule's winning scope -------------------
  if (action === "set_precedence") {
    const ruleKey = str(b.rule_key, 120)
    const winnerScope = str(b.winner_scope, 40)
    const notes = str(b.notes, 1000)
    if (!ruleKey) return fail("Rule key is required")
    if (!(SCOPES as readonly string[]).includes(winnerScope)) {
      return fail(`Winner scope must be one of: ${SCOPES.join(", ")}`)
    }
    const result = await withPg(async (c) => {
      const staffId = await staffIdOf(c)
      const { rows: existing } = await c.query(
        `SELECT id, winner_scope FROM public.seller_policy_precedence
          WHERE tenant_id = $1 AND rule_key = $2 LIMIT 1`,
        [tenant, ruleKey],
      )
      let row: Record<string, unknown>
      if (existing[0]) {
        const { rows } = await c.query(
          `UPDATE public.seller_policy_precedence
              SET winner_scope = $3, notes = $4, updated_by_staff_id = $5::uuid,
                  updated_at = now()
            WHERE tenant_id = $1 AND rule_key = $2
            RETURNING id, rule_key, winner_scope, notes, updated_by_staff_id, updated_at`,
          [tenant, ruleKey, winnerScope, notes || null, staffId],
        )
        row = rows[0]
      } else {
        const { rows } = await c.query(
          `INSERT INTO public.seller_policy_precedence
             (tenant_id, rule_key, winner_scope, notes, updated_by_staff_id)
           VALUES ($1, $2, $3, $4, $5::uuid)
           RETURNING id, rule_key, winner_scope, notes, updated_by_staff_id, updated_at`,
          [tenant, ruleKey, winnerScope, notes || null, staffId],
        )
        row = rows[0]
      }
      await writeSellerAudit(c, {
        tenantId: tenant,
        actorId,
        ipAddress,
        action: "policy_precedence.set",
        entityType: "seller_policy_precedence",
        entityId: row.id as string,
        beforeState: existing[0] ? { winner_scope: existing[0].winner_scope } : null,
        afterState: { rule_key: ruleKey, winner_scope: winnerScope },
      })
      return { ok: true, precedence: row }
    })
    if (!result) return fail("Database unavailable", 503)
    return NextResponse.json(result)
  }

  // ---- F4 precedence matrix: remove a rule --------------------------------
  if (action === "delete_precedence") {
    const ruleKey = str(b.rule_key, 120)
    if (!ruleKey) return fail("Rule key is required")
    const result = await withPg(async (c) => {
      const { rows } = await c.query(
        `DELETE FROM public.seller_policy_precedence
          WHERE tenant_id = $1 AND rule_key = $2
          RETURNING id, winner_scope`,
        [tenant, ruleKey],
      )
      if (!rows[0]) return { error: "Precedence rule not found", status: 404 }
      await writeSellerAudit(c, {
        tenantId: tenant,
        actorId,
        ipAddress,
        action: "policy_precedence.removed",
        entityType: "seller_policy_precedence",
        entityId: rows[0].id,
        beforeState: { rule_key: ruleKey, winner_scope: rows[0].winner_scope },
      })
      return { ok: true }
    })
    if (!result) return fail("Database unavailable", 503)
    const err = errOf(result)
    if (err) return fail(err.error, err.status)
    return NextResponse.json(result)
  }

  return fail("Unknown action")
}
