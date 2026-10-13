'use client';

import React, { useState } from 'react';

interface PayrollViewProps {
  onNavigateSection?: (section: any) => void;
}

interface Employee {
  id: string;
  name: string;
  role: string;
  class: string;
  baseWage: number;
  commissionRate: number | null;
  otMultiplier: number;
  status: string;
  ytdGross: number;
  ytdNet: number;
  commissionAmt: number;
  tipsAmt: number;
  appointmentCount: number;
}

export const PayrollView: React.FC<PayrollViewProps> = ({ onNavigateSection }) => {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'employees' | 'timesheets' | 'transactions' | 'taxes'>('dashboard');

  const [employeesList, setEmployeesList] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    fetch('/api/admin/payroll?days=30', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        if (d?.error) { setError(d.error); return; }
        const mapped: Employee[] = (d.staff || []).map((s: any) => ({
          id: s.id,
          name: s.name,
          role: s.role || (s.isGroomer ? 'Groomer' : 'Staff'),
          class: s.isGroomer ? 'Groomer' : 'Staff',
          baseWage: 0,
          commissionRate: s.commissionRate == null ? null : Math.round(s.commissionRate * 100),
          otMultiplier: 1.5,
          status: s.isActive ? 'ACTIVE' : 'INACTIVE',
          ytdGross: s.grossRevenue || 0,
          ytdNet: s.netPay || 0,
          commissionAmt: s.commissionOwed || 0,
          tipsAmt: s.tipsEarned || 0,
          appointmentCount: s.appointmentCount || 0,
        }));
        setEmployeesList(mapped);
      })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'Failed to load'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const [selectedEmpId, setSelectedEmployeeId] = useState<string | null>(null);
  const [filterClass, setFilterFilterClass] = useState<string>('ALL');

  const selectedEmployee: Employee = employeesList.find(e => e.id === selectedEmpId) || employeesList[0] || {
    id: '', name: '—', role: '—', class: '—', baseWage: 0, commissionRate: null,
    otMultiplier: 1.5, status: '—', ytdGross: 0, ytdNet: 0,
    commissionAmt: 0, tipsAmt: 0, appointmentCount: 0,
  };

  const activeCount = employeesList.filter(e => e.status === 'ACTIVE').length;
  const totalCommission = employeesList.reduce((s, e) => s + (e.commissionAmt || 0), 0);
  const totalTips = employeesList.reduce((s, e) => s + (e.tipsAmt || 0), 0);
  const totalYtdGross = employeesList.reduce((s, e) => s + (e.ytdGross || 0), 0);

  const today = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase();

  const tabs: Array<{ id: typeof activeTab; label: string }> = [
    { id: 'dashboard', label: 'PAYROLL DASHBOARD' },
    { id: 'employees', label: 'EMPLOYEES & DIRECTORY' },
    { id: 'timesheets', label: 'TIMESHEETS' },
    { id: 'transactions', label: 'TRANSACTIONS & RUNS' },
    { id: 'taxes', label: 'PAYROLL TAXES' },
  ];

  return (
    <div className="flex flex-col w-full text-foreground bg-card select-text text-[12px]">
      {/* CONTEXT STRIP */}
      <div className="w-full bg-muted/40 border-b border-border px-4 py-2 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 bg-black inline-block"></span>
          <span className="font-medium text-[11px] text-muted-foreground">Payroll</span>
        </div>
        <div className="flex items-center gap-4 text-[10px] uppercase text-muted-foreground">
          <span>{today}</span>
        </div>
      </div>

      {/* SUB NAVIGATION TABS */}
      <div className="w-full bg-card border-b border-border flex overflow-x-auto shrink-0 select-none">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`px-4 py-2.5 border-r border-border flex items-center gap-2 cursor-pointer transition-colors ${
              activeTab === t.id ? 'bg-primary text-primary-foreground font-semibold' : 'bg-card text-foreground hover:bg-muted/40'
            }`}
          >
            <span>[0{i + 1}]</span>
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* VIEW: DASHBOARD */}
      {activeTab === 'dashboard' && (
        <div className="flex flex-col w-full animate-fade-in">
          <div className="p-4 border-b border-border bg-card">
            <div className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">SEC:3.11 // PAYROLL OVERVIEW</div>
            <h1 className="text-sm font-semibold uppercase mt-0.5">3.11 PAYROLL // DASHBOARD</h1>
          </div>

          {loading ? (
            <div className="p-12 text-center text-muted-foreground">Loading payroll data…</div>
          ) : error ? (
            <div className="p-12 text-center text-destructive">Failed to load: {error}</div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-4 border-b border-border divide-y md:divide-y-0 md:divide-x divide-border bg-card">
                <div className="p-4">
                  <div className="text-[10px] text-muted-foreground font-semibold uppercase">Active Staff</div>
                  <div className="text-lg font-semibold tracking-tight my-2">{activeCount}</div>
                  <div className="text-[10px] text-muted-foreground uppercase">{employeesList.length} total on roster</div>
                </div>
                <div className="p-4">
                  <div className="text-[10px] text-muted-foreground font-semibold uppercase">YTD Gross (from bookings)</div>
                  <div className="text-lg font-semibold tracking-tight my-2">${totalYtdGross.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  <div className="text-[10px] text-muted-foreground uppercase">From completed appointments</div>
                </div>
                <div className="p-4">
                  <div className="text-[10px] text-muted-foreground font-semibold uppercase">Commissions Owed</div>
                  <div className="text-lg font-semibold tracking-tight my-2">${totalCommission.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  <div className="text-[10px] text-muted-foreground uppercase">Unpaid commission balance</div>
                </div>
                <div className="p-4">
                  <div className="text-[10px] text-muted-foreground font-semibold uppercase">Tips Earned</div>
                  <div className="text-lg font-semibold tracking-tight my-2">${totalTips.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  <div className="text-[10px] text-muted-foreground uppercase">From completed appointments</div>
                </div>
              </div>

              <div className="p-4">
                <div className="text-[10px] text-muted-foreground font-semibold uppercase mb-2">Staff Roster</div>
                <div className="overflow-x-auto border border-border">
                  <table className="w-full text-left text-[11px] border-collapse min-w-[600px]">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground bg-muted/30 font-semibold uppercase text-[10px]">
                        <th className="p-2 border-r border-border">Employee</th>
                        <th className="p-2 border-r border-border">Role</th>
                        <th className="p-2 border-r border-border">Class</th>
                        <th className="p-2 border-r border-border text-right">Appointments</th>
                        <th className="p-2 border-r border-border text-right">Commission</th>
                        <th className="p-2 border-r border-border text-right">Tips</th>
                        <th className="p-2 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-card">
                      {employeesList.length === 0 ? (
                        <tr><td colSpan={7} className="p-12 text-center text-muted-foreground">No staff records found.</td></tr>
                      ) : employeesList.map((emp) => (
                        <tr key={emp.id} className="hover:bg-muted/30">
                          <td className="p-2 border-r border-border font-semibold">{emp.name}</td>
                          <td className="p-2 border-r border-border">{emp.role}</td>
                          <td className="p-2 border-r border-border">{emp.class}</td>
                          <td className="p-2 border-r border-border text-right">{emp.appointmentCount}</td>
                          <td className="p-2 border-r border-border text-right">${emp.commissionAmt.toFixed(2)}</td>
                          <td className="p-2 border-r border-border text-right">${emp.tipsAmt.toFixed(2)}</td>
                          <td className="p-2 text-center">
                            <span className={`px-1.5 py-0.5 text-[9px] font-semibold ${emp.status === 'ACTIVE' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>{emp.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* VIEW: EMPLOYEES */}
      {activeTab === 'employees' && (
        <div className="flex flex-col w-full animate-fade-in">
          <div className="p-4 border-b border-border bg-card">
            <div className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">SEC:3.11 // WORKFORCE DIRECTORY</div>
            <h1 className="text-sm font-semibold uppercase mt-0.5">3.11 PAYROLL // EMPLOYEE DIRECTORY</h1>
          </div>

          {loading ? (
            <div className="p-12 text-center text-muted-foreground">Loading…</div>
          ) : error ? (
            <div className="p-12 text-center text-destructive">Failed to load: {error}</div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-8 border-b lg:border-r border-border bg-card">
                <div className="p-2 border-b border-border bg-muted/30 flex items-center gap-1.5 text-[11px]">
                  <span className="font-semibold">FILTER:</span>
                  {['ALL', 'Groomer', 'Staff'].map((c) => (
                    <button
                      key={c}
                      onClick={() => setFilterFilterClass(c)}
                      className={`border border-border px-2 py-0.5 font-semibold cursor-pointer ${filterClass === c ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground'}`}
                    >
                      {c === 'ALL' ? `ALL (${employeesList.length})` : `${c} (${employeesList.filter(e => e.class === c).length})`}
                    </button>
                  ))}
                </div>
                <div className="overflow-x-auto w-full">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead>
                      <tr className="bg-muted/40 border-b border-border text-[10px] uppercase font-semibold">
                        <th className="p-2 border-r border-border">Name &amp; Role</th>
                        <th className="p-2 border-r border-border">Class</th>
                        <th className="p-2 border-r border-border text-right">Commission Rate</th>
                        <th className="p-2 border-r border-border text-right">YTD Gross</th>
                        <th className="p-2 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-card">
                      {employeesList.filter(e => filterClass === 'ALL' || e.class === filterClass).map((emp) => (
                        <tr
                          key={emp.id}
                          onClick={() => setSelectedEmployeeId(emp.id)}
                          className={`hover:bg-muted/30 cursor-pointer ${emp.id === selectedEmpId ? 'bg-muted/40' : ''}`}
                        >
                          <td className="p-2 border-r border-border">
                            <div className="font-semibold uppercase">{emp.name}</div>
                            <div className="text-[9px] text-muted-foreground">{emp.role}</div>
                          </td>
                          <td className="p-2 border-r border-border">{emp.class}</td>
                          <td className="p-2 border-r border-border text-right">{emp.commissionRate == null ? 'Not set' : `${emp.commissionRate}%`}</td>
                          <td className="p-2 border-r border-border text-right">${emp.ytdGross.toFixed(2)}</td>
                          <td className="p-2 text-center">
                            <span className={`px-1.5 py-0.5 text-[9px] font-semibold ${emp.status === 'ACTIVE' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>{emp.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="lg:col-span-4 bg-card">
                <div className="p-3 border-b border-border bg-muted/30">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Employee Record</div>
                  <h2 className="text-sm font-semibold mt-1">{selectedEmployee.name}</h2>
                  <div className="text-[10px] text-muted-foreground uppercase mt-0.5">{selectedEmployee.role}</div>
                </div>
                <div className="p-3.5 space-y-3">
                  <div className="border border-border p-3">
                    <div className="text-[9px] uppercase font-semibold text-muted-foreground">YTD Gross</div>
                    <div className="text-lg font-semibold mt-0.5">${selectedEmployee.ytdGross.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                    <div className="flex justify-between text-[10px] text-muted-foreground border-t border-border pt-1.5 mt-2">
                      <span>Commission owed:</span>
                      <span className="font-semibold text-foreground">${selectedEmployee.commissionAmt.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                      <span>Tips earned:</span>
                      <span className="font-semibold text-foreground">${selectedEmployee.tipsAmt.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                      <span>Appointments:</span>
                      <span className="font-semibold text-foreground">{selectedEmployee.appointmentCount}</span>
                    </div>
                  </div>
                  <div className="border border-border p-3 space-y-1.5 text-[11px]">
                    <div className="text-[9px] font-semibold uppercase border-b border-border pb-1">Pay Basis</div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Commission rate:</span>
                      <span className="font-semibold">{selectedEmployee.commissionRate == null ? 'Not set' : `${selectedEmployee.commissionRate}%`}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Class:</span>
                      <span className="font-semibold">{selectedEmployee.class}</span>
                    </div>
                  </div>
                  <p className="text-[10px] text-muted-foreground leading-relaxed">
                    Staff records are managed in the CRM staff directory. Wage and tax elections are configured per employee when payroll runs are set up.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW: TIMESHEETS */}
      {activeTab === 'timesheets' && (
        <div className="flex flex-col w-full animate-fade-in">
          <div className="p-4 border-b border-border bg-card">
            <div className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">SEC:3.11 // TIME TRACKING</div>
            <h1 className="text-sm font-semibold uppercase mt-0.5">3.11 PAYROLL // TIMESHEETS</h1>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-b border-border divide-y sm:divide-y-0 sm:divide-x divide-border bg-card">
            {[
              { label: 'Total logged hours', value: '—', sub: 'No punches recorded' },
              { label: 'Exceptions', value: '—', sub: 'No punches recorded' },
              { label: 'Overtime cost', value: '—', sub: 'No punches recorded' },
              { label: 'Manager sign-off', value: '—', sub: 'No punches recorded' },
            ].map((k) => (
              <div key={k.label} className="p-3">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase">{k.label}</span>
                <div className="text-lg font-semibold my-1">{k.value}</div>
                <div className="text-[10px] border-t border-border pt-1 text-muted-foreground">{k.sub}</div>
              </div>
            ))}
          </div>
          <div className="p-12 text-center text-muted-foreground text-[13px]">
            No timesheet punches recorded. Punches will appear here once time tracking is connected to the payroll_timesheets table.
          </div>
        </div>
      )}

      {/* VIEW: TRANSACTIONS */}
      {activeTab === 'transactions' && (
        <div className="flex flex-col w-full animate-fade-in">
          <div className="p-4 border-b border-border bg-card">
            <div className="text-[10px] tracking-wider text-muted-foreground">SEC:3.11 // PAYROLL RUNS</div>
            <h1 className="text-sm font-semibold uppercase tracking-tight">3.11 PAYROLL // TRANSACTIONS &amp; RUNS</h1>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 border-b border-border text-[13px] shrink-0">
            {[
              { label: 'YTD cumulative', value: '—', sub: 'No payroll runs recorded' },
              { label: 'Last settlement', value: '—', sub: 'No batches settled' },
              { label: 'Payroll runs', value: '0', sub: 'acct_payroll_runs is empty' },
              { label: 'Reconciliation', value: '—', sub: 'Nothing to reconcile' },
            ].map((k) => (
              <div key={k.label} className="p-3 border-r border-border last:border-r-0">
                <div className="text-[10px] uppercase font-semibold text-muted-foreground">{k.label}</div>
                <div className="text-lg font-semibold tracking-tight my-1 tabular-nums">{k.value}</div>
                <div className="text-[9px] uppercase tabular-nums text-muted-foreground">{k.sub}</div>
              </div>
            ))}
          </div>
          <div className="p-12 text-center text-muted-foreground text-[13px]">
            No payroll batches recorded. Run payroll to generate batches here.
          </div>
        </div>
      )}

      {/* VIEW: TAXES — Tennessee. TN has no state income tax. */}
      {activeTab === 'taxes' && (
        <div className="flex flex-col w-full animate-fade-in">
          <div className="p-4 border-b border-border bg-card">
            <div className="text-[10px] text-muted-foreground tracking-wider font-semibold">SEC:3.11 // PAYROLL TAX JURISDICTION</div>
            <h1 className="text-sm font-semibold uppercase mt-0.5">3.11 PAYROLL // TAXES — TENNESSEE</h1>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 border-b border-border divide-y md:divide-y-0 md:divide-x divide-border bg-card">
            <div className="p-4">
              <div className="text-[10px] uppercase font-semibold text-muted-foreground">Federal (IRS)</div>
              <div className="text-lg font-semibold my-2">Form 941 / 940</div>
              <div className="text-[10px] text-muted-foreground uppercase">FIT withholding + FICA + FUTA as applicable</div>
            </div>
            <div className="p-4">
              <div className="text-[10px] uppercase font-semibold text-muted-foreground">Tennessee State Income Tax</div>
              <div className="text-lg font-semibold my-2">None</div>
              <div className="text-[10px] text-muted-foreground uppercase">TN has no state income tax — no withholding required</div>
            </div>
            <div className="p-4">
              <div className="text-[10px] uppercase font-semibold text-muted-foreground">TN Unemployment (SUTA)</div>
              <div className="text-lg font-semibold my-2">—</div>
              <div className="text-[10px] text-muted-foreground uppercase">Rate assigned by TN Dept. of Labor once account is set up</div>
            </div>
          </div>

          <div className="p-4 max-w-3xl">
            <div className="border border-border">
              <div className="p-2 border-b border-border bg-muted/30 font-semibold uppercase text-[10px]">
                Jurisdiction Summary
              </div>
              <table className="w-full text-left text-[11px] border-collapse">
                <thead>
                  <tr className="border-b border-border text-[10px] uppercase bg-muted/40 font-semibold">
                    <th className="p-2.5 border-r border-border">Jurisdiction</th>
                    <th className="p-2.5 border-r border-border">Tax</th>
                    <th className="p-2.5">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr>
                    <td className="p-2.5 border-r border-border font-semibold">IRS (Federal)</td>
                    <td className="p-2.5 border-r border-border">Form 941 — FIT, Social Security, Medicare</td>
                    <td className="p-2.5 text-muted-foreground">Deposit schedule per IRS lookback rules</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 border-r border-border font-semibold">IRS (Federal)</td>
                    <td className="p-2.5 border-r border-border">Form 940 — FUTA</td>
                    <td className="p-2.5 text-muted-foreground">0.6% on first $7,000 per employee (with credit)</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 border-r border-border font-semibold">Tennessee</td>
                    <td className="p-2.5 border-r border-border">State income tax</td>
                    <td className="p-2.5 text-muted-foreground">None — TN does not tax wage income</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 border-r border-border font-semibold">Tennessee Dept. of Labor</td>
                    <td className="p-2.5 border-r border-border">SUTA — unemployment insurance</td>
                    <td className="p-2.5 text-muted-foreground">Employer-paid; rate assigned when UI account is opened</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-muted-foreground mt-3 leading-relaxed">
              This business operates in Memphis, TN. Tennessee has no state income tax on wages, so there is no state withholding.
              Federal withholding, FICA, and FUTA still apply. Figures above are jurisdictional reference only — no payroll
              tax liabilities have been computed because no payroll runs exist yet.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
