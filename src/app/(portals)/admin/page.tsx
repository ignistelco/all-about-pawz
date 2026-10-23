// /admin — the portal root. The root previously carried only layout.tsx:
// the working home lived at /admin/dashboard and the root itself rendered
// nothing (route-tree leaf "/admin" · PARTIAL). The root now renders the
// dashboard surface directly — same component, same data chain
// (/api/admin/dashboard + /api/admin/dashboard/kpis) — so the portal root
// IS the home, not a dead door in front of it.
export { default } from "./dashboard/page";
