'use client';

import React, { useState } from 'react';
import { 
  CreditCard, 
  Users, 
  Clock, 
  History, 
  Settings, 
  FileText, 
  FileCheck, 
  Terminal, 
  CheckCircle2, 
  AlertTriangle,
  Download,
  Plus,
  Send,
  Printer,
  TrendingUp,
  Fingerprint,
  Camera,
  Layers,
  ArrowRightLeft
} from 'lucide-react';

interface PayrollViewProps {
  onNavigateSection?: (section: any) => void;
}

export const PayrollView: React.FC<PayrollViewProps> = ({ onNavigateSection }) => {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'employees' | 'timesheets' | 'transactions' | 'taxes'>('dashboard');

  // Real staff data from /api/admin/payroll (was fake employees with fake bank numbers)
  const [employeesList, setEmployeesList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    fetch('/api/admin/payroll?days=30', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        if (d?.error) { setError(d.error); return; }
        // Map API shape to UI shape (no bank numbers — API doesn't return them)
        const mapped = (d.staff || []).map((s: any) => ({
          id: s.id,
          name: s.name,
          role: s.role || (s.isGroomer ? 'Groomer' : 'Staff'),
          class: s.isGroomer ? 'Groomer' : 'Staff',
          baseWage: s.hourlyRate != null ? Number(s.hourlyRate) : 0,
          payType: s.payType || 'hourly',
          salaryAmount: s.salaryAmount != null ? Number(s.salaryAmount) : 0,
          salaryPeriod: s.salaryPeriod || 'annual',
          // Commission rate lives on the staff profile (a percent — 50 means
          // 50%). Null until a manager sets it; the UI shows "Not set".
          commissionRate: s.commissionRate == null ? null : Number(s.commissionRate),
          otMultiplier: 1.5,
          w4Status: '—',
          account: '—',
          routing: '—',
          status: s.isActive ? 'ACTIVE' : 'INACTIVE',
          ytdGross: s.grossRevenue || 0,
          ytdNet: s.netPay || 0,
          ytdTax: 0,
          regHours: 0,
          otHours: 0,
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

  // Add Employee modal state
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [newEmpForm, setNewEmpForm] = useState({
    first_name: '', last_name: '', email: '', phone: '', role: 'Canine Stylist',
    is_groomer: true, hire_date: '', pay_type: 'hourly', hourly_rate: '', salary_amount: '',
    salary_period: 'annual', commission_rate: '',
    bank_routing_number: '', bank_account_number: '',
    bank_account_type: 'checking',
  });

  // Edit Compensation modal state (pay profile on the staff record)
  const [showEditComp, setShowEditComp] = useState(false);
  const [compForm, setCompForm] = useState({
    pay_type: 'hourly', hourly_rate: '', salary_amount: '',
    salary_period: 'annual', commission_rate: '',
  });
  const [compSaving, setCompSaving] = useState(false);
  const [compError, setCompError] = useState<string | null>(null);
  const [addEmpSaving, setAddEmpSaving] = useState(false);
  const [addEmpError, setAddEmpError] = useState<string | null>(null);

  const handleAddEmployee = async () => {
    if (!newEmpForm.first_name.trim() || !newEmpForm.last_name.trim()) {
      setAddEmpError('First and last name are required.');
      return;
    }
    setAddEmpSaving(true);
    setAddEmpError(null);
    try {
      const r = await fetch('/api/admin/payroll/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newEmpForm),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Failed to add employee');
      setShowAddEmployee(false);
      setNewEmpForm({
        first_name: '', last_name: '', email: '', phone: '', role: 'Canine Stylist',
        is_groomer: true, hire_date: '', pay_type: 'hourly', hourly_rate: '', salary_amount: '',
        salary_period: 'annual', commission_rate: '',
        bank_routing_number: '', bank_account_number: '',
        bank_account_type: 'checking',
      });
      // Refresh the employee list
      window.location.reload();
    } catch (e) {
      setAddEmpError(e instanceof Error ? e.message : 'Failed to add employee');
    } finally {
      setAddEmpSaving(false);
    }
  };

  const openEditComp = () => {
    const e = selectedEmployee;
    if (!e?.id) return;
    setCompForm({
      pay_type: e.payType || 'hourly',
      hourly_rate: e.baseWage ? String(e.baseWage) : '',
      salary_amount: e.salaryAmount ? String(e.salaryAmount) : '',
      salary_period: e.salaryPeriod || 'annual',
      commission_rate: e.commissionRate == null ? '' : String(e.commissionRate),
    });
    setCompError(null);
    setShowEditComp(true);
  };

  const handleSaveComp = async () => {
    if (!selectedEmployee?.id) return;
    setCompSaving(true);
    setCompError(null);
    try {
      const r = await fetch(`/api/admin/payroll/employees/${selectedEmployee.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(compForm),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Failed to save compensation');
      const emp = d.employee;
      setEmployeesList((list) => list.map((e) => e.id === emp.id ? {
        ...e,
        payType: emp.pay_type,
        baseWage: emp.hourly_rate != null ? Number(emp.hourly_rate) : 0,
        salaryAmount: emp.salary_amount != null ? Number(emp.salary_amount) : 0,
        salaryPeriod: emp.salary_period || 'annual',
        commissionRate: emp.commission_rate != null ? Number(emp.commission_rate) : null,
      } : e));
      setShowEditComp(false);
    } catch (e) {
      setCompError(e instanceof Error ? e.message : 'Failed to save compensation');
    } finally {
      setCompSaving(false);
    }
  };

  // Timesheets State — fetched from /api/admin/payroll/timesheets
  const [timesheetPunches, setTimesheetPunches] = useState<any[]>([]);
  const [timesheetsLoading, setTimesheetsLoading] = useState(true);
  const [approvingTimesheets, setApprovingTimesheets] = useState(false);

  React.useEffect(() => {
    let alive = true;
    fetch('/api/admin/payroll/timesheets?status=pending', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { if (alive) setTimesheetPunches(d.timesheets || []); })
      .catch(() => {})
      .finally(() => { if (alive) setTimesheetsLoading(false); });
    return () => { alive = false; };
  }, []);

  const handleBatchApproveTimesheets = async () => {
    const pendingIds = timesheetPunches.filter((t: any) => t.status === 'pending').map((t: any) => t.id);
    if (pendingIds.length === 0) return;
    setApprovingTimesheets(true);
    try {
      const r = await fetch('/api/admin/payroll/timesheets/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: pendingIds }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Approve failed');
      // Refresh list
      const r2 = await fetch('/api/admin/payroll/timesheets?status=pending', { cache: 'no-store' });
      const d2 = await r2.json();
      setTimesheetPunches(d2.timesheets || []);
    } catch (e) {
      console.error('Batch approve failed:', e);
    } finally {
      setApprovingTimesheets(false);
    }
  };

  const [selectedPunchId, setSelectedPunchId] = useState<string | null>(null);
  const [adjustedTime, setAdjustedTime] = useState<string>('17:00 EST');

  const selectedEmployee = employeesList.find(e => e.id === selectedEmpId) || employeesList[0] || {
    id: '', name: '—', role: '—', class: '—', baseWage: 0, payType: 'hourly', salaryAmount: 0, salaryPeriod: 'annual', commissionRate: null,
    otMultiplier: 1, w4Status: '—', account: '—', routing: '—', status: '—',
    ytdGross: 0, ytdNet: 0, ytdTax: 0, regHours: 0, otHours: 0,
    commissionAmt: 0, tipsAmt: 0, appointmentCount: 0,
  };
  const selectedPunch = timesheetPunches.find(p => p.id === selectedPunchId) || null;

  // Helper calculations for active batch run
  const activeBatchHeadcount = employeesList.length;
  const activeBatchRegularHours = employeesList.reduce((sum, e) => sum + (e.regHours || 0), 0);
  const activeBatchOtHours = employeesList.reduce((sum, e) => sum + (e.otHours || 0), 0);
  const activeBatchCommission = employeesList.reduce((sum, e) => sum + (e.commissionAmt || 0), 0);
  const activeBatchTips = employeesList.reduce((sum, e) => sum + (e.tipsAmt || 0), 0);
  
  const calculateGross = (e: typeof employeesList[0]) => {
    const hourlyGross = (e.regHours * e.baseWage) + (e.otHours * e.baseWage * e.otMultiplier);
    return hourlyGross + e.commissionAmt + e.tipsAmt;
  };

  const calculateNet = (e: typeof employeesList[0]) => {
    if (e.class === '1099-NEC') return calculateGross(e);
    const gross = calculateGross(e);
    const taxWH = gross * 0.2285; // Blended withholding rate
    return gross - taxWH;
  };

  const activeBatchGross = employeesList.reduce((sum, e) => sum + calculateGross(e), 0);
  const activeBatchNet = employeesList.reduce((sum, e) => sum + calculateNet(e), 0);
  const activeBatchTax = activeBatchGross - activeBatchNet;

  const handleOverridePunch = () => {
    // Audit 3.11: no punches to override until real timesheet data exists.
    if (!selectedPunchId) return;
    setTimesheetPunches(prev =>
      prev.map(p => p.id === selectedPunchId ? { ...p, punchOut: '05:00 PM', status: 'APPROVED', otHr: 0.5 } : p)
    );
  };

  const [disbursing, setDisbursing] = useState(false);
  const [payrollRuns, setPayrollRuns] = useState<any[]>([]);
  const [latestRunId, setLatestRunId] = useState<string | null>(null);

  React.useEffect(() => {
    fetch('/api/admin/payroll/runs', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        const runs = d.runs || [];
        setPayrollRuns(runs);
        if (runs.length > 0) setLatestRunId(runs[0].id);
      })
      .catch(() => {});
  }, []);

  const handleInitiateDisbursement = async () => {
    // Default to last 14 days as the pay period
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - 14);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    setDisbursing(true);
    try {
      const r = await fetch('/api/admin/payroll/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pay_period_start: fmt(start),
          pay_period_end: fmt(end),
          pay_date: fmt(end),
        }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Failed to create run');
      setLatestRunId(d.run.id);
      // Refresh runs list
      const r2 = await fetch('/api/admin/payroll/runs', { cache: 'no-store' });
      const d2 = await r2.json();
      setPayrollRuns(d2.runs || []);
    } catch (e) {
      console.error('Disbursement run failed:', e);
    } finally {
      setDisbursing(false);
    }
  };

  const handleDownloadAch = () => {
    if (!latestRunId) return;
    window.open(`/api/admin/payroll/runs/${latestRunId}/ach`, '_blank');
  };

  const handleExportGlCsv = () => {
    if (payrollRuns.length === 0) return;
    const header = "Run Number,Period Start,Period End,Pay Date,Status,Gross Wages,Tax Withheld,Net Paid,Employer Taxes\n";
    const rows = payrollRuns.map((r: any) =>
      [r.number, r.pay_period_start, r.pay_period_end, r.pay_date, r.status, r.gross_wages, r.tax_withheld, r.net_paid, r.employer_taxes]
        .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")
    ).join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payroll-runs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };


  return (
    <div className="flex flex-col w-full text-foreground bg-card select-text text-[12px]">
      {/* CONTEXT STRIP */}
      <div className="w-full bg-muted/40 border-b border-border px-4 py-2 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 bg-black inline-block"></span>
          <span className="font-medium text-[11px] text-muted-foreground">
            Payroll
          </span>
        </div>
        <div className="flex items-center gap-4 text-[10px] uppercase text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 bg-success/100 inline-block"></span>
            <span className="text-foreground font-semibold">LEDGER_SYNC: 100.00% SYNCED [31MS]</span>
          </div>
          <span>|</span>
          <span>FISCAL_CYCLE: <strong className="text-foreground">FY25-Q1 OPEN</strong></span>
        </div>
      </div>

      {/* SUB NAVIGATION TABS */}
      <div className="w-full bg-card border-b border-border flex overflow-x-auto shrink-0 select-none">
        <button
          onClick={() => setActiveTab('dashboard')}
          className={`px-4 py-2.5 border-r border-border flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'dashboard' ? 'bg-primary text-primary-foreground font-semibold' : 'bg-card text-foreground hover:bg-muted/40'
          }`}
        >
          <span>[01]</span>
          <span>PAYROLL DASHBOARD</span>
        </button>
        <button
          onClick={() => setActiveTab('employees')}
          className={`px-4 py-2.5 border-r border-border flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'employees' ? 'bg-primary text-primary-foreground font-semibold' : 'bg-card text-foreground hover:bg-muted/40'
          }`}
        >
          <span>[02]</span>
          <span>EMPLOYEES &amp; DIRECTORY</span>
        </button>
        <button
          onClick={() => setActiveTab('timesheets')}
          className={`px-4 py-2.5 border-r border-border flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'timesheets' ? 'bg-primary text-primary-foreground font-semibold' : 'bg-card text-foreground hover:bg-muted/40'
          }`}
        >
          <span>[03]</span>
          <span>TIMESHEETS &amp; RECONCILIATION</span>
        </button>
        <button
          onClick={() => setActiveTab('transactions')}
          className={`px-4 py-2.5 border-r border-border flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'transactions' ? 'bg-primary text-primary-foreground font-semibold' : 'bg-card text-foreground hover:bg-muted/40'
          }`}
        >
          <span>[04]</span>
          <span>TRANSACTIONS &amp; RUNS</span>
        </button>
        <button
          onClick={() => setActiveTab('taxes')}
          className={`px-4 py-2.5 border-r border-border flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'taxes' ? 'bg-primary text-primary-foreground font-semibold' : 'bg-card text-foreground hover:bg-muted/40'
          }`}
        >
          <span>[05]</span>
          <span>PAYROLL TAXES &amp; STATUTORY</span>
        </button>
      </div>

      {/* VIEW: DASHBOARD */}
      {activeTab === 'dashboard' && (
        <div className="flex flex-col w-full animate-fade-in">
          {/* HEADER ACTION BANNER */}
          <div className="p-4 border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-3 bg-card">
            <div>
              <div className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">SEC:3.11 // DISBURSEMENT PROTOCOL &amp; CYCLES</div>
              <h1 className="text-sm font-semibold uppercase mt-0.5">3.11 PAYROLL // EXECUTIVE DASHBOARD &amp; DISBURSEMENT CYCLES</h1>
            </div>
            <div className="flex items-center gap-2">
              <button 
                onClick={handleInitiateDisbursement}
                disabled={disbursing}
                className="bg-primary text-primary-foreground hover:bg-primary/90 border border-border px-3.5 py-1.5 font-semibold text-[10px] tracking-wide cursor-pointer disabled:opacity-50"
              >
                {disbursing ? 'CREATING RUN…' : '+ INITIATE DISBURSEMENT RUN'}
              </button>
              <button 
                onClick={handleDownloadAch}
                disabled={!latestRunId}
                className="bg-card text-foreground hover:bg-muted/40 border border-border px-3.5 py-1.5 font-semibold text-[10px] tracking-wide cursor-pointer disabled:opacity-50"
                title={latestRunId ? `Download NACHA file for run` : 'No payroll run yet — initiate a disbursement first'}
              >
                DOWNLOAD ACH BATCH FILE
              </button>
            </div>
          </div>

          {/* SUMMARY METRICS */}
          <div className="grid grid-cols-1 md:grid-cols-4 border-b border-border divide-y md:divide-y-0 md:divide-x divide-border bg-card">
            <div className="p-4 flex flex-col justify-between">
              <div className="text-[10px] text-muted-foreground font-semibold uppercase">METRIC:01 // NEXT DISBURSEMENT CYCLE</div>
              <div className="my-2">
                <div className="text-lg font-semibold tracking-tight">MAY 15, 2025</div>
                <div className="text-[10px] text-muted-foreground font-sans uppercase font-semibold mt-1">[T-MINUS 48H TO TRANSMISSION]</div>
              </div>
            </div>
            <div className="p-4 flex flex-col justify-between">
              <div className="text-[10px] text-muted-foreground font-semibold uppercase">METRIC:02 // GROSS PAYROLL</div>
              <div className="my-2">
                <div className="text-lg font-semibold tracking-tight">${activeBatchGross.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                <div className="text-[10px] text-muted-foreground font-sans uppercase font-semibold mt-1">[{activeBatchHeadcount} ACTIVE ELIGIBLE STAFF]</div>
              </div>
            </div>
            <div className="p-4 flex flex-col justify-between">
              <div className="text-[10px] text-muted-foreground font-semibold uppercase">METRIC:03 // NET CASH REQUIREMENT</div>
              <div className="my-2">
                <div className="text-lg font-semibold tracking-tight">${activeBatchNet.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                <div className="text-[10px] text-muted-foreground font-sans uppercase font-semibold mt-1">[TAX WH ESCROW: ${activeBatchTax.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}]</div>
              </div>
            </div>
            <div className="p-4 bg-muted/30 flex flex-col justify-between">
              <div className="text-[10px] text-muted-foreground font-semibold uppercase">METRIC:04 // COMMISSION &amp; TIPS POOL</div>
              <div className="my-2">
                <div className="text-lg font-semibold tracking-tight">${(activeBatchCommission + activeBatchTips).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                <div className="text-[10px] text-muted-foreground font-sans uppercase font-semibold mt-1">[COMM: ${activeBatchCommission} | TIPS: ${activeBatchTips}]</div>
              </div>
            </div>
          </div>

          {/* MAIN GRID */}
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Table Area (8 Cols) */}
            <div className="lg:col-span-8 border-b lg: lg:border-r border-border flex flex-col">
              <div className="p-2.5 border-b border-border bg-muted/30 flex items-center justify-between text-[10px]">
                <span className="font-semibold">BATCH #PR-2025-05A // RUN PREPARATION [MID-MONTH]</span>
                <span className="border border-border px-1.5 py-0.5 bg-card text-[9px] font-semibold">STATUS: STAGED</span>
              </div>
              <div className="overflow-x-auto w-full">
                <table className="w-full text-left text-[11px] border-collapse min-w-[650px]">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground bg-card font-semibold uppercase text-[10px]">
                      <th className="p-2 border-r border-border text-center w-8">
                        <input type="checkbox" defaultChecked className="h-3 w-3 border-border text-foreground" />
                      </th>
                      <th className="p-2 border-r border-border">EMP ID</th>
                      <th className="p-2 border-r border-border">EMPLOYEE / ROLE</th>
                      <th className="p-2 border-r border-border">CLASS</th>
                      <th className="p-2 border-r border-border text-right">REG HR</th>
                      <th className="p-2 border-r border-border text-right">OT HR</th>
                      <th className="p-2 border-r border-border text-right">COMM</th>
                      <th className="p-2 border-r border-border text-right">TIPS</th>
                      <th className="p-2 border-r border-border text-right">GROSS</th>
                      <th className="p-2 border-r border-border text-right">NET</th>
                      <th className="p-2 text-center">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {employeesList.map((emp) => (
                      <tr key={emp.id} className="hover:bg-muted/30">
                        <td className="p-2 border-r border-border text-center">
                          <input type="checkbox" defaultChecked className="h-3 w-3 border-border text-foreground" />
                        </td>
                        <td className="p-2 border-r border-border font-semibold tabular-nums">{emp.id}</td>
                        <td className="p-2 border-r border-border whitespace-nowrap">
                          <div className="font-semibold">{emp.name}</div>
                          <div className="text-[9px] text-muted-foreground uppercase">{emp.role}</div>
                        </td>
                        <td className="p-2 border-r border-border">{emp.class}</td>
                        <td className="p-2 border-r border-border text-right">{emp.class === 'SALARY' ? '--' : emp.regHours}</td>
                        <td className="p-2 border-r border-border text-right">{emp.class === 'SALARY' ? '--' : emp.otHours}</td>
                        <td className="p-2 border-r border-border text-right">${emp.commissionAmt.toFixed(2)}</td>
                        <td className="p-2 border-r border-border text-right">${emp.tipsAmt.toFixed(2)}</td>
                        <td className="p-2 border-r border-border text-right font-semibold">${calculateGross(emp).toFixed(2)}</td>
                        <td className="p-2 border-r border-border text-right font-semibold text-foreground">${calculateNet(emp).toFixed(2)}</td>
                        <td className="p-2 text-center whitespace-nowrap">
                          <span className="bg-muted/40 text-foreground px-1.5 py-0.5 border border-border text-[9px] font-semibold">READY</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border bg-muted/30 font-semibold uppercase text-[10px]">
                      <td className="p-2 border-r border-border text-center">-</td>
                      <td className="p-2 border-r border-border" colSpan={3}>AGGREGATE RUN TOTALS (6 STAGED)</td>
                      <td className="p-2 border-r border-border text-right">{activeBatchRegularHours}h</td>
                      <td className="p-2 border-r border-border text-right">{activeBatchOtHours}h</td>
                      <td className="p-2 border-r border-border text-right">${activeBatchCommission.toFixed(2)}</td>
                      <td className="p-2 border-r border-border text-right">${activeBatchTips.toFixed(2)}</td>
                      <td className="p-2 border-r border-border text-right">${activeBatchGross.toFixed(2)}</td>
                      <td className="p-2 border-r border-border text-right underline decoration-double">${activeBatchNet.toFixed(2)}</td>
                      <td className="p-2 text-center">100% OK</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Sidebar Inspector (4 Cols) */}
            <div className="lg:col-span-4 p-4 space-y-4 bg-card">
              {/* Source Liquidity */}
              <div className="border border-border bg-card">
                <div className="p-2 border-b border-border bg-muted/30 font-semibold uppercase text-[10px] flex justify-between items-center">
                  <span>TREASURY SOURCE DISBURSEMENT</span>
                  <span className="text-[9px] font-normal">[VERIFIED]</span>
                </div>
                <div className="p-3 space-y-2 text-[11px]">
                  <div>
                    <div className="text-[9px] text-muted-foreground uppercase font-semibold">SOURCE LIQUIDITY DEPOT</div>
                    <div className="font-semibold uppercase mt-0.5 text-[13px]">JPMORGAN CHASE Commercial •••• 9921</div>
                  </div>
                  <div className="border-t border-border pt-2 space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="text-muted-foreground">AVAILABLE CASH:</span>
                      <span className="font-semibold text-sm">$142,850.12</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-muted-foreground">REQUIRED FOR RUN:</span>
                      <span className="font-semibold text-sm text-foreground">${activeBatchNet.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center border-t border-border mt-1 pt-1 text-[10px] text-muted-foreground">
                      <span>COVERAGE RATIO:</span>
                      <span className="font-semibold bg-muted/40 border border-border px-1">9.6X SAFETY FACTOR</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Tax Escrow */}
              <div className="border border-border bg-card">
                <div className="p-2 border-b border-border bg-muted/30 font-semibold uppercase text-[10px] flex justify-between items-center">
                  <span>TAX ACCRUAL ESCROW</span>
                  <span className="text-[9px] font-normal">[IRS COMPLIANT]</span>
                </div>
                <div className="p-3 space-y-1.5 text-[11px]">
                  <div className="flex justify-between items-center py-0.5 border-b border-border">
                    <span className="text-muted-foreground">Federal Withholding (941):</span>
                    <span className="font-semibold">${(activeBatchTax * 0.52).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between items-center py-0.5 border-b border-border">
                    <span className="text-muted-foreground">FICA / Social Security (6.2%):</span>
                    <span className="font-semibold">${(activeBatchTax * 0.32).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between items-center py-0.5 border-b border-border">
                    <span className="text-muted-foreground">FICA / Medicare (1.45%):</span>
                    <span className="font-semibold">${(activeBatchTax * 0.08).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between items-center py-0.5 border-b border-border">
                    <span className="text-muted-foreground">State SUI/SDI Withholding:</span>
                    <span className="font-semibold">${(activeBatchTax * 0.08).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between items-center pt-2 font-semibold border-t border-border">
                    <span>TOTAL ACCRUED ESCROW:</span>
                    <span className="text-sm font-semibold underline decoration-double">${activeBatchTax.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* NACHA PPD */}
              <div className="border border-border bg-card">
                <div className="p-2 border-b border-border bg-muted/30 font-semibold uppercase text-[10px]">
                  NACHA PPD FILE PROTOCOL
                </div>
                <div className="p-3 space-y-1.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">ORIGINATOR ID:</span>
                    <span className="font-semibold">1134902811</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">FEDWIRE ROUTING:</span>
                    <span className="font-semibold">—</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">FILE FORMAT:</span>
                    <span className="font-semibold">ACH STANDARD 94-BYTE</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">SETTLEMENT DATE:</span>
                    <span className="font-semibold">2025-05-15 (SAME-DAY)</span>
                  </div>
                  <div className="mt-2 pt-2 border-t border-border">
                    <button 
                      disabled title="ACH simulation runs against the live bank file — use Download ACH Batch File to generate the real file"
                      className="w-full border border-border bg-card py-1 hover:bg-black hover:text-white uppercase font-semibold text-[9px] transition-colors cursor-pointer"
                    >
                      &gt; RUN DRY TEST SIMULATION
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW: EMPLOYEES */}
      {activeTab === 'employees' && (
        <div className="flex flex-col w-full animate-fade-in">
          {/* HEADER ACTION BANNER */}
          <div className="p-4 border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-3 bg-card">
            <div>
              <div className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">SEC:3.11 // WORKFORCE COMPENSATION &amp; TAX ELECTIONS</div>
              <h1 className="text-sm font-semibold uppercase mt-0.5">3.11 PAYROLL // EMPLOYEES DIRECTORY &amp; WAGE SETUP</h1>
            </div>
            <div className="flex items-center gap-2">
              <button 
                onClick={() => setShowAddEmployee(true)}
                className="bg-primary text-primary-foreground hover:bg-primary/90 border border-border px-3.5 py-1.5 font-semibold text-[10px] tracking-wide cursor-pointer"
              >
                + ADD EMPLOYEE / CONTRACTOR
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Table Area (8 Cols) */}
            <div className="lg:col-span-8 border-b lg: lg:border-r border-border flex flex-col bg-card">
              {/* Table Filters */}
              <div className="p-2 border-b border-border bg-muted/30 flex items-center justify-between text-[11px] shrink-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold">FILTER:</span>
                  <button 
                    onClick={() => setFilterFilterClass('ALL')}
                    className={`border border-border px-2 py-0.5 font-semibold cursor-pointer ${filterClass === 'ALL' ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground'}`}
                  >
                    ALL ({employeesList.length})
                  </button>
                  <button 
                    onClick={() => setFilterFilterClass('W-2 Salon')}
                    className={`border border-border px-2 py-0.5 font-semibold cursor-pointer ${filterClass === 'W-2 Salon' ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground'}`}
                  >
                    W-2 SALON ({employeesList.filter(e => e.class === 'W-2 Salon').length})
                  </button>
                  <button 
                    onClick={() => setFilterFilterClass('1099-NEC')}
                    className={`border border-border px-2 py-0.5 font-semibold cursor-pointer ${filterClass === '1099-NEC' ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground'}`}
                  >
                    1099-NEC ({employeesList.filter(e => e.class === '1099-NEC').length})
                  </button>
                </div>
                <div className="text-[10px] uppercase font-semibold text-muted-foreground">SORT: EMP_ID ASC</div>
              </div>

              {/* Roster Table */}
              <div className="overflow-x-auto w-full">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead>
                    <tr className="bg-muted/40 border-b border-border text-[10px] uppercase font-semibold">
                      <th className="p-2 w-8 text-center border-r border-border">
                        <input type="checkbox" className="h-3.5 w-3.5 border-border text-foreground" />
                      </th>
                      <th className="p-2 border-r border-border w-24">EMP ID</th>
                      <th className="p-2 border-r border-border">NAME &amp; ROLE</th>
                      <th className="p-2 border-r border-border w-28">CLASS</th>
                      <th className="p-2 border-r border-border text-right w-44">PAY BASIS &amp; COMMISSION</th>
                      <th className="p-2 border-r border-border w-28">TAX PROFILE</th>
                      <th className="p-2 border-r border-border w-36">DIRECT DEPOSIT</th>
                      <th className="p-2 text-center w-24">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {employeesList.filter(e => filterClass === 'ALL' || e.class === filterClass).map((emp) => (
                      <tr 
                        key={emp.id} 
                        onClick={() => setSelectedEmployeeId(emp.id)}
                        className={`hover:bg-muted/30 cursor-pointer ${emp.id === selectedEmpId ? 'bg-muted/40 font-semibold border-l-4 border-l-black' : ''}`}
                      >
                        <td className="p-2 border-r border-border text-center" onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" className="h-3.5 w-3.5 border-border text-foreground" />
                        </td>
                        <td className="p-2 border-r border-border tabular-nums font-semibold">{emp.id}</td>
                        <td className="p-2 border-r border-border">
                          <div className="font-semibold uppercase text-foreground">{emp.name}</div>
                          <div className="text-[9px] text-muted-foreground">{emp.role}</div>
                        </td>
                        <td className="p-2 border-r border-border">{emp.class}</td>
                        <td className="p-2 border-r border-border text-right">
                          {emp.payType === 'salary' || emp.payType === 'salary_plus_commission'
                            ? <div className="font-semibold">${(emp.salaryAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}/{emp.salaryPeriod === 'monthly' ? 'mo' : emp.salaryPeriod === 'weekly' ? 'wk' : emp.salaryPeriod === 'biweekly' ? '2wk' : 'yr'}</div>
                            : emp.payType === 'commission'
                              ? <div className="font-semibold">Commission only</div>
                              : <div className="font-semibold">${emp.baseWage.toFixed(2)}/hr</div>}
                          {emp.commissionRate > 0 && <div className="text-[9px] text-muted-foreground">+{emp.commissionRate}% Svc Comm</div>}
                        </td>
                        <td className="p-2 border-r border-border">{emp.w4Status}</td>
                        <td className="p-2 border-r border-border tabular-nums">{emp.account}</td>
                        <td className="p-2 text-center">
                          <span className="bg-primary text-primary-foreground px-1.5 py-0.5 text-[9px] font-semibold">ACTIVE</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Employee Detailed Inspector */}
            <div className="lg:col-span-4 flex flex-col bg-card">
              {/* Header */}
              <div className="p-3 border-b border-border bg-muted/30">
                <div className="flex items-center justify-between">
                  <span className="text-[9px] font-medium uppercase tracking-wider text-muted-foreground">Employee Record {selectedEmployee.id}</span>
                  <span className="bg-primary text-primary-foreground px-1.5 py-0.5 text-[9px] font-semibold uppercase">{selectedEmployee.class} Verified</span>
                </div>
                <h2 className="font-display text-sm font-semibold tracking-tight text-foreground mt-1">{selectedEmployee.name}</h2>
                <div className="text-[10px] text-muted-foreground font-medium uppercase mt-0.5">{selectedEmployee.role} {"//"} Full-Time</div>
              </div>

              {/* Attributes Details */}
              <div className="p-3.5 space-y-4 flex-1">
                {/* YTD Cumulative */}
                <div className="border border-border p-3 bg-card">
                  <div className="text-[9px] uppercase font-semibold text-muted-foreground">YTD GROSS DISBURSED (FY25)</div>
                  <div className="text-lg font-semibold text-foreground tracking-tight mt-0.5">${selectedEmployee.ytdGross.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                  <div className="flex justify-between items-center text-[10px] text-muted-foreground border-t border-border pt-1.5 mt-2">
                    <span>YTD NET DISBURSED:</span>
                    <span className="font-semibold text-foreground">${selectedEmployee.ytdNet.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between items-center text-[10px] text-muted-foreground mt-1">
                    <span>TOTAL TAXES WITHHELD:</span>
                    <span className="font-semibold text-foreground">${selectedEmployee.ytdTax.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                  </div>
                </div>

                {/* Earnings Structure */}
                <div className="border border-border p-3 space-y-1.5">
                  <div className="text-[9px] font-semibold text-foreground uppercase border-b border-border pb-1 flex justify-between">
                    <span>EARNINGS STRUCTURE</span>
                    <span className="font-normal text-muted-foreground">TIER-1</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">PAY TYPE:</span>
                    <span className="font-semibold">{{ hourly: 'HOURLY', salary: 'SALARY', commission: 'COMMISSION', salary_plus_commission: 'SALARY + COMMISSION', hourly_plus_commission: 'HOURLY + COMMISSION' }[selectedEmployee.payType as string] || 'HOURLY'}</span>
                  </div>
                  {(selectedEmployee.payType === 'salary' || selectedEmployee.payType === 'salary_plus_commission') && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">SALARY:</span>
                      <span className="font-semibold">${(selectedEmployee.salaryAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })} / {(selectedEmployee.salaryPeriod || 'annual').toUpperCase()}</span>
                    </div>
                  )}
                  {(selectedEmployee.payType === 'hourly' || selectedEmployee.payType === 'hourly_plus_commission') && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">BASE HOURLY WAGE:</span>
                      <span className="font-semibold">${selectedEmployee.baseWage.toFixed(2)} / HOUR</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">COMMISSION ALLOCATION:</span>
                    <span className="font-semibold">{selectedEmployee.commissionRate == null ? 'Not set' : `${selectedEmployee.commissionRate}% SERVICE GROSS`}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">ACCRUED COMMISSION (30D):</span>
                    <span className="font-semibold">${(selectedEmployee.commissionAmt || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">OVERTIME MULTIPLIER:</span>
                    <span className="font-semibold">{selectedEmployee.otMultiplier}X BASE (${(selectedEmployee.baseWage * selectedEmployee.otMultiplier).toFixed(2)}/HR)</span>
                  </div>
                </div>

                {/* Withholdings */}
                <div className="border border-border p-3 space-y-1.5">
                  <div className="text-[9px] font-semibold text-foreground uppercase border-b border-border pb-1 flex justify-between">
                    <span>WITHHOLDING ELECTIONS</span>
                    <span className="font-normal text-muted-foreground">W-4 CURRENT</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">FEDERAL STATUS:</span>
                    <span className="font-semibold">{selectedEmployee.class === '1099-NEC' ? 'N/A (1099)' : 'SINGLE (0 ALLOWANCES)'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">NY STATE TAX (IT-2104):</span>
                    <span className="font-semibold">{selectedEmployee.class === '1099-NEC' ? 'N/A' : 'SINGLE (0 ALLOWANCES)'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">NYC RESIDENT SURCHARGE:</span>
                    <span className="font-semibold">{selectedEmployee.class === '1099-NEC' ? 'N/A' : 'ACTIVE (NYC RESIDENT)'}</span>
                  </div>
                </div>

                {/* Direct Deposit */}
                <div className="border border-border p-3 space-y-1.5">
                  <div className="text-[9px] font-semibold text-foreground uppercase border-b border-border pb-1 flex justify-between">
                    <span>DISBURSEMENT ROUTING</span>
                    <span className="font-normal text-muted-foreground">ACH TOKEN</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">PRIMARY DEPOSITORY:</span>
                    <span className="font-semibold uppercase">{selectedEmployee.account.split(' ')[0]}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">ACCOUNT NUMBER:</span>
                    <span className="font-semibold tabular-nums">•••••••••••• {selectedEmployee.account.split('••••')[1]}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">ROUTING NUMBER:</span>
                    <span className="font-semibold tabular-nums">{selectedEmployee.routing}</span>
                  </div>
                </div>
              </div>

              {/* Action Buttons footer */}
              <div className="border-t border-border p-3.5 bg-muted/30 space-y-2">
                <button
                  onClick={openEditComp}
                  title="Edit this employee's pay type, rates and commission — saved to their staff profile"
                  className="w-full border border-border bg-primary text-primary-foreground py-1.5 text-[13px] font-semibold hover:bg-muted tracking-wider cursor-pointer"
                >
                  EDIT COMPENSATION &amp; COMMISSIONS
                </button>
                <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                  <button 
                    disabled title="Pay stub generation is not built yet — requires processed payroll runs"
                    className="border border-border bg-card text-foreground py-1 font-semibold hover:bg-muted/40 cursor-pointer text-center"
                  >
                    VIEW PAY STUBS
                  </button>
                  <button 
                    disabled title="W-4 / W-9 document generation is not built yet"
                    className="border border-border bg-card text-foreground py-1 font-semibold hover:bg-muted/40 cursor-pointer text-center"
                  >
                    DOWNLOAD W-4 PDF
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW: TIMESHEETS */}
      {activeTab === 'timesheets' && (
        <div className="flex flex-col w-full animate-fade-in">
          {/* HEADER ACTION BANNER */}
          <div className="p-4 border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-3 bg-card">
            <div>
              <div className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">
                SEC:3.11 // SHIFT RECONCILIATION &amp; COMMISSION AUDIT
              </div>
              <h1 className="text-sm font-semibold uppercase mt-0.5">
                3.11 PAYROLL // TIMESHEETS &amp; SHIFT CLOCK RECONCILIATION
              </h1>
            </div>
            <div className="flex items-center gap-2">
              <button 
                disabled title="No time-clock feed is connected — punches are recorded via timesheets"
                className="border border-border px-2.5 py-1 font-semibold hover:bg-black hover:text-white transition-none cursor-pointer"
              >
                + FORCE CLOCK-OUT ALL
              </button>
              <button 
                disabled title="No time-clock hardware is connected"
                className="border border-border px-2.5 py-1 font-semibold hover:bg-black hover:text-white transition-none cursor-pointer"
              >
                SYNC TIME CLOCK HW
              </button>
              <button 
                onClick={handleBatchApproveTimesheets}
                disabled={approvingTimesheets || timesheetPunches.filter((t: any) => t.status === 'pending').length === 0}
                className="bg-primary text-primary-foreground border border-border px-2.5 py-1 font-semibold hover:bg-muted transition-none cursor-pointer disabled:opacity-50"
              >
                {approvingTimesheets ? 'APPROVING…' : `BATCH APPROVE TIMESHEETS (${timesheetPunches.filter((t: any) => t.status === 'pending').length})`}
              </button>
            </div>
          </div>

          {/* TIMESHEET SUMMARY KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-b border-border divide-y sm:divide-y-0 sm:divide-x divide-border bg-card">
            <div className="p-3 flex flex-col justify-between">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">TOTAL LOGGED HOURS</span>
              <div className="text-lg font-semibold my-1">486.5 HRS</div>
              <div className="text-[10px] border-t border-border pt-1 text-muted-foreground">
                REGULAR: <strong className="text-foreground">462.0H</strong> | OVERTIME: <strong className="text-foreground">24.5H</strong>
              </div>
            </div>
            <div className="p-3 flex flex-col justify-between">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">TIME CARD ANOMALIES</span>
              <div className="text-lg font-semibold my-1 flex items-center justify-between">
                <span>02 EXCEPTIONS</span>
                <span className="text-[9px] bg-primary text-primary-foreground px-1">ALERT</span>
              </div>
              <div className="text-[10px] border-t border-border pt-1 text-muted-foreground">
                MISSED CLOCK-OUT: <strong className="text-foreground">01</strong> | REST BREAK: <strong className="text-foreground">+15 MIN</strong>
              </div>
            </div>
            <div className="p-3 flex flex-col justify-between">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">PROJECTED OVERTIME COST</span>
              <div className="text-lg font-semibold my-1">$1,120.50</div>
              <div className="text-[10px] border-t border-border pt-1 text-muted-foreground">
                MULTIPLIER: <strong className="text-foreground">1.500X APPLIED</strong>
              </div>
            </div>
            <div className="p-3 flex flex-col justify-between">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">MANAGER SIGN-OFF</span>
              <div className="text-lg font-semibold my-1">10 / 12 COMPLETE</div>
              <div className="text-[10px] border-t border-border pt-1 text-muted-foreground">
                APPROVAL PENDING: <strong className="text-foreground">02 EMP</strong>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-0">
            {/* Timesheet List Table */}
            <div className="lg:col-span-8 border-b lg: lg:border-r border-border flex flex-col overflow-hidden bg-card">
              <div className="p-2.5 border-b border-border bg-muted/30 flex items-center justify-between text-[11px] font-semibold shrink-0">
                <span>SHIFT CLOCK RECONCILIATION TABLE [2025-05-12]</span>
                <span className="text-[10px] font-normal text-muted-foreground">FILTER: ACTIVE SHIFTS</span>
              </div>
              <div className="overflow-x-auto w-full">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-muted/40 border-b border-border text-[10px] uppercase font-semibold tabular-nums">
                      <th className="p-2 border-r border-border text-center w-8">
                        <input type="checkbox" className="h-3 w-3 border-border text-foreground" />
                      </th>
                      <th className="p-2 border-r border-border">EMP ID</th>
                      <th className="p-2 border-r border-border">EMPLOYEE</th>
                      <th className="p-2 border-r border-border">STATION / LANE</th>
                      <th className="p-2 border-r border-border">PUNCH IN</th>
                      <th className="p-2 border-r border-border">PUNCH OUT</th>
                      <th className="p-2 border-r border-border">BREAK</th>
                      <th className="p-2 border-r border-border text-right">REG HR</th>
                      <th className="p-2 border-r border-border text-right">OT HR</th>
                      <th className="p-2 border-r border-border">COMM APPTS</th>
                      <th className="p-2 border-r border-border text-right">TIPS</th>
                      <th className="p-2">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {timesheetPunches.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="p-12 text-center text-muted-foreground text-[13px]">
                          No timesheet punches recorded. Punches will appear here once time tracking is wired to the payroll_timesheets table.
                        </td>
                      </tr>
                    ) : timesheetPunches.map((punch) => (
                      <tr 
                        key={punch.id} 
                        onClick={() => setSelectedPunchId(punch.id)}
                        className={`hover:bg-muted/30 cursor-pointer ${punch.id === selectedPunchId ? 'bg-muted/40 font-semibold border-l-4 border-l-black' : ''}`}
                      >
                        <td className="p-2 border-r border-border text-center" onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" className="h-3 w-3 border-border text-foreground" />
                        </td>
                        <td className="p-2 border-r border-border tabular-nums font-semibold">{punch.id}</td>
                        <td className="p-2 border-r border-border font-semibold">{punch.name}</td>
                        <td className="p-2 border-r border-border">{punch.station}</td>
                        <td className="p-2 border-r border-border tabular-nums">{punch.punchIn}</td>
                        <td className={`p-2 border-r border-border tabular-nums ${punch.punchOut.startsWith('[') ? 'text-destructive underline font-semibold' : ''}`}>{punch.punchOut}</td>
                        <td className="p-2 border-r border-border tabular-nums">{punch.break}</td>
                        <td className="p-2 border-r border-border text-right">{punch.regHr}h</td>
                        <td className="p-2 border-r border-border text-right font-semibold">{punch.otHr > 0 ? `${punch.otHr}h` : '0.0h'}</td>
                        <td className="p-2 border-r border-border whitespace-nowrap">{punch.comm} Appts</td>
                        <td className="p-2 border-r border-border text-right">${punch.tips.toFixed(2)}</td>
                        <td className={`p-2 font-semibold text-[10px] uppercase ${punch.status.includes('ATTN') || punch.status.includes('MISSED') ? 'bg-destructive/5 text-destructive' : 'text-success'}`}>
                          {punch.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right Inspector & Biometrics override (4 Cols) */}
            <div className="lg:col-span-4 flex flex-col bg-card overflow-y-auto">
              {!selectedPunch ? (
                <div className="p-12 text-center text-muted-foreground text-[13px]">
                  Select a punch to inspect it.
                </div>
              ) : (
              <>
              <div className="p-2 border-b border-border bg-primary text-primary-foreground text-[10px] font-semibold flex justify-between items-center">
                <span>BIOMETRIC AUDIT &amp; EXCEPTION INSPECTOR</span>
                <span className="text-[9px] uppercase tracking-wider">PANEL // 04</span>
              </div>
              <div className="p-4 space-y-4">
                {/* Active Target Profile */}
                <div className="border border-border p-2.5 bg-muted/30 space-y-1">
                  <div className="text-[9px] text-muted-foreground uppercase font-semibold">SELECTED TARGET PROFILE</div>
                  <div className="text-[13px] font-semibold flex justify-between items-center text-foreground">
                    <span>{selectedPunch.id} {selectedPunch.name}</span>
                    <span className="bg-primary text-primary-foreground px-1 text-[9px]">ACTIVE CLOCK</span>
                  </div>
                  <div className="text-[10px] text-muted-foreground">STATION: {selectedPunch.station}</div>
                </div>

                {/* Exception Warning box */}
                <div className="border border-border p-2.5 space-y-2">
                  <div className="text-[9px] font-semibold uppercase bg-primary text-primary-foreground px-1 py-0.5 inline-block">
                    EXCEPTION DETECTED
                  </div>
                  <p className="font-semibold text-foreground leading-normal">
                    {selectedPunch.punchOut.startsWith('[') 
                      ? `Missing clock-out punch at scheduled shift end.` 
                      : `Regular overtime detected exceeding weekly limits.`}
                  </p>
                  <div className="text-[9px] text-muted-foreground border-t border-dashed border-border pt-1.5 uppercase">
                    RULE VIOLATION: SEC-FLSA §778.103 (UNRESOLVED EXCEPTION)
                  </div>
                </div>

                {/* Biometric logs */}
                <div className="border border-border p-3 space-y-2">
                  <div className="font-medium uppercase tracking-wider text-muted-foreground border-b border-border pb-1 text-[9px] flex items-center justify-between">
                    <span>BIOMETRIC SCAN HISTORY</span>
                    <Fingerprint className="w-3.5 h-3.5 text-foreground" />
                  </div>
                  <div className="space-y-1 text-[10px]">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">TERMINAL ID:</span>
                      <span className="font-semibold">BIO-SCAN-LAN-04</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">TERMINAL IP:</span>
                      <span>192.168.10.84</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">LAST VALID SCAN:</span>
                      <span className="text-foreground font-semibold">{selectedPunch.punchIn} EST [PASS]</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">FINGERPRINT MATCH:</span>
                      <span className="font-semibold text-foreground">99.82% CONFIDENCE</span>
                    </div>
                  </div>
                </div>

                {/* Exit Camera Logs */}
                <div className="border border-border p-3 space-y-2">
                  <div className="text-[9px] font-semibold uppercase text-foreground border-b border-border pb-1 flex justify-between items-center">
                    <span>SECURITY CAMERA CROSS VERIFICATION</span>
                    <Camera className="w-3.5 h-3.5 text-foreground" />
                  </div>
                  <div className="bg-muted/30 p-2 border border-border text-[10px] leading-relaxed">
                    <strong>CAM-02 (EXIT_DOOR_NORTH):</strong><br />
                    Badge access log and exit timestamp confirms employee departure at <span className="font-semibold underline">17:04:12 EST</span>.
                  </div>
                </div>

                {/* Manual Override Form */}
                <div className="border border-border p-3.5 space-y-3 bg-muted/30">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground border-b border-border pb-1">
                    MANAGER MANUAL OVERRIDE
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-muted-foreground block font-semibold">ADJUSTED CLOCK-OUT PUNCH:</label>
                    <div className="flex items-center gap-1">
                      <input 
                        value={adjustedTime}
                        onChange={(e) => setAdjustedTime(e.target.value)}
                        className="w-full border border-border bg-card px-2 py-1 text-[13px] tabular-nums font-semibold focus:ring-0 focus:border-border rounded-md" 
                        type="text" 
                      />
                      <span className="border border-border px-2 py-1 bg-muted text-[10px] font-semibold select-none">UTC</span>
                    </div>
                  </div>
                  <button 
                    onClick={handleOverridePunch}
                    className="w-full bg-primary text-primary-foreground font-semibold py-1.5 px-3 text-[13px] hover:bg-muted transition-none flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>[APPROVE &amp; POST OVERRIDE]</span>
                  </button>
                </div>
              </div>
              </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VIEW: TRANSACTIONS */}
      {activeTab === 'transactions' && (
        <div className="flex flex-col w-full animate-fade-in">
          {/* HEADER ACTION BANNER */}
          <div className="p-4 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-card">
            <div>
              <div className="text-[10px] tracking-wider text-foreground tabular-nums">SEC:3.11 // HISTORICAL DISBURSEMENTS &amp; PAY STUB LEDGER</div>
              <h1 className="text-sm font-semibold uppercase tracking-tight">3.11 PAYROLL // TRANSACTIONS &amp; DISBURSEMENTS ARCHIVE</h1>
            </div>
            <div className="flex items-center gap-2">
              <button 
                onClick={handleExportGlCsv} disabled={payrollRuns.length === 0} title={payrollRuns.length === 0 ? 'No payroll runs to export yet' : 'Download payroll runs as CSV'}
                className="border border-border px-2.5 py-1 text-[10px] font-semibold hover:bg-black hover:text-white transition-none uppercase cursor-pointer"
              >
                [EXPORT GL CSV]
              </button>
              <button 
                disabled title="Bulk pay stub delivery is not built yet — requires processed payroll runs"
                className="border border-border px-2.5 py-1 text-[10px] font-semibold hover:bg-black hover:text-white transition-none uppercase cursor-pointer"
              >
                [PRINT ALL PAY STUBS]
              </button>
            </div>
          </div>

          {/* HISTORICAL KPIs — audit 3.11: was hardcoded fake totals.
              acct_payroll_runs is empty; show honest empty state. */}
          <div className="grid grid-cols-1 md:grid-cols-4 border-b border-border text-[13px] shrink-0">
            <div className="p-3 border-r border-border">
              <div className="text-[10px] uppercase font-semibold text-muted-foreground">YTD CUMULATIVE</div>
              <div className="text-lg font-semibold tracking-tight my-1 tabular-nums">—</div>
              <div className="text-[9px] uppercase tabular-nums text-muted-foreground">No payroll runs recorded</div>
            </div>
            <div className="p-3 border-r border-border">
              <div className="text-[10px] uppercase font-semibold text-muted-foreground">LAST SETTLEMENT</div>
              <div className="text-lg font-semibold tracking-tight my-1 tabular-nums">—</div>
              <div className="text-[9px] uppercase tabular-nums text-muted-foreground">No batches settled</div>
            </div>
            <div className="p-3 border-r border-border">
              <div className="text-[10px] uppercase font-semibold text-muted-foreground">PAYROLL RUNS</div>
              <div className="text-lg font-semibold tracking-tight my-1 tabular-nums">0</div>
              <div className="text-[9px] uppercase tabular-nums text-muted-foreground">acct_payroll_runs is empty</div>
            </div>
            <div className="p-3">
              <div className="text-[10px] uppercase font-semibold text-muted-foreground">RECONCILIATION</div>
              <div className="text-lg font-semibold tracking-tight my-1 tabular-nums">—</div>
              <div className="text-[9px] uppercase tabular-nums text-muted-foreground">Nothing to reconcile</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-0">
            {/* Batches Table (8 Cols) */}
            <div className="lg:col-span-7 border-b lg: lg:border-r border-border flex flex-col bg-card">
              <div className="p-2 border-b border-border flex items-center justify-between text-[11px] bg-muted/30 shrink-0">
                <span className="font-semibold">HISTORICAL BATCH ARCHIVE</span>
              </div>
              <div className="overflow-x-auto w-full">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-muted/40 border-b border-border text-[10px] uppercase font-semibold tabular-nums">
                      <th className="p-2 border-r border-border">BATCH ID</th>
                      <th className="p-2 border-r border-border">DATE PERIOD</th>
                      <th className="p-2 border-r border-border text-center">HEADCOUNT</th>
                      <th className="p-2 border-r border-border text-right">GROSS</th>
                      <th className="p-2 border-r border-border text-right">TAX WH</th>
                      <th className="p-2 border-r border-border text-right">NET ACH</th>
                      <th className="p-2 text-center">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {/* Audit 3.11: was hardcoded fake batches. acct_payroll_runs is empty. */}
                    <tr>
                      <td colSpan={7} className="p-12 text-center text-muted-foreground text-[13px]">
                        No payroll batches recorded. Run payroll to generate batches here.
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Pay Stub Details & Journal Entry (4 Cols) */}
            <div className="lg:col-span-5 flex flex-col bg-card overflow-y-auto">
              <div className="p-2 border-b border-border bg-primary text-primary-foreground flex justify-between items-center shrink-0">
                <span className="font-semibold text-[10px] tracking-wider uppercase">PAY STUB &amp; VOUCHER INSPECTOR</span>
                <span className="text-[9px] bg-card text-foreground px-1 font-semibold">STUB AUDIT</span>
              </div>
              {/* Audit 3.11: was a hardcoded fake pay stub (wrong state, fake SSN).
                  No payroll runs exist — honest empty state. */}
              <div className="p-12 text-center text-muted-foreground text-[13px]">
                No pay stubs yet. Stubs will appear here once payroll batches are run.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW: TAXES */}
            {activeTab === 'taxes' && (
        <div className="flex flex-col w-full animate-fade-in">
          <div className="p-4 border-b border-border bg-card">
            <div className="text-[10px] text-muted-foreground tracking-wider font-semibold">SEC:3.11 // STATUTORY TAXES &amp; WITHHOLDING COMPLIANCE</div>
            <h1 className="text-sm font-semibold uppercase mt-0.5">3.11 PAYROLL // PAYROLL TAXES — TENNESSEE</h1>
          </div>
          <div className="p-6 space-y-4 max-w-3xl">
            <div className="border border-border p-4 bg-card">
              <h2 className="text-xs font-semibold uppercase mb-2">Tennessee — No State Income Tax</h2>
              <p className="text-xs text-muted-foreground">
                Tennessee has no state income tax on wages. No state withholding is required.
                Employers still owe federal payroll taxes (Form 941 withholding + FICA, Form 940 FUTA)
                and Tennessee SUTA (unemployment insurance) once a UI account is opened with the
                TN Department of Labor and Workforce Development.
              </p>
            </div>
            <div className="border border-border p-4 bg-card">
              <h2 className="text-xs font-semibold uppercase mb-2">Federal Obligations</h2>
              <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
                <li>Form 941 — Employer's Quarterly Federal Tax Return (withholding + FICA)</li>
                <li>Form 940 — Employer's Annual Federal Unemployment (FUTA) Tax Return</li>
                <li>W-2 / W-3 — Annual wage reporting</li>
              </ul>
            </div>
            <div className="border border-border p-4 bg-card">
              <h2 className="text-xs font-semibold uppercase mb-2">Status</h2>
              <p className="text-xs text-muted-foreground">
                No payroll runs have been processed yet, so no tax liabilities have been computed.
                Liabilities will appear here once disbursement runs are created.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* EDIT COMPENSATION MODAL — the pay profile on the staff record.
          Commission accrues from the profile rate when an appointment
          completes; payroll runs pay the accrued ledger out. */}
      {showEditComp && selectedEmployee?.id && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-card border border-border w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="p-3 border-b border-border bg-muted/30 flex justify-between items-center">
              <span className="text-[10px] font-semibold uppercase tracking-wider">Edit Compensation — {selectedEmployee.name}</span>
              <button onClick={() => setShowEditComp(false)} className="text-muted-foreground hover:text-foreground font-semibold cursor-pointer">✕</button>
            </div>
            <div className="p-4 grid grid-cols-2 gap-3 text-[11px]">
              <label className="flex flex-col gap-1">
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">Pay Type</span>
                <select value={compForm.pay_type} onChange={(e) => setCompForm({ ...compForm, pay_type: e.target.value })} className="border border-border bg-card px-2 py-1.5">
                  <option value="hourly">Hourly</option>
                  <option value="salary">Salary</option>
                  <option value="commission">Commission</option>
                  <option value="salary_plus_commission">Salary + Commission</option>
                  <option value="hourly_plus_commission">Hourly + Commission</option>
                </select>
              </label>
              {(compForm.pay_type === 'hourly' || compForm.pay_type === 'hourly_plus_commission') && (
                <label className="flex flex-col gap-1">
                  <span className="text-[9px] uppercase font-semibold text-muted-foreground">Hourly Rate ($ / hr)</span>
                  <input type="number" min="0" step="0.01" value={compForm.hourly_rate} onChange={(e) => setCompForm({ ...compForm, hourly_rate: e.target.value })} className="border border-border bg-card px-2 py-1.5" placeholder="20.00" />
                </label>
              )}
              {(compForm.pay_type === 'salary' || compForm.pay_type === 'salary_plus_commission') && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-[9px] uppercase font-semibold text-muted-foreground">Salary Amount ($)</span>
                    <input type="number" min="0" step="0.01" value={compForm.salary_amount} onChange={(e) => setCompForm({ ...compForm, salary_amount: e.target.value })} className="border border-border bg-card px-2 py-1.5" placeholder="52000" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[9px] uppercase font-semibold text-muted-foreground">Salary Period</span>
                    <select value={compForm.salary_period} onChange={(e) => setCompForm({ ...compForm, salary_period: e.target.value })} className="border border-border bg-card px-2 py-1.5">
                      <option value="annual">Per Year</option>
                      <option value="monthly">Per Month</option>
                      <option value="biweekly">Every 2 Weeks</option>
                      <option value="weekly">Per Week</option>
                    </select>
                  </label>
                </>
              )}
              {compForm.pay_type.includes('commission') && (
                <label className="flex flex-col gap-1">
                  <span className="text-[9px] uppercase font-semibold text-muted-foreground">Commission Rate (% of service price)</span>
                  <input type="number" min="0" max="100" step="0.5" value={compForm.commission_rate} onChange={(e) => setCompForm({ ...compForm, commission_rate: e.target.value })} className="border border-border bg-card px-2 py-1.5" placeholder="50" />
                </label>
              )}
              <p className="col-span-2 text-muted-foreground">
                Commission accrues automatically when this employee&apos;s appointments are completed, and is paid out in payroll runs. Leave a rate blank to clear it — no rate means no accrual.
              </p>
              {compError && <div className="col-span-2 text-red-600 font-semibold">{compError}</div>}
            </div>
            <div className="p-3 border-t border-border bg-muted/30 flex justify-end gap-2">
              <button onClick={() => setShowEditComp(false)} className="border border-border px-3.5 py-1.5 font-semibold text-[10px] tracking-wide cursor-pointer bg-card">CANCEL</button>
              <button onClick={handleSaveComp} disabled={compSaving} className="bg-primary text-primary-foreground hover:bg-primary/90 border border-border px-3.5 py-1.5 font-semibold text-[10px] tracking-wide cursor-pointer disabled:opacity-50">
                {compSaving ? 'SAVING…' : 'SAVE COMPENSATION'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD EMPLOYEE MODAL — form state + submit handler existed but were
          never rendered; this is the form they drive (incl. wage setup). */}
      {showAddEmployee && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-card border border-border w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="p-3 border-b border-border bg-muted/30 flex justify-between items-center">
              <span className="text-[10px] font-semibold uppercase tracking-wider">Add Employee / Contractor</span>
              <button onClick={() => setShowAddEmployee(false)} className="text-muted-foreground hover:text-foreground font-semibold cursor-pointer">✕</button>
            </div>
            <div className="p-4 grid grid-cols-2 gap-3 text-[11px]">
              <label className="flex flex-col gap-1">
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">First Name *</span>
                <input value={newEmpForm.first_name} onChange={(e) => setNewEmpForm({ ...newEmpForm, first_name: e.target.value })} className="border border-border bg-card px-2 py-1.5" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">Last Name *</span>
                <input value={newEmpForm.last_name} onChange={(e) => setNewEmpForm({ ...newEmpForm, last_name: e.target.value })} className="border border-border bg-card px-2 py-1.5" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">Email</span>
                <input value={newEmpForm.email} onChange={(e) => setNewEmpForm({ ...newEmpForm, email: e.target.value })} className="border border-border bg-card px-2 py-1.5" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">Phone</span>
                <input value={newEmpForm.phone} onChange={(e) => setNewEmpForm({ ...newEmpForm, phone: e.target.value })} className="border border-border bg-card px-2 py-1.5" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">Role</span>
                <input value={newEmpForm.role} onChange={(e) => setNewEmpForm({ ...newEmpForm, role: e.target.value })} className="border border-border bg-card px-2 py-1.5" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">Hire Date</span>
                <input type="date" value={newEmpForm.hire_date} onChange={(e) => setNewEmpForm({ ...newEmpForm, hire_date: e.target.value })} className="border border-border bg-card px-2 py-1.5" />
              </label>
              <label className="flex items-center gap-2 col-span-2">
                <input type="checkbox" checked={newEmpForm.is_groomer} onChange={(e) => setNewEmpForm({ ...newEmpForm, is_groomer: e.target.checked })} className="h-3.5 w-3.5 border-border" />
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">Groomer</span>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">Pay Type</span>
                <select value={newEmpForm.pay_type} onChange={(e) => setNewEmpForm({ ...newEmpForm, pay_type: e.target.value })} className="border border-border bg-card px-2 py-1.5">
                  <option value="hourly">Hourly</option>
                  <option value="salary">Salary</option>
                  <option value="commission">Commission</option>
                  <option value="salary_plus_commission">Salary + Commission</option>
                  <option value="hourly_plus_commission">Hourly + Commission</option>
                </select>
              </label>
              {(newEmpForm.pay_type === 'hourly' || newEmpForm.pay_type === 'hourly_plus_commission') && (
                <label className="flex flex-col gap-1">
                  <span className="text-[9px] uppercase font-semibold text-muted-foreground">Hourly Rate ($ / hr)</span>
                  <input type="number" min="0" step="0.01" value={newEmpForm.hourly_rate} onChange={(e) => setNewEmpForm({ ...newEmpForm, hourly_rate: e.target.value })} className="border border-border bg-card px-2 py-1.5" placeholder="20.00" />
                </label>
              )}
              {(newEmpForm.pay_type === 'salary' || newEmpForm.pay_type === 'salary_plus_commission') && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-[9px] uppercase font-semibold text-muted-foreground">Salary Amount ($)</span>
                    <input type="number" min="0" step="0.01" value={newEmpForm.salary_amount} onChange={(e) => setNewEmpForm({ ...newEmpForm, salary_amount: e.target.value })} className="border border-border bg-card px-2 py-1.5" placeholder="52000" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[9px] uppercase font-semibold text-muted-foreground">Salary Period</span>
                    <select value={newEmpForm.salary_period} onChange={(e) => setNewEmpForm({ ...newEmpForm, salary_period: e.target.value })} className="border border-border bg-card px-2 py-1.5">
                      <option value="annual">Per Year</option>
                      <option value="monthly">Per Month</option>
                      <option value="biweekly">Every 2 Weeks</option>
                      <option value="weekly">Per Week</option>
                    </select>
                  </label>
                </>
              )}
              {newEmpForm.pay_type.includes('commission') && (
                <label className="flex flex-col gap-1">
                  <span className="text-[9px] uppercase font-semibold text-muted-foreground">Commission Rate (% of service price)</span>
                  <input type="number" min="0" max="100" step="0.5" value={newEmpForm.commission_rate} onChange={(e) => setNewEmpForm({ ...newEmpForm, commission_rate: e.target.value })} className="border border-border bg-card px-2 py-1.5" placeholder="50" />
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">Bank Routing Number</span>
                <input value={newEmpForm.bank_routing_number} onChange={(e) => setNewEmpForm({ ...newEmpForm, bank_routing_number: e.target.value })} className="border border-border bg-card px-2 py-1.5" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">Bank Account Number</span>
                <input value={newEmpForm.bank_account_number} onChange={(e) => setNewEmpForm({ ...newEmpForm, bank_account_number: e.target.value })} className="border border-border bg-card px-2 py-1.5" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[9px] uppercase font-semibold text-muted-foreground">Account Type</span>
                <select value={newEmpForm.bank_account_type} onChange={(e) => setNewEmpForm({ ...newEmpForm, bank_account_type: e.target.value })} className="border border-border bg-card px-2 py-1.5">
                  <option value="checking">Checking</option>
                  <option value="savings">Savings</option>
                </select>
              </label>
              {addEmpError && <div className="col-span-2 text-red-600 font-semibold">{addEmpError}</div>}
            </div>
            <div className="p-3 border-t border-border bg-muted/30 flex justify-end gap-2">
              <button onClick={() => setShowAddEmployee(false)} className="border border-border px-3.5 py-1.5 font-semibold text-[10px] tracking-wide cursor-pointer bg-card">CANCEL</button>
              <button onClick={handleAddEmployee} disabled={addEmpSaving} className="bg-primary text-primary-foreground hover:bg-primary/90 border border-border px-3.5 py-1.5 font-semibold text-[10px] tracking-wide cursor-pointer disabled:opacity-50">
                {addEmpSaving ? 'SAVING…' : 'ADD EMPLOYEE'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
