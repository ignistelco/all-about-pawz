// /classroom — the bare path. The classroom canvas lives at
// /learn/classroom (the customer portal's Learn door opens it there —
// owner's ruling 2026-10-22). This path used to 500, then bounced to
// the canvas with a 307; under the owner's routing doctrine
// (2026-10-22: no 307 bounces — a page's home serves at its own
// address) it now renders the canvas HERE: this module re-exports the
// /learn/classroom page itself (which brings its own DesignChrome and
// classroom.css, so the render is identical).
export { default } from "../learn/classroom/page";
