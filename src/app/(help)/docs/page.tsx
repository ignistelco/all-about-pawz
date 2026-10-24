import { permanentRedirect } from "next/navigation";
// Owner routing doctrine 2026-10-22: a true move forwards PERMANENTLY (308), never 307.

// Step 15 bifurcation (2026-10-21): the public documentation platform is
// split into dedicated portals — Help (buyers), Partner U, Legal,
// Developers — entered through the /support gateway. The legacy /docs
// home forwards to Help, its buyer-facing successor; deep links forward
// per-article from the routes below.
export default function DocsHomeRedirect() {
  permanentRedirect("/help");
}
