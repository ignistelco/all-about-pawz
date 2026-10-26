'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BookOpen, CreditCard, FileText, Receipt, PiggyBank, RotateCcw, Gift, Landmark, Wallet, Calculator, BarChart3, Users, ScrollText } from 'lucide-react';
import { KpiTiles } from '@/components/pawz/_shared/PageHeader';

// /admin/accounting — §3.0 Accounting Dashboard → Overview.
// The cluster's single landing: live KPI tiles from
// /api/admin/accounting/summary (acct_ar_invoices +
// commerce_gift_cards) above the door to every Accounting surface.

const fmt = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number.isFinite(n) ? n : 0);

type Summary = {
  outstanding: { count: number; total: number };
  overdue30: { count: number; total: number };
  invoicedMtd: number;
  paidThisMonth: number;
  draftInvoices: number;
  avgDaysToPay: number | null;
  giftCards: { liability: number; activeCount: number };
};

const DOORS = [
  { href: '/admin/books', label: 'Books', desc: 'Chart of accounts, journal, general ledger', icon: BookOpen },
  { href: '/admin/payments', label: 'Payments', desc: 'Financial register, checkouts, receipts', icon: CreditCard },
  { href: '/admin/invoices', label: 'Invoices', desc: 'AR invoices, balances, reminders', icon: FileText },
  { href: '/admin/accounting/customers', label: 'Customers', desc: 'AR customer ledger and open balances', icon: Users },
  { href: '/admin/estimates', label: 'Estimates', desc: 'Quotes and conversion to invoices', icon: ScrollText },
  { href: '/admin/deposits', label: 'Deposits', desc: 'Escrow registry and deposit policy', icon: PiggyBank },
  { href: '/admin/refunds', label: 'Refunds', desc: 'Refunds, disputes, store credit', icon: RotateCcw },
  { href: '/admin/gift-cards', label: 'Gift Cards', desc: 'Cards, designs, store credits', icon: Gift },
  { href: '/admin/pos', label: 'Point of Sale', desc: 'Register, sessions, cash movements', icon: Calculator },
  { href: '/admin/banking', label: 'Banking', desc: 'Accounts, transactions, reconciliation, payouts', icon: Landmark },
  { href: '/admin/payroll', label: 'Payroll', desc: 'Runs, timesheets, pay stubs, tax forms', icon: Wallet },
  { href: '/admin/reports', label: 'Reports', desc: 'P&L, balance sheet, revenue, disputes', icon: BarChart3 },
  { href: '/admin/taxes', label: 'Taxes', desc: 'Jurisdiction rules and tax forms', icon: Receipt },
];

export default function AccountingOverviewPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/accounting/summary', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('summary failed'))))
      .then((d) => setSummary(d))
      .catch(() => setError('Accounting summary could not be loaded.'));
  }, []);

  return (
    <div className="flex flex-col w-full bg-background text-foreground">
      <div className="p-6 border-b border-border">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Accounting</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          The whole Accounting cluster in one place — live figures from the AR ledger and gift-card liability, then the door to each surface.
        </p>
      </div>
      <div className="p-6 space-y-6">
        {error && <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-2 text-sm text-destructive">{error}</div>}
        <KpiTiles
          tiles={[
            { label: 'Outstanding Invoices', value: summary ? fmt(summary.outstanding.total) : '—', caption: summary ? `${summary.outstanding.count} open invoice(s)` : 'Loading…', tone: 'warning' },
            { label: 'Overdue (>30 Days)', value: summary ? fmt(summary.overdue30.total) : '—', caption: summary ? `${summary.overdue30.count} invoice(s)` : 'Loading…', tone: 'destructive' },
            { label: 'Total Invoiced (MTD)', value: summary ? fmt(summary.invoicedMtd) : '—', caption: 'Invoiced since the 1st' },
            { label: 'Paid This Month', value: summary ? fmt(summary.paidThisMonth) : '—', caption: 'Collected in the current month', tone: 'primary' },
            { label: 'Draft Invoices', value: summary ? String(summary.draftInvoices) : '—', caption: 'Not yet posted' },
            { label: 'Gift Cards Balance', value: summary ? fmt(summary.giftCards.liability) : '—', caption: summary ? `${summary.giftCards.activeCount} active card(s)` : 'Loading…' },
          ]}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {DOORS.map((d) => (
            <Link key={d.href} href={d.href} className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 hover:bg-accent/50 transition-colors">
              <d.icon className="size-5 shrink-0 mt-0.5 text-muted-foreground" />
              <span>
                <span className="block text-[14px] font-semibold">{d.label}</span>
                <span className="block text-[12px] text-muted-foreground mt-0.5">{d.desc}</span>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
