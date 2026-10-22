import { permanentRedirect } from "next/navigation";

// /admin/login — the old site-era admin sign-in route. The bifurcated auth
// system uses /admin-login; keep this path working for existing bookmarks.
// Owner routing doctrine 2026-10-22: a true move forwards PERMANENTLY
// (308), never 307 — the door's canonical address is stable.
export default function AdminLoginPage() {
  permanentRedirect("/admin-login");
}
