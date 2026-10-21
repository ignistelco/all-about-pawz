import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@/lib/adportal-supabase/server";

/**
 * Affiliate portal OAuth callback (mounted at /affiliate/auth/callback).
 * Exchanges the Supabase code for a session, then redirects to `next`
 * (or the affiliate dashboard by default).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") || "/affiliate/dashboard";

  if (code) {
    const supabase = await createServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
    return NextResponse.redirect(
      `${origin}/affiliate/signin?next=${encodeURIComponent(next)}&error=${encodeURIComponent(error.message)}`,
    );
  }

  return NextResponse.redirect(
    `${origin}/affiliate/signin?next=${encodeURIComponent(next)}`,
  );
}
