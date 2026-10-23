'use client';

import { useEffect, useState } from 'react';
import { Clock, Landmark, Loader2, Wallet } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { ClockWidget } from '@/components/pawz/employee/ClockWidget';

// ============================================================================
// My Pay — the signed-in employee's pay profile (from their crm_staff
// record, read-only), today's clock-in status, and this month's accrued
// commissions from the real ledger (crm_commission_entries via
// GET /api/employee/pay). Honest empty states throughout — no rate on the
// profile means "not set", never an invented number.
// ============================================================================

interface PayData {
  staff: {
    id: string; name: string; role: string; isGroomer: boolean;
    payType: string; hourlyRate: number | null; salaryAmount: number | null;
    salaryPeriod: string; commissionRate: number | null;
  } | null;
  clockToday: { id: string; clockIn: string; clockOut: string | null; source: string; open: boolean }[];
  period: { pending: number; approved: number; paid: number; total: number; entryCount: number } | null;
  lines: {
    id: string; earnedOn: string; appointmentNumber: string | null;
    appointmentStartsAt: string | null; serviceName: string | null;
    basisAmount: number; ratePercent: number | null; commissionAmount: number; status: string;
  }[];
  payStubs: {
    id: string; runNumber: string; runStatus: string;
    periodStart: string; periodEnd: string; payDate: string;
    hoursRegular: number; hoursOvertime: number; grossWages: number;
    taxWithheld: number; commissionAmount: number; netPaid: number;
  }[];
}

const TZ = 'America/Chicago';

const PAY_TYPE_LABELS: Record<string, string> = {
  hourly: 'Hourly',
  salary: 'Salary',
  commission: 'Commission',
  salary_plus_commission: 'Salary + Commission',
  hourly_plus_commission: 'Hourly + Commission',
};

const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
}

