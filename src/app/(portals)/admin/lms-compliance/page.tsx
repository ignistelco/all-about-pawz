'use client';
import { ClockHoursSurface, AuditLedgerSurface, FunderReportsSurface, OutcomesSurface } from '@/components/pawz/LmsComplianceSurfaces';

// LMS admin — Compliance. The full Cluster 8 surfaces: clock hours,
// the audit ledger, funder reports, and workforce outcomes (also
// mounted across the LMS dashboard console tabs).
export default function LmsCompliancePage() {
  return (
    <div className="p-6 space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Compliance</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS admin — clock-hour ledger, audit trail, funder reporting, and workforce outcomes.</p>
      </div>
      <ClockHoursSurface />
      <AuditLedgerSurface />
      <FunderReportsSurface />
      <OutcomesSurface />
    </div>
  );
}
