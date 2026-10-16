// POST /api/seller/returns/rules — the return-rules surface posts here;
// the handler is the returns route's POST (rule creation). PATCH carries
// the rule mutations (rename / toggle / delete) from the same handler.
// Re-exported so both paths serve the same code.
export { POST, PATCH } from "../route";
