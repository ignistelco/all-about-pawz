import { redirect } from "next/navigation";

// Step 15: the Legal Center lives at /legal. The Developer Portal no
// longer hosts a legal section; this legacy address forwards to the
// developer & partner terms in the Legal Center.
export default function DevelopersLegalRedirect() {
  redirect("/legal/developers-partners");
}
