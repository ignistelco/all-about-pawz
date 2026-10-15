'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, PawPrint, Pencil, Plus, Search, Users, X } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Customers — §7.1 as a scoped surface INSIDE the employee portal (Sunny,
// 2026-10-14). The front-desk working directory for this location: names,
// contact, pets, the real balance, and appointment context, from
// GET /api/employee/modules/customers. The API enforces the assignment
// and level; this page only renders what the person's level allows —
// Add / Edit appear at write level and above, and a person without the
// assignment gets the plain not-part-of-your-role state (the API 403s).
// ============================================================================

interface CustomerRow {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  mobile_phone: string | null;
  address_line1: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  is_active: boolean;
  balance: number;
  lifetime_value: number;
  pets: { name: string; breed: string | null }[];
  appointment_count: number;
  last_visit_at: string | null;
  last_service: string | null;
  next_appt_at: string | null;
  next_service: string | null;
  assigned_staff: string | null;
}

const TZ = 'America/Chicago';
const fmtDay = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' })
    : null;
const fmtWhen = (iso: string | null) =>
  iso
    ? `${fmtDay(iso)} · ${new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}`
    : null;
const money = (n: number) =>
  `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function EmployeeCustomersPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [accessLevel, setAccessLevel] = useState<string>('read');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [q, setQ] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const canWrite = accessLevel === 'write' || accessLevel === 'full';

  const load = useCallback(
    async (search: string) => {
      if (!userId) return;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ user_id: userId });
        if (search.trim()) qs.set('q', search.trim());
        const res = await fetch(`/api/employee/modules/customers?${qs.toString()}`, { cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setCustomers([]);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load customers');
        setCustomers(Array.isArray(j.customers) ? j.customers : []);
        if (typeof j.accessLevel === 'string') setAccessLevel(j.accessLevel);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load customers');
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load('');
  }, [load]);

  useEffect(() => {
    if (!userId) return;
    const t = setTimeout(() => load(q), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Customers</h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            This location’s customer book — contact details, pets, balances, and appointment context.
          </p>
        </div>
        {canWrite && !notAssigned && (
          <button
            onClick={() => setShowAdd((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
          >
            {showAdd ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
            {showAdd ? 'Close' : 'Add customer'}
          </button>
        )}
      </div>

      {notice && (
        <p className="text-[13px] text-success bg-success/10 border border-success/20 rounded-lg px-3 py-2">{notice}</p>
      )}

      {showAdd && canWrite && (
        <AddCustomerForm
          userId={userId}
          onDone={(msg) => {
            setShowAdd(false);
            setNotice(msg);
            load(q);
          }}
          onError={(msg) => setError(msg)}
        />
      )}

      <div className="relative max-w-md">
        <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, email, or phone…"
          className={cn(inputCls, 'pl-9')}
        />
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading customers…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <Users className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Customers isn’t part of your role. Management sets the areas in each person’s role —
            when Customers is one of yours, it appears here as a regular page.
          </p>
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button
            onClick={() => load(q)}
            className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : customers.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <Users className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            {q.trim() ? `No customers match “${q.trim()}”.` : 'No customers in this location’s book yet.'}
          </p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
          <div className="divide-y divide-border">
            {customers.map((c) => (
              <CustomerRowView
                key={c.id}
                c={c}
                userId={userId}
                canWrite={canWrite}
                onSaved={(msg) => {
                  setNotice(msg);
                  load(q);
                }}
                onError={(msg) => setError(msg)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CustomerRowView({
  c,
  userId,
  canWrite,
  onSaved,
  onError,
}: {
  c: CustomerRow;
  userId: string | undefined;
  canWrite: boolean;
  onSaved: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const contact = [c.email, c.phone || c.mobile_phone].filter(Boolean).join(' · ');
  const place = [c.city, c.state].filter(Boolean).join(', ');

  return (
    <div className="px-4 py-3.5">
      <div className="flex items-start gap-4">
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-semibold text-foreground truncate">
            {c.name || 'Unnamed customer'}
            {!c.is_active && (
              <span className="ml-2 inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase bg-muted text-muted-foreground border-border">
                Inactive
              </span>
            )}
          </p>
          <p className="text-[12px] text-muted-foreground truncate">
            {[contact, place].filter(Boolean).join(' · ') || 'No contact details on file'}
          </p>
          {c.pets.length > 0 && (
            <p className="text-[12px] text-foreground/80 mt-1 flex items-center gap-1.5 flex-wrap">
              <PawPrint className="size-3.5 text-primary shrink-0" />
              {c.pets.map((p) => `${p.name}${p.breed ? ` (${p.breed})` : ''}`).join(' · ')}
            </p>
          )}
          <p className="text-[11px] text-muted-foreground mt-1.5">
            {c.appointment_count} visit{c.appointment_count === 1 ? '' : 's'}
            {c.last_visit_at ? ` · Last visit ${fmtDay(c.last_visit_at)}${c.last_service ? ` — ${c.last_service}` : ''}` : ' · No visits yet'}
            {c.next_appt_at ? ` · Next: ${fmtWhen(c.next_appt_at)}${c.next_service ? ` — ${c.next_service}` : ''}` : ''}
            {c.assigned_staff ? ` · Groomer: ${c.assigned_staff}` : ''}
          </p>
        </div>
        <div className="text-right shrink-0 space-y-1">
          <div>
            <p className="text-[11px] text-muted-foreground">Balance</p>
            <p
              className={cn(
                'text-[14px] font-semibold tabular-nums',
                c.balance > 0 ? 'text-warning' : 'text-foreground',
              )}
            >
              {money(c.balance)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground">Lifetime value</p>
            <p className="text-[13px] font-medium tabular-nums text-foreground">{money(c.lifetime_value)}</p>
          </div>
          {canWrite && (
            <button
              onClick={() => setEditing((s) => !s)}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:text-primary/80 cursor-pointer pt-1"
            >
              <Pencil className="size-3" /> {editing ? 'Close' : 'Edit contact'}
            </button>
          )}
        </div>
      </div>
      {editing && canWrite && (
        <EditContactForm c={c} userId={userId} onSaved={onSaved} onError={onError} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}

function field(label: string, node: React.ReactNode) {
  return (
    <label className="block">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="mt-1">{node}</div>
    </label>
  );
}

function AddCustomerForm({
  userId,
  onDone,
  onError,
}: {
  userId: string | undefined;
  onDone: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '', mobilePhone: '' });
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    if (!userId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/employee/modules/customers?user_id=${encodeURIComponent(userId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to add customer');
      onDone(`Added ${[form.firstName, form.lastName].filter(Boolean).join(' ') || 'the customer'} to the book.`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to add customer');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-xl shadow-card p-4">
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {field('First name', <input value={form.firstName} onChange={set('firstName')} className={inputCls} />)}
        {field('Last name', <input value={form.lastName} onChange={set('lastName')} className={inputCls} />)}
        {field('Email', <input value={form.email} onChange={set('email')} className={inputCls} />)}
        {field('Phone', <input value={form.phone} onChange={set('phone')} className={inputCls} />)}
        {field('Mobile', <input value={form.mobilePhone} onChange={set('mobilePhone')} className={inputCls} />)}
      </div>
      <div className="mt-3 flex justify-end">
        <button
          onClick={submit}
          disabled={saving}
          className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer disabled:opacity-60"
        >
          {saving ? 'Adding…' : 'Add customer'}
        </button>
      </div>
    </div>
  );
}

function EditContactForm({
  c,
  userId,
  onSaved,
  onError,
  onClose,
}: {
  c: CustomerRow;
  userId: string | undefined;
  onSaved: (msg: string) => void;
  onError: (msg: string) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    email: c.email || '',
    phone: c.phone || '',
    mobilePhone: c.mobile_phone || '',
    addressLine1: c.address_line1 || '',
    city: c.city || '',
    state: c.state || '',
    postalCode: c.postal_code || '',
  });
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    if (!userId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/employee/modules/customers?user_id=${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: c.id, ...form }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to update contact');
      onClose();
      onSaved(`Updated contact details for ${c.name || 'the customer'}.`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to update contact');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 border-t border-border pt-3">
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {field('Email', <input value={form.email} onChange={set('email')} className={inputCls} />)}
        {field('Phone', <input value={form.phone} onChange={set('phone')} className={inputCls} />)}
        {field('Mobile', <input value={form.mobilePhone} onChange={set('mobilePhone')} className={inputCls} />)}
        {field('Address', <input value={form.addressLine1} onChange={set('addressLine1')} className={inputCls} />)}
        {field('City', <input value={form.city} onChange={set('city')} className={inputCls} />)}
        {field('State', <input value={form.state} onChange={set('state')} className={inputCls} />)}
        {field('ZIP', <input value={form.postalCode} onChange={set('postalCode')} className={inputCls} />)}
      </div>
      <div className="mt-3 flex justify-end">
        <button
          onClick={submit}
          disabled={saving}
          className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save contact'}
        </button>
      </div>
    </div>
  );
}
