import { redirect } from "next/navigation";

// Step 15 bifurcation (2026-10-21): the public documentation platform is
// split into dedicated portals — Help (buyers), Partner U, Legal,
// Developers — entered through the /support gateway. The legacy /docs
// home forwards to Help, its buyer-facing successor; deep links forward
// per-article from the routes below.
export default function DocsHomeRedirect() {
  redirect("/help");
}
