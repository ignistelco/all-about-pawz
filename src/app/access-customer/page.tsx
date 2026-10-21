import { AuthExperience } from "@/components/site/AuthExperience"

// ===========================================================================
// /access-customer — THE CUSTOMER DOOR, in Jaizon's auth design
// (aapawz-login.html). Marketplace model (owner directive 2026-10-21):
// one door for everyone — customers, sellers, groomers, employees,
// affiliates, admins. The server resolves each person's roles from
// their records; a person with no records yet is a customer, never a
// rejection. Provisioning gates exist only on the STAFF doors
// (admin/groomer/seller), whose bounces land on their own doors.
// ===========================================================================

export const metadata = { title: "Sign In — All About Pawz" }

export default async function AccessCustomerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const err = typeof params.error === "string" ? params.error : undefined
  const email = typeof params.email === "string" ? params.email : undefined
  const redirect = typeof params.redirect === "string" ? params.redirect : undefined

  const initialError =
    err === "not_authorized"
      ? email
        ? `${email} doesn't have an account yet. Create your account — it takes a moment — or sign in with the email you used before.`
        : "That email doesn't have an account yet. Create your account — it takes a moment."
      : undefined

  return <AuthExperience mode="login" initialError={initialError} redirectTo={redirect} />
}
