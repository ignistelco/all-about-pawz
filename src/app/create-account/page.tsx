import { AuthExperience } from "@/components/site/AuthExperience"
import { SITE_URL } from "@/lib/site-url"

// ===========================================================================
// /create-account — Jaizon's aapawz-create-account.html, wired to the
// platform's real signup (POST /api/auth/signup) + immediate sign-in.
// /signup and /register redirect here (next.config).
// ===========================================================================

export const metadata = {
  title: "Create Your Account — All About Pawz",
  description: "Create one account for shopping, care bookings, learning, and everything All About Pawz.",
  alternates: { canonical: `${SITE_URL}/create-account` },
}

export default async function CreateAccountPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const redirect = typeof params.redirect === "string" ? params.redirect : undefined
  return <AuthExperience mode="signup" redirectTo={redirect} />
}
