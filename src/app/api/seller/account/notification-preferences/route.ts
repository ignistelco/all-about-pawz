import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import {
  isValidNotificationEmail,
  readSellerNotificationEmail,
  writeSellerNotificationEmail,
} from "@/lib/sellers/notification-email";

export const dynamic = "force-dynamic";

// GET/POST /api/seller/account/notification-preferences (§12.5) — the
// seller's own notification preferences, stored one row per seller in
// public.seller_notification_preferences (migration
// 20261093_seller_notification_preferences, applied live — verified
// against the catalog 2026-10-16).
//
// The store is created by that migration; until the parent applies it,
// both verbs answer 503 { code: "preferences_store_missing" } so the
// page can degrade to the honest channels report instead of pretending
// a toggle saved. Defaults (the migration's column defaults) are what
// GET returns when the seller has never saved preferences.

const FIELDS = [
  "channel_in_portal",
  "channel_email",
  "channel_sms",
  "event_orders",
  "event_payments",
  "event_governance",
  "event_policies",
  "event_listings",
  "event_account",
] as const;
type PrefField = (typeof FIELDS)[number];

const DEFAULTS: Record<PrefField, boolean> = {
  channel_in_portal: true,
  channel_email: true,
  channel_sms: false,
  event_orders: true,
  event_payments: true,
  event_governance: true,
  event_policies: true,
  event_listings: true,
  event_account: true,
};

function isMissingTable(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  const msg = e instanceof Error ? e.message : String(e);
  return code === "42P01" || /seller_notification_preferences/.test(msg) && /does not exist/.test(msg);
}

function missingStore() {
  return NextResponse.json(
    {
      error:
        "Notification preferences are not available yet — the preferences store (migration 20261093) has not been applied to the database.",
      code: "preferences_store_missing",
    },
    { status: 503 },
  );
}

function shape(row: Record<string, unknown> | null) {
  const prefs = { ...DEFAULTS };
  if (row) {
    for (const f of FIELDS) if (typeof row[f] === "boolean") prefs[f] = row[f] as boolean;
  }
  return prefs;
}

export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const out = await withPg(async (c) => {
      const res = await c.query(
        `SELECT * FROM public.seller_notification_preferences
          WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
        [tenant, sellerId],
      );
      // The notification ADDRESS rides alongside the toggles: it
      // lives in app_settings (see lib/sellers/notification-email),
      // not in this boolean-only table.
      const notificationEmail = await readSellerNotificationEmail(c, sellerId);
      return {
        row: (res.rows[0] as Record<string, unknown>) || null,
        notificationEmail,
      };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({
      preferences: shape(out.row),
      notificationEmail: out.notificationEmail,
      saved: !!out.row,
    });
  } catch (e) {
    if (isMissingTable(e)) return missingStore();
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load preferences" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const incoming: Partial<Record<PrefField, boolean>> = {};
    for (const f of FIELDS) {
      if (typeof body[f] === "boolean") incoming[f] = body[f] as boolean;
    }
    // The notification address: the key's PRESENCE is the signal —
    // a string sets it, an empty string or null clears it back to
    // the account email on the seller record.
    const hasEmailField = Object.prototype.hasOwnProperty.call(body, "notificationEmail");
    let notificationEmail: string | null = null;
    if (hasEmailField) {
      const raw = body.notificationEmail;
      if (raw === null || (typeof raw === "string" && raw.trim() === "")) {
        notificationEmail = null;
      } else if (typeof raw === "string" && isValidNotificationEmail(raw.trim().toLowerCase())) {
        notificationEmail = raw.trim().toLowerCase();
      } else {
        return NextResponse.json(
          { error: "notificationEmail must be a valid email address (or empty to clear it)" },
          { status: 400 },
        );
      }
    }
    if (Object.keys(incoming).length === 0 && !hasEmailField) {
      return NextResponse.json(
        { error: "Supply at least one boolean preference field" },
        { status: 400 },
      );
    }

    const out = await withPg(async (c) => {
      const existing = await c.query(
        `SELECT * FROM public.seller_notification_preferences
          WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
        [tenant, sellerId],
      );
      const merged = { ...shape((existing.rows[0] as Record<string, unknown>) || null), ...incoming };
      const values = FIELDS.map((f) => merged[f]);
      const res = await c.query(
        `INSERT INTO public.seller_notification_preferences
           (tenant_id, seller_id, ${FIELDS.join(", ")})
         VALUES ($1, $2::uuid, ${FIELDS.map((_, i) => `$${i + 3}`).join(", ")})
         ON CONFLICT (tenant_id, seller_id)
         DO UPDATE SET ${FIELDS.map((f) => `${f} = EXCLUDED.${f}`).join(", ")}, updated_at = now()
         RETURNING *`,
        [tenant, sellerId, ...values],
      );
      const row = res.rows[0] as Record<string, unknown>;
      if (hasEmailField) {
        await writeSellerNotificationEmail(c, sellerId, notificationEmail);
      }
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "account.notification_preferences_saved",
        entityType: "seller_notification_preferences",
        entityId: String(row.id),
        afterState: { ...merged, ...(hasEmailField ? { notificationEmail } : {}) },
        ipAddress: requestIp(req),
      });
      return { row, notificationEmail: hasEmailField ? notificationEmail : undefined };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({
      ok: true,
      preferences: shape(out.row),
      ...(out.notificationEmail !== undefined ? { notificationEmail: out.notificationEmail } : {}),
      saved: true,
    });
  } catch (e) {
    if (isMissingTable(e)) return missingStore();
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save preferences" },
      { status: 500 },
    );
  }
}
