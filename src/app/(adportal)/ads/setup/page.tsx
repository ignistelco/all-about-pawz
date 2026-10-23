import { redirect } from "next/navigation";

// Account setup runs through onboarding, which provisions the real
// developer context and ad account; the standalone setup wizard that
// stood here collected business details it never saved.
export default function Page() {
  redirect("/ads/onboarding");
}
