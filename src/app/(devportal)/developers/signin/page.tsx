import { AuthExperience } from "@/components/site/AuthExperience";

// Prerender scope (owner doctrine, 2026-10-22): the developer portal
// renders on demand — the build generates the public site only. Its
// dashboard layout already carries this; the door matches it.
export const dynamic = "force-dynamic";

// /developers/signin — the platform door (Jaizon's auth design, the same
// AuthExperience as /access-customer), landed in the developer portal.
// One account for the whole platform: the server resolves roles at
// sign-in; the redirect returns the developer to where they were headed.

export const metadata = { title: "Sign In — All About Pawz Developers" };

export default async function DeveloperSignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : undefined;
  const redirectTo =
    next && next.startsWith("/") && !next.startsWith("//")
      ? next
      : "/developers/dashboard";
  return <AuthExperience mode="login" redirectTo={redirectTo} />;
}
