'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';

// /admin/accounting/customers — §3.2 Accounting → Customers.
// The AR customer ledger as its own surface: every acct_customers row
// with its live receivables position from /api/admin/accounting/customers
// (aggregated from acct_ar_invoices at request time).

const fmt = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number.isFinite(n) ? n : 0);

type ArCustomer = {
  id: string;
  customerNumber: string;
  name: string;
  email: string | null;
  currency: string;
  paymentTermsDays: number | null;
  openBalance: number;
  openInvoices: number;
  totalInvoiced: number;
  lastInvoiceDate: string | null;
};

export default function AccountingCustomersPage() {
  const [customers, setCustomers] = useState<ArCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    fetch('/api/admin/accounting/customers', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('load failed'))))
      .then((d) => setCustomers(Array.isArray(d.customers) ? d.customers : []))
      .catch(() => setError('AR customers could not be loaded.'))
      .finally(() => setLoading(false));
  }, []);

  const shown = customers.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return [c.customerNumber, c.name, c.email || ''].join(' ').toLowerCase().includes(q);
  });
  const totalOpen = customers.reduce((s, c) => s + c.openBalance, 0);

  return (
    <div className="flex flex-col w-full bg-background text-foreground">
      <div className="p-6 border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Accounting — Customers</h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            The accounts-receivable customer ledger. {customers.length} AR customer(s) · {fmt(totalOpen)} open across all accounts.
          </p>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search number, name, email…"
          className="bg-background border border-input rounded-lg px-3 h-9 text-[13px] w-full md:w-72"
          type="text"
        />
      </div>
      <div className="p-6">
        {error && <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-2 text-sm text-destructive mb-4">{error}</div>}
        <div className="border border-border rounded-xl overflow-x-auto bg-card">
          <table className="w-full text-left text-[13px] border-collapse">
            <thead>
              <tr className="bg-muted/40 border-b border-border font-semibold uppercase text-[11px] tracking-wider text-muted-foreground">
                <th className="p-3 border-r border-border">Customer #</th>
                <th className="p-3 border-r border-border">Customer</th>
                <th className="p-3 border-r border-border">Terms</th>
                <th className="p-3 border-r border-border text-right">Total Invoiced</th>
                <th className="p-3 border-r border-border text-center">Open Invoices</th>
                <th className="p-3 border-r border-border text-right">Open Balance</th>
                <th className="p-3 border-r border-border">Last Invoice</th>
                <th className="p-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr><td colSpan={8} className="p-8 text-center text-muted-foreground">Loading AR customers…</td></tr>
              ) : shown.length === 0 ? (
                <tr><td colSpan={8} className="p-8 text-center text-muted-foreground">No AR customers match.</td></tr>
              ) : shown.map((c) => (
                <tr key={c.id} className="hover:bg-accent/50">
                  <td className="p-3 border-r border-border font-semibold tabular-nums">{c.customerNumber}</td>
                  <td className="p-3 border-r border-border">
                    <div className="font-medium">{c.name}</div>
                    <div className="text-[11px] text-muted-foreground">{c.email || ''}</div>
                  </td>
                  <td className="p-3 border-r border-border text-muted-foreground">{c.paymentTermsDays ? `Net ${c.paymentTermsDays}` : '—'}</td>
                  <td className="p-3 border-r border-border text-right tabular-nums">{fmt(c.totalInvoiced)}</td>
                  <td className="p-3 border-r border-border text-center tabular-nums">{c.openInvoices}</td>
                  <td className="p-3 border-r border-border text-right font-semibold tabular-nums">{fmt(c.openBalance)}</td>
                  <td className="p-3 border-r border-border text-muted-foreground">{c.lastInvoiceDate || '—'}</td>
                  <td className="p-3 text-center">
                    <Link href="/admin/invoices" className="text-[12px] underline">Invoices</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
