import { AuthExperience } from "@/components/site/AuthExperience";

// /affiliate/signin — the platform door (Jaizon's auth design, the same
// AuthExperience as /access-customer), landed in the Affiliate Portal.
// Sign-in alone does not grant the portal: the dashboard opens only for
// an approved affiliate profile; everyone else lands on the application.

export const metadata = { title: "Sign In — All About Pawz Affiliates" };

export default async function AffiliateSignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : undefined;
  const redirectTo =
    next && next.startsWith("/") && !next.startsWith("//")
      ? next
      : "/affiliate/dashboard";
  return <AuthExperience mode="login" redirectTo={redirectTo} />;
}
