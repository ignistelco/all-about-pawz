// POST /api/seller/returns/rules — the return-rules surface posts here;
// the handler is the returns route's POST (rule creation is the returns
// subsystem's one write). Re-exported so both paths serve the same code.
export { POST } from "../route";
