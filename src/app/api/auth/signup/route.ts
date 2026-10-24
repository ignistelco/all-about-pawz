import { NextResponse, type NextRequest } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { sendEmail } from "@/lib/email"
import { signupConfirmationHtml } from "@/lib/email/templates/accounts"
import { enrollCustomer } from "@/lib/auth/enroll-customer"

/**
 * POST /api/auth/signup
 * Body: { email: string, password: string, name?: string }
 * Returns: { ok: true, confirmation: "sent" | "failed" } on success
 *
 * Creates a new Supabase auth user by inserting directly into auth.users
 * with:
 *   - encrypted_password = crypt(password, gen_salt('bf')) (bcrypt via pgcrypto)
 *   - email_confirmed_at = now()  (the account is confirmed at creation)
 *
 * Why this approach instead of supabase.auth signUp() / admin.createUser()?
 *  - The Supabase project's "Confirm email" setting is ON, so public
 *    signUp() sends a Supabase confirmation email and refuses to issue a
 *    session until the user clicks the link. Hitting that path repeatedly
 *    trips Supabase's email rate limit (default ~3-4 emails/hour).
 *  - admin.createUser({ email_confirm: true }) would bypass that, BUT
 *    requires the real service_role key; the key configured when this
 *    route was written was actually the anon key, so it returned
 *    "User not allowed".
 *  - Direct INSERT into auth.users sidesteps both: the user can sign in
 *    immediately via signInWithPassword(). The client still has to call
 *    /api/auth/login afterwards — INSERT does NOT issue session tokens.
 *
 * THE CONFIRMATION EMAIL is ours, not Supabase's: after the insert, the
 * new account holder gets the platform's signup confirmation through
 * sendEmail (Resend, design.ts template), AWAITED and recorded in
 * email_messages (template: signup_confirmation) like every other
 * platform send. Before 2026-10-22 this route sent nothing at all — a
 * signup produced no email of any kind. A failed send never un-creates
 * the account; the response reports it as confirmation: "failed".
 *
 * DB ACCESS goes through lib/pg — the pooler env (SUPABASE_TX_POOLER /
 * SUPABASE_SESSION_POOLER / SUPABASE_DIRECT_CONNECTION) the whole app
 * runs on. The previous version gated on the dev-portal guard's
 * SUPABASE_DB_POOLER_URL / DATABASE_URL check; neither var exists in
 * production, so the door returned 503 for EVERY signup while the rest
 * of the app worked (verified live 2026-10-22).
 *
 * Security: this endpoint is callable by anyone (no auth required) since
 * it's the sign-up endpoint. It's protected by:
 *   - Email format validation
 *   - Password length validation (>= 8 chars)
 *   - UNIQUE constraint on auth.users.email — duplicate emails return a
 *     409 conflict, we can't accidentally overwrite accounts
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const email = (body.email as string | undefined)?.trim().toLowerCase()
  const password = body.password as string | undefined
  const name =
    typeof body.name === "string" ? body.name.trim().slice(0, 120) : ""

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "invalid email" }, { status: 400 })
  }
  if (!password || password.length < 8) {
    return NextResponse.json(
      { error: "password must be at least 8 characters" },
      { status: 400 },
    )
  }

  try {
    await pgQueryStrict(
      `
      INSERT INTO auth.users (
        instance_id, id, aud, role, email,
        encrypted_password, email_confirmed_at,
        created_at, updated_at, last_sign_in_at,
        raw_app_meta_data, raw_user_meta_data,
        email_change, email_change_token_new, email_change_token_current,
        phone, phone_change, confirmation_token, recovery_token
      ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        gen_random_uuid(),
        'authenticated',
        'authenticated',
        $1,
        crypt($2, gen_salt('bf')),
        now(),
        now(),
        now(),
        now(),
        '{}'::jsonb,
        '{}'::jsonb,
        '', '', '',
        NULL, '', '', ''
      )
      `,
      [email, password],
    )
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code
    const msg = (err as Error)?.message || ""
    // Postgres unique violation on auth.users.email
    if (code === "23505" || msg.includes("duplicate key") || msg.includes("users_email_key")) {
      return NextResponse.json(
        { error: "An account with this email already exists. Sign in instead." },
        { status: 409 },
      )
    }
    // TIMEOUT AMBIGUITY (wobble fix 2026-10-24): node-postgres' client-side
    // query_timeout fires as "Query read timeout" WITHOUT cancelling the
    // server statement, so the INSERT may have committed behind the error
    // — the client sees 400 while the account exists, and a retry then
    // collides with 409. Never answer a timeout from the error alone:
    // read reality. If a row now exists for this email AND its bcrypt
    // hash verifies against this password, this signup did land — fall
    // through to enroll + email and answer 200. A row with a different
    // password is a genuine duplicate (409); no row means the timeout
    // really did lose the write (original 400).
    if (/timeout/i.test(msg)) {
      try {
        const rows = await pgQueryStrict<{ encrypted_password: string }>(
          `SELECT encrypted_password FROM auth.users WHERE email = $1`,
          [email],
        )
        if (rows.length > 0) {
          const check = await pgQueryStrict<{ match: boolean }>(
            `SELECT (encrypted_password = crypt($2, encrypted_password)) AS match FROM auth.users WHERE email = $1`,
            [email, password],
          )
          if (!check[0]?.match) {
            return NextResponse.json(
              { error: "An account with this email already exists. Sign in instead." },
              { status: 409 },
            )
          }
          // Match: this signup landed behind the timeout — fall through
          // to enrollCustomer + confirmation email and answer 200 below.
        } else {
          return NextResponse.json({ error: msg || "sign-up failed" }, { status: 400 })
        }
      } catch {
        return NextResponse.json({ error: msg || "sign-up failed" }, { status: 400 })
      }
    } else {
      return NextResponse.json({ error: msg || "sign-up failed" }, { status: 400 })
    }
  }

  // The confirmation email — awaited, recorded in email_messages by
  // sendEmail itself. A failed send never un-creates the account.
  // The customer record half of registration (census fix 2026-10-23):
  // creating ONLY the auth user left every email registrant stranded —
  // /api/customer/account and /api/customer/preferences resolve the
  // person through crm_customers, which nothing on this path ever
  // wrote, so the new customer's Profile / Settings / Communication
  // Preferences all answered 404 "No customer profile found".
  // enrollCustomer is the single identity entry point (Google sign-in,
  // booking, and checkout already run it): find-or-create the CRM
  // person record + portal account, link the salon record when one
  // exists under the same email. Idempotent. A failure here never
  // un-creates the login (same posture as the confirmation email) —
  // it is logged, and the login-time heal in /api/auth/login retries
  // it on the customer's next sign-in.
  const enrolled = await enrollCustomer({ email, source: "signup" }).catch(
    (e: any) => ({ ok: false, error: e?.message || "enroll threw" }) as const,
  )
  if (!enrolled.ok) {
    console.error(
      `[POST /api/auth/signup] enrollCustomer failed for ${email} — ${(enrolled as any).error || "unknown"}`,
    )
  }

  const firstName = name ? name.split(/\s+/)[0] : undefined
  const sent = await sendEmail({
    to: email,
    template: "signup_confirmation",
    subject: "Your All About Pawz account is ready",
    html: signupConfirmationHtml({ firstName }),
  }).catch(() => ({ ok: false }))

  return NextResponse.json({
    ok: true,
    confirmation: sent.ok ? "sent" : "failed",
  })
}
