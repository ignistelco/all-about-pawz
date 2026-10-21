import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@/lib/adportal-supabase/server";

/**
 * Developer portal OAuth callback (mounted at /developers/auth/callback).
 *
 * Supabase redirects here with `?code=...` after the user finishes the
 * Google/Apple flow. We exchange the code for a session, then redirect to
 * the `next` param (or /developers/dashboard for the developer portal).
 *
 * On error we send the user back to the developer sign-in page.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") || "/developers/dashboard";

  if (code) {
    const supabase = await createServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
    return NextResponse.redirect(
      `${origin}/developers/signin?next=${encodeURIComponent(next)}&error=${encodeURIComponent(error.message)}`,
    );
  }

  return NextResponse.redirect(
    `${origin}/developers/signin?next=${encodeURIComponent(next)}`,
  );
}
