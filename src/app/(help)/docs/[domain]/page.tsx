import { redirect } from "next/navigation";

type Params = { domain: string };

// Step 15 bifurcation: domain landings forward to their portal homes.
const DOMAIN_HOME: Record<string, string> = {
  legal: "/legal",
  help: "/help",
  api: "/developers",
  operations: "/admin/docs",
};

export default async function DomainRedirect({ params }: { params: Promise<Params> }) {
  const { domain } = await params;
  redirect(DOMAIN_HOME[domain] ?? "/support");
}
