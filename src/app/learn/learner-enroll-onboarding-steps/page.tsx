// Legacy enroll-onboarding address. Its home is the classroom canvas
// (owner's ruling 2026-10-22: the canvas is the platform's Learn door —
// lms-backed, portal-session authenticated), and under the owner's
// routing doctrine (2026-10-22: no 307 bounces — a page's home serves
// at its own address) this route renders the canvas HERE by
// re-exporting the /learn/classroom page itself, instead of
// redirecting to it. (This route used to render an EnrollingSoon
// placeholder, then became a redirect stub to the canvas.)
export { default } from "../classroom/page";
