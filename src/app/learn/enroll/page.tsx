// This route used to render an EnrollingSoon placeholder, then became
// a redirect stub to the classroom canvas at /learn/classroom (owner's
// ruling 2026-10-22: the canvas is the platform's Learn door —
// lms-backed, portal-session authenticated). Under the owner's routing
// doctrine (2026-10-22: no 307 bounces — a page's home serves at its
// own address) the stub now renders the canvas HERE: this module
// re-exports the /learn/classroom page itself, so /learn/enroll IS the
// classroom, not a bounce to it. (An earlier version of this note sent
// learners to /customer/learn on the island-verdict reasoning that the
// canvas was disconnected from lms — that verdict was superseded; see
// the header on src/components/classroom.tsx.)
export { default } from "../classroom/page";
