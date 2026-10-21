import { AuthExperience } from "@/components/site/AuthExperience";

// /ads/signin — the platform door (Jaizon's auth design, the same
// AuthExperience as /access-customer), landed in the Ad Center.

export const metadata = { title: "Sign In — All About Pawz Ad Center" };

export default async function AdsSignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : undefined;
  const redirectTo =
    next && next.startsWith("/") && !next.startsWith("//") ? next : "/ads";
  return <AuthExperience mode="login" redirectTo={redirectTo} />;
}
