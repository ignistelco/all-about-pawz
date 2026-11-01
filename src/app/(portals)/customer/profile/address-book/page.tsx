'use client';

// Address Book — My Profile tree (SA-149 contact/address surface).
// Real CRUD on /api/customer/addresses — the same commerce_customer_
// addresses store the dashboard's Saved Addresses card and checkout
// read. The customer must always keep at least one address (the API
// enforces it; the delete button reports the server's answer honestly).

import { useEffect, useState } from 'react';
import { House, Plus, Pencil, Trash2, Star } from 'lucide-react';
import { cn } from '@/lib/utils';

interface CustomerAddress {
  id: string;
  addressType: string;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string | null;
  postalCode: string | null;
  countryCode: string;
  phone: string | null;
  isDefault: boolean;
}

type Form = {
  addressType: string; firstName: string; lastName: string; company: string;
  line1: string; line2: string; city: string; state: string;
  postalCode: string; countryCode: string; phone: string; isDefault: boolean;
};

const emptyForm: Form = {
  addressType: 'shipping', firstName: '', lastName: '', company: '',
  line1: '', line2: '', city: '', state: '', postalCode: '',
  countryCode: 'US', phone: '', isDefault: false,
};

const inputCls =
  'w-full rounded-lg border border-border bg-card px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-foreground/40';

export default function AddressBookPage() {
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    fetch('/api/customer/addresses', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { addresses: [] }))
      .then((d) => setAddresses(Array.isArray(d.addresses) ? d.addresses : []))
      .catch(() => setAddresses([]))
      .finally(() => setLoading(false));

  useEffect(() => {
    load();
  }, []);

  const openAdd = () => {
    setEditingId(null);
    setForm({ ...emptyForm, isDefault: addresses.length === 0 });
    setError(null);
  };

  const openEdit = (a: CustomerAddress) => {
    setEditingId(a.id);
    setForm({
      addressType: a.addressType || 'shipping',
      firstName: a.firstName || '', lastName: a.lastName || '', company: a.company || '',
      line1: a.line1 || '', line2: a.line2 || '', city: a.city || '', state: a.state || '',
      postalCode: a.postalCode || '', countryCode: a.countryCode || 'US',
      phone: a.phone || '', isDefault: a.isDefault,
    });
    setError(null);
  };

  const save = async () => {
    if (!form) return;
    if (!form.line1.trim() || !form.city.trim()) {
      setError('Address line 1 and city are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(editingId ? `/api/customer/addresses/${editingId}` : '/api/customer/addresses', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Could not save the address.');
      setForm(null);
      setEditingId(null);
      await load();
    } catch (e: any) {
      setError(e.message || 'Could not save the address.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (a: CustomerAddress) => {
    setError(null);
    try {
      const res = await fetch(`/api/customer/addresses/${a.id}`, { method: 'DELETE' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Could not remove the address.');
      await load();
    } catch (e: any) {
      setError(e.message || 'Could not remove the address.');
    }
  };

  const setDefault = async (a: CustomerAddress) => {
    setError(null);
    try {
      const res = await fetch(`/api/customer/addresses/${a.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isDefault: true }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Could not set the default address.');
      await load();
    } catch (e: any) {
      setError(e.message || 'Could not set the default address.');
    }
  };

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => (f ? { ...f, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value } : f));

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-bold flex items-center gap-2">
            <House className="size-5" /> Address Book
          </h1>
          <p className="text-[13px] text-muted-foreground mt-0.5">
            Where your shop orders ship — kept here so checkout is one tap.
          </p>
        </div>
        {!form && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-[12px] font-bold uppercase tracking-wide text-brand-teal transition hover:opacity-90"
          >
            <Plus className="size-4" /> Add address
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-[13px] text-destructive">{error}</div>
      )}

      {form && (
        <div className="border border-border rounded-2xl bg-card p-5 space-y-3">
          <p className="text-[14px] font-semibold">{editingId ? 'Edit address' : 'New address'}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input className={inputCls} placeholder="First name" value={form.firstName} onChange={set('firstName')} />
            <input className={inputCls} placeholder="Last name" value={form.lastName} onChange={set('lastName')} />
            <input className={cn(inputCls, 'sm:col-span-2')} placeholder="Company (optional)" value={form.company} onChange={set('company')} />
            <input className={cn(inputCls, 'sm:col-span-2')} placeholder="Address line 1 *" value={form.line1} onChange={set('line1')} />
            <input className={cn(inputCls, 'sm:col-span-2')} placeholder="Address line 2 (optional)" value={form.line2} onChange={set('line2')} />
            <input className={inputCls} placeholder="City *" value={form.city} onChange={set('city')} />
            <div className="grid grid-cols-2 gap-3">
              <input className={inputCls} placeholder="State" value={form.state} onChange={set('state')} />
              <input className={inputCls} placeholder="ZIP" value={form.postalCode} onChange={set('postalCode')} />
            </div>
            <input className={inputCls} placeholder="Phone (optional)" value={form.phone} onChange={set('phone')} />
            <select className={inputCls} value={form.addressType} onChange={set('addressType')}>
              <option value="shipping">Shipping</option>
              <option value="billing">Billing</option>
              <option value="both">Shipping &amp; billing</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-[13px] text-foreground">
            <input type="checkbox" checked={form.isDefault} onChange={set('isDefault')} className="size-4 accent-foreground" />
            Use as my default address
          </label>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="inline-flex h-9 items-center rounded-lg border border-border bg-card px-4 text-[12px] font-bold uppercase tracking-wide text-brand-teal transition hover:opacity-90 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save address'}
            </button>
            <button
              type="button"
              onClick={() => { setForm(null); setEditingId(null); }}
              className="inline-flex h-9 items-center rounded-lg border border-border px-4 text-[12px] font-bold uppercase tracking-wide transition hover:bg-muted"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-[13px] text-muted-foreground">Loading addresses…</p>
      ) : addresses.length === 0 && !form ? (
        <div className="border border-border rounded-2xl p-10 text-center text-muted-foreground">
          <House className="size-10 mx-auto mb-3 opacity-30" />
          <p className="text-[14px] font-medium text-foreground">No saved addresses yet</p>
          <p className="text-[12px] mt-1">Add one here and it will be ready at boutique checkout.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {addresses.map((a) => (
            <div key={a.id} className="border border-border rounded-2xl p-4 flex items-start gap-4 bg-card">
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold">
                  {[a.firstName, a.lastName].filter(Boolean).join(' ') || 'Address'}
                  {a.isDefault && (
                    <span className="ml-2 inline-block rounded-full border border-success/20 bg-success/10 px-2 py-0.5 text-[10px] font-medium text-success">
                      Default
                    </span>
                  )}
                  <span className="ml-2 text-[11px] font-normal capitalize text-muted-foreground">{a.addressType}</span>
                </p>
                <p className="mt-0.5 text-[12px] text-muted-foreground">
                  {a.company && <>{a.company} · </>}
                  {a.line1}
                  {a.line2 && <>, {a.line2}</>} · {a.city}
                  {a.state && <>, {a.state}</>} {a.postalCode || ''}
                  {a.phone && <> · {a.phone}</>}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {!a.isDefault && (
                  <button type="button" onClick={() => setDefault(a)} title="Make default" className="rounded-full p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground">
                    <Star className="size-4" />
                  </button>
                )}
                <button type="button" onClick={() => openEdit(a)} title="Edit" className="rounded-full p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground">
                  <Pencil className="size-4" />
                </button>
                <button type="button" onClick={() => remove(a)} title="Remove" className="rounded-full p-2 text-muted-foreground transition hover:bg-muted hover:text-destructive">
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
