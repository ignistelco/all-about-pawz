import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { pgExec, pgQuery } from "@/lib/pg";
import { resolveTenantId } from "@/lib/admin-api";
import {
  getEmailProviderSettings,
  invalidateEmailProviderSettings,
  maskKey,
} from "@/lib/email/provider-settings";
import { sendEmail } from "@/lib/email";
import { simpleEmail } from "@/lib/email/design";

// GET /api/admin/settings/email — email provider config for the active tenant.
// Secret VALUES are never returned; only a configured flag + last-4 mask.
export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("administration", "read");
  if (gate) return gate;

  try {
    const tid = resolveTenantId(req);
    const s = await getEmailProviderSettings(tid);
    let fromEmail: string | null = null;
    let fromName: string | null = null;
    let fromDomain: string | null = null;
    if (s.tableExists) {
      try {
        const rows = await pgQuery<Record<string, unknown>>(
          `SELECT from_email, from_name, from_domain FROM franchise_email_settings WHERE tenant_id = $1::uuid LIMIT 1`,
          [tid],
        );
        const r = rows[0];
        fromEmail = (r?.from_email as string) || null;
        fromName = (r?.from_name as string) || null;
        fromDomain = (r?.from_domain as string) || null;
      } catch {
        /* table read failed — flags below still honest */
      }
    }
    return NextResponse.json({
      ok: true,
      tableExists: s.tableExists,
      configured: s.resendApiKey !== null,
      hasOwnRow: s.hasOwnRow,
      keyMasked: maskKey(s.resendApiKey),
      from: s.from,
      fromEmail,
      fromName,
      fromDomain,
      templatesLocked: true,
      templateNote:
        "Email templates are brand-controlled by All About Pawz. Franchisees supply their own Resend key and from address; the templates themselves cannot be edited.",
    });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to load email settings" },
      { status: 500 },
    );
  }
}

// PUT /api/admin/settings/email — upsert the active tenant's row.
// Body: { resend_api_key?, from_email?, from_name?, from_domain? }
// Blank resend_api_key keeps the stored value (never returned in full).
export async function PUT(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;

  try {
    const tid = resolveTenantId(req);
    const body = (await req.json()) as Record<string, unknown>;
    const str = (v: unknown) => {
      const s = typeof v === "string" ? v : v == null ? "" : String(v);
      return s.trim();
    };

    const key = str(body.resend_api_key);
    const fromEmail = str(body.from_email);
    const fromName = str(body.from_name);
    const fromDomain = str(body.from_domain);

    if (fromEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fromEmail)) {
      return NextResponse.json({ ok: false, error: "Invalid from_email format" }, { status: 400 });
    }
    if (key && !key.startsWith("re_")) {
      return NextResponse.json(
        { ok: false, error: "Resend API keys start with re_" },
        { status: 400 },
      );
    }

    // Upsert: key only overwritten when a new one was typed.
    const updated = await pgExec(
      `UPDATE franchise_email_settings SET
         resend_api_key = CASE WHEN $2 = '' THEN resend_api_key ELSE $2 END,
         from_email = CASE WHEN $3 = '' THEN from_email ELSE $3 END,
         from_name = CASE WHEN $4 = '' THEN from_name ELSE $4 END,
         from_domain = CASE WHEN $5 = '' THEN from_domain ELSE $5 END,
         updated_at = now()
       WHERE tenant_id = $1::uuid`,
      [tid, key, fromEmail, fromName, fromDomain],
    );
    if (updated === 0) {
      await pgExec(
        `INSERT INTO franchise_email_settings (tenant_id, resend_api_key, from_email, from_name, from_domain)
         VALUES ($1::uuid, NULLIF($2,''), NULLIF($3,''), NULLIF($4,''), NULLIF($5,''))`,
        [tid, key, fromEmail, fromName, fromDomain],
      );
    }

    invalidateEmailProviderSettings(tid);
    return NextResponse.json({ ok: true, saved: true });
  } catch (e: any) {
    const msg = String(e?.message || "Save failed");
    if (/42P01|does not exist/i.test(msg)) {
      return NextResponse.json(
        {
          ok: false,
          error: "franchise_email_settings table does not exist — run franchise-email-settings.sql in Supabase SQL Editor first",
        },
        { status: 503 },
      );
    }
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

// POST /api/admin/settings/email?action=test — send a test email through the
// active tenant's provider. Body: { to }.
export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;

  try {
    const action = new URL(req.url).searchParams.get("action");
    if (action !== "test") {
      return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
    }
    const tid = resolveTenantId(req);
    const body = (await req.json()) as Record<string, unknown>;
    const to = String(body.to || "").trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
      return NextResponse.json({ ok: false, error: "Invalid recipient email" }, { status: 400 });
    }

    const provider = await getEmailProviderSettings(tid);
    if (!provider.resendApiKey) {
      return NextResponse.json(
        { ok: false, error: "No Resend key configured for this tenant" },
        { status: 400 },
      );
    }

    const result = await sendEmail({
      to,
      template: "admin/email_test",
      subject: "Test email from All About Pawz",
      html: simpleEmail({
        eyebrowText: "Email settings",
        heading: "Your email provider is working",
        paragraphs: [
          "This is a test email sent through this tenant's Resend configuration.",
          `It was sent from ${provider.from}.`,
        ],
        note: "Templates are brand-controlled by All About Pawz.",
      }),
      tenantId: tid,
    });

    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error || "Send failed" }, { status: 502 });
    }
    return NextResponse.json({ ok: true, messageId: result.messageId });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "Test failed" }, { status: 500 });
  }
}