function fmtDay(dateStr: string): string {
  return new Date(`${dateStr}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export default function EmployeePayPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;

  const [data, setData] = useState<PayData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Direct deposit (§6.3 financial connection) — the employee's own bank
  // details on their staff record, via /api/employee/bank. The API returns
  // masked values only; the form writes the full numbers once.
  const [bank, setBank] = useState<{ configured: boolean; bank_account_type: string; routing_last4: string | null; account_last4: string | null } | null>(null);
  const [bankForm, setBankForm] = useState({ bank_routing_number: '', bank_account_number: '', bank_account_type: 'checking' });
  const [bankSaving, setBankSaving] = useState(false);
  const [bankMsg, setBankMsg] = useState<string | null>(null);
  const [bankError, setBankError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch(`/api/employee/bank?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { if (alive && d?.ok) setBank(d.bank); })
      .catch(() => {});
    return () => { alive = false; };
  }, [userId]);

  const handleSaveBank = async () => {
    if (!userId) return;
    setBankSaving(true);
    setBankMsg(null);
    setBankError(null);
    try {
      const r = await fetch(`/api/employee/bank?user_id=${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bankForm),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Failed to save bank details');
      setBank(d.bank);
      setBankForm({ bank_routing_number: '', bank_account_number: '', bank_account_type: bankForm.bank_account_type });
      setBankMsg('Direct deposit saved. Payroll will pay your net into this account.');
    } catch (e) {
      setBankError(e instanceof Error ? e.message : 'Failed to save bank details');
    } finally {
      setBankSaving(false);
    }
  };

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch(`/api/employee/pay?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { if (alive) { if (d?.error) setError(d.error); else setData(d); } })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'Failed to load pay'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [userId]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading your pay…
      </div>
    );
  }
  if (error) {
    return <div className="p-6 text-sm text-destructive">{error}</div>;
  }
  if (!data?.staff) {
    return (
      <div className="p-6">
        <div className="border border-border bg-card p-6 text-sm text-muted-foreground">
          No staff profile is linked to your login yet, so there is no pay record to show. Ask a manager to link your employee profile.
        </div>
      </div>
    );
  }

  const { staff, clockToday, period, lines, payStubs } = data;
  const isCommission = staff.payType.includes('commission');
  const openClock = clockToday.find((c) => c.open);

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-4xl">
      <div className="flex items-center gap-2">
        <Wallet className="h-5 w-5 text-primary" />
        <h1 className="font-display text-lg font-semibold tracking-tight">My Pay</h1>
      </div>

      {/* Pay profile — set by management on the staff record */}
      <div className="border border-border bg-card">
        <div className="px-4 py-2.5 border-b border-border bg-muted/30 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Pay Profile
        </div>
        <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
          <div>
            <div className="text-[10px] uppercase text-muted-foreground font-medium">Pay Type</div>
            <div className="font-semibold mt-0.5">{PAY_TYPE_LABELS[staff.payType] || staff.payType}</div>
          </div>
          {(staff.payType === 'hourly' || staff.payType === 'hourly_plus_commission') && (
            <div>
              <div className="text-[10px] uppercase text-muted-foreground font-medium">Hourly Rate</div>
              <div className="font-semibold mt-0.5">{staff.hourlyRate != null ? `${money(staff.hourlyRate)}/hr` : 'Not set'}</div>
            </div>
          )}
          {(staff.payType === 'salary' || staff.payType === 'salary_plus_commission') && (
            <div>
              <div className="text-[10px] uppercase text-muted-foreground font-medium">Salary</div>
              <div className="font-semibold mt-0.5">
                {staff.salaryAmount != null ? `${money(staff.salaryAmount)} / ${staff.salaryPeriod}` : 'Not set'}
              </div>
            </div>
          )}
          {isCommission && (
            <div>
              <div className="text-[10px] uppercase text-muted-foreground font-medium">Commission Rate</div>
              <div className="font-semibold mt-0.5">{staff.commissionRate != null ? `${staff.commissionRate}% of service price` : 'Not set'}</div>
            </div>
          )}
        </div>
        {isCommission && staff.commissionRate == null && (
          <div className="px-4 pb-4 text-xs text-muted-foreground">
            No commission rate is set on your profile yet, so completed appointments are not accruing commission. Ask a manager to set your rate.
          </div>
        )}
      </div>

      {/* Direct deposit — where payroll sends the net pay. Bank details
          live on the staff record; payroll cannot pay a run for an
          employee whose details are missing. */}
      <div className="border border-border bg-card">
        <div className="px-4 py-2.5 border-b border-border bg-muted/30 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <Landmark className="h-3.5 w-3.5" /> Direct Deposit
        </div>
        <div className="p-4 text-sm space-y-3">
          {bank?.configured ? (
            <div>
              <span className="font-semibold">On file:</span>{' '}
              {bank.bank_account_type === 'savings' ? 'Savings' : 'Checking'} account ••••{bank.account_last4}
              {' '}(routing ••••{bank.routing_last4}). Enter new details below to replace them.
            </div>
          ) : (
            <div className="text-muted-foreground">
              No bank details on file. Payroll cannot pay you until direct deposit is set up — add your routing and account numbers below.
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase text-muted-foreground font-medium">Routing Number</span>
              <input value={bankForm.bank_routing_number} onChange={(e) => setBankForm({ ...bankForm, bank_routing_number: e.target.value })}
                inputMode="numeric" placeholder="9 digits" className="border border-border bg-card px-2 py-1.5" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase text-muted-foreground font-medium">Account Number</span>
              <input value={bankForm.bank_account_number} onChange={(e) => setBankForm({ ...bankForm, bank_account_number: e.target.value })}
                inputMode="numeric" className="border border-border bg-card px-2 py-1.5" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase text-muted-foreground font-medium">Account Type</span>
              <select value={bankForm.bank_account_type} onChange={(e) => setBankForm({ ...bankForm, bank_account_type: e.target.value })} className="border border-border bg-card px-2 py-1.5">
                <option value="checking">Checking</option>
                <option value="savings">Savings</option>
              </select>
            </label>
          </div>
          {bankError && <div className="text-xs text-destructive font-semibold">{bankError}</div>}
          {bankMsg && <div className="text-xs text-muted-foreground">{bankMsg}</div>}
          <button onClick={handleSaveBank} disabled={bankSaving || !bankForm.bank_routing_number || !bankForm.bank_account_number}
            className="bg-primary text-primary-foreground px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50 cursor-pointer">
            {bankSaving ? 'SAVING…' : bank?.configured ? 'REPLACE BANK DETAILS' : 'SAVE DIRECT DEPOSIT'}
          </button>
        </div>
      </div>

      {/* Today's clock */}
      <div className="border border-border bg-card">
        <div className="px-4 py-2.5 border-b border-border bg-muted/30 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5" /> Today
        </div>
        <div className="p-4 text-sm">
          {clockToday.length === 0 ? (
            <span className="text-muted-foreground">You have not clocked in today.</span>
          ) : (
            <div className="space-y-1.5">
              {clockToday.map((c) => (
                <div key={c.id} className="flex justify-between">
                  <span>Clocked in {fmtTime(c.clockIn)}</span>
                  <span className="text-muted-foreground">{c.open ? 'Still on the clock' : `Out ${c.clockOut ? fmtTime(c.clockOut) : ''}`}</span>
                </div>
              ))}
              {openClock && <div className="text-xs text-muted-foreground">Your commission accrues as your appointments are completed.</div>}
            </div>
          )}
          <div className="border-t border-border pt-3 mt-3">
            <ClockWidget userId={userId} compact />
          </div>
        </div>
      </div>

      {/* Pay stubs — this employee's lines in real payroll runs
          (payroll_run_items ⋈ payroll_runs, written by the payroll
          engine). Figures are the run's recorded figures. */}
      <div className="border border-border bg-card">
        <div className="px-4 py-2.5 border-b border-border bg-muted/30 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Pay Stubs — Payroll Runs
        </div>
        {(!payStubs || payStubs.length === 0) ? (
          <div className="p-4 text-sm text-muted-foreground">
            No payroll run has included you yet. When payroll runs for a period you worked, your stub —
            hours, gross, tax withheld, and net — appears here exactly as the run recorded it.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase text-muted-foreground border-b border-border">
                <th className="px-4 py-2 font-medium">Run</th>
                <th className="px-4 py-2 font-medium">Period</th>
                <th className="px-4 py-2 font-medium">Pay Date</th>
                <th className="px-4 py-2 font-medium text-right">Hours (reg / OT)</th>
                <th className="px-4 py-2 font-medium text-right">Gross</th>
                <th className="px-4 py-2 font-medium text-right">Tax Withheld</th>
                <th className="px-4 py-2 font-medium text-right">Commission</th>
                <th className="px-4 py-2 font-medium text-right">Net</th>
                <th className="px-4 py-2 font-medium">Run Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {payStubs.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-2 font-mono text-[12px]">{s.runNumber}</td>
                  <td className="px-4 py-2">{fmtDay(s.periodStart)} – {fmtDay(s.periodEnd)}</td>
                  <td className="px-4 py-2">{fmtDay(s.payDate)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{s.hoursRegular} / {s.hoursOvertime}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{money(s.grossWages)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{money(s.taxWithheld)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{money(s.commissionAmount)}</td>
                  <td className="px-4 py-2 text-right tabular-nums font-semibold">{money(s.netPaid)}</td>
                  <td className="px-4 py-2 capitalize">{s.runStatus}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* This month's commissions */}
      {isCommission && (
        <div className="border border-border bg-card">
          <div className="px-4 py-2.5 border-b border-border bg-muted/30 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Commission — This Month
          </div>
          <div className="p-4 grid grid-cols-3 gap-4 text-sm border-b border-border">
            <div>
              <div className="text-[10px] uppercase text-muted-foreground font-medium">Accrued</div>
              <div className="font-semibold mt-0.5">{money(period?.pending ?? 0)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-muted-foreground font-medium">Approved</div>
              <div className="font-semibold mt-0.5">{money(period?.approved ?? 0)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-muted-foreground font-medium">Paid</div>
              <div className="font-semibold mt-0.5">{money(period?.paid ?? 0)}</div>
            </div>
          </div>
          {lines.length === 0 ? (
            <div className="p-4 text-sm text-muted-foreground">
              No commission has accrued yet this month. It lands here the moment one of your appointments is completed.
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase text-muted-foreground border-b border-border">
                  <th className="px-4 py-2 font-medium">Date</th>
                  <th className="px-4 py-2 font-medium">Appointment</th>
                  <th className="px-4 py-2 font-medium">Service</th>
                  <th className="px-4 py-2 font-medium text-right">Service Price</th>
                  <th className="px-4 py-2 font-medium text-right">Rate</th>
                  <th className="px-4 py-2 font-medium text-right">Commission</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2">{fmtDay(l.earnedOn)}</td>
                    <td className="px-4 py-2">{l.appointmentNumber || '—'}</td>
                    <td className="px-4 py-2">{l.serviceName || 'Appointment'}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{money(l.basisAmount)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{l.ratePercent != null ? `${l.ratePercent}%` : '—'}</td>
                    <td className="px-4 py-2 text-right tabular-nums font-semibold">{money(l.commissionAmount)}</td>
                    <td className="px-4 py-2 capitalize">{l.status === 'pending' ? 'Accrued' : l.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
