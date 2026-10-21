import { redirect } from "next/navigation";

// The Developer Portal is its own surface at /developers: this legacy
// Help Center address forwards there (the owner's ruling: developers
// never sit inside the Help Center).
export default function DevelopersRedirect() {
  redirect("/developers");
}
