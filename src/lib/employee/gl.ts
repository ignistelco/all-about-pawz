import { getPg } from "@/lib/pg";
import { clientQuery, postBalancedJournalEntry } from "@/lib/accounting/journal";

// ============================================================================
// Employee-side GL posting for the §7 module write legs (BL-12).
//
// The pattern is the one the §7.4 record-payment route established on the
// employee side (src/app/api/employee/modules/invoices/[id]/payments):
// the journal entry posts through postBalancedJournalEntry with the
// RESOLVED tenant, best-effort AFTER the money write commits — a GL
// failure never un-takes money the ledger already recorded. The finance
// actions' own audit/GL helpers bind the env tenant (TENANT_ID()), so
// they are never reused on employee routes; this helper takes the
// resolved tenant explicitly, like the gate does.
// ============================================================================

export interface EmployeeGlLine {
  accountCode: string;
  debit: number;
  credit: number;
  memo?: string;
}

export async function postEmployeeGl(
  tenant: string,
  entry: {
    source: string;
    sourceId?: string | null;
    reference?: string;
    memo: string;
    lines: EmployeeGlLine[];
  },
): Promise<string | null> {
  try {
    const pgClient = await getPg();
    try {
      return await postBalancedJournalEntry(clientQuery(pgClient), tenant, entry);
    } finally {
      pgClient.release();
    }
  } catch (e) {
    console.error("[employee gl] post failed (non-blocking):", e);
    return null;
  }
}
