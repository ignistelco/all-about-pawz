// /learn/sign-in — a legacy Learn door address. The ruling of
// 2026-10-22 made the classroom canvas the platform's Learn door (the
// canvas is lms-backed, portal-session authenticated, and carries its
// own signed-out state), and this address bounced there with a 307.
// Under the owner's routing doctrine (2026-10-22: no 307 bounces — a
// page's home serves at its own address) this route now renders the
// canvas HERE by re-exporting the /learn/classroom page itself.
// (This route used to render an EnrollingSoon placeholder, then
// became a redirect stub to the canvas.)
export { default } from "../classroom/page";
