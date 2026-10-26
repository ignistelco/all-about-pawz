'use client';

// Insurance — My Pet Health tree (§4.4).
// The customer's side of the telemedicine claims machinery: coverage
// on file (from the claims themselves), every claim with its status
// and decision, and filing a new claim against a completed consult —
// the same clinical.telemed_insurance_claims store the vet files
// into and the desk settles (/api/customer/insurance).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldCheck, FilePlus2, Send } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';
import { cn } from '@/lib/utils';

interface Claim {
  id: string;
  session_id: string;
  pet_name: string | null;
  insurer_name: string;
  policy_number: string | null;
  claim_number: string | null;
  amount_claimed_cents: number | null;
  amount_approved_cents: number | null;
  status: string;
  submitted_at: string | null;
  decided_at: string | null;
  denial_reason: string | null;
  created_at: string;
}
interface Eligible {
  id: string;
  created_at: string;
  pet_name: string | null;
  gross_consult_fee_cents: number;
  currency: string;
}
interface Partner { name: string; website: string | null; claims_portal_url: string | null }

const money = (cents: number | null, currency = 'USD') =>
  cents == null ? '—' : `${currency === 'USD' ? '$' : ''}${(cents / 100).toFixed(2)}`;

const tone = (s: string) =>
  s === 'approved' || s === 'paid' || s === 'settled'
    ? 'bg-success/10 text-success border-success/20'
    : s === 'denied'
      ? 'bg-destructive/10 text-destructive border-destructive/20'
      : 'bg-muted text-muted-foreground border-border';

export default function InsurancePage() {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [eligible, setEligible] = useState<Eligible[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [form, setForm] = useState({ sessionId: '', insurerName: '', policyNumber: '', amount: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/customer/insurance', { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      setClaims(Array.isArray(d.claims) ? d.claims : []);
      setEligible(Array.isArray(d.eligible) ? d.eligible : []);
      setPartners(Array.isArray(d.partners) ? d.partners : []);
    } catch {
      setClaims([]);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const coverage = useMemo(() => {
    const seen = new Map<string, string | null>();
    for (const c of claims) {
      const key = `${c.insurer_name}|${c.policy_number || ''}`;
      if (!seen.has(key)) seen.set(key, c.policy_number);
    }
    return [...seen.entries()].map(([key, policy]) => ({ insurer: key.split('|')[0], policy }));
  }, [claims]);

  const fileClaim = async () => {
    if (!form.sessionId || !form.insurerName.trim()) {
      setError('Pick the consult and name your insurer.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await fetch('/api/customer/insurance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: form.sessionId,
          insurerName: form.insurerName.trim(),
          policyNumber: form.policyNumber.trim() || undefined,
          amountClaimedCents: form.amount ? Math.round(parseFloat(form.amount) * 100) : undefined,
          notes: form.notes.trim() || undefined,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'The claim could not be filed.');
      setClaims(Array.isArray(d.claims) ? d.claims : []);
      setEligible((e) => e.filter((x) => x.id !== form.sessionId));
      setForm({ sessionId: '', insurerName: '', policyNumber: '', amount: '', notes: '' });
      setNotice('Claim filed as a draft — review it below and submit when ready.');
    } catch (e: any) {
      setError(e?.message || 'The claim could not be filed.');
    } finally {
      setBusy(false);
    }
  };

  const submitClaim = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch('/api/customer/insurance', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claimId: id, action: 'submit' }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'The claim could not be submitted.');
      setClaims(Array.isArray(d.claims) ? d.claims : []);
      setNotice('Claim submitted to your insurer.');
    } catch (e: any) {
      setError(e?.message || 'The claim could not be submitted.');
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) return <p className="p-6 text-[13px] text-muted-foreground">Loading insurance…</p>;

  if (claims.length === 0 && eligible.length === 0) {
    return (
      <PortalEmptyState
        icon={ShieldCheck}
        title="Insurance"
        description="No claims yet, and no completed vet consults to claim against. After a telemedicine consult is completed, you can file the claim against your pet insurance right here and track its decision."
        cta={{ label: 'Go to Telemedicine', href: '/customer/health/telemedicine' }}
      />
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <ShieldCheck className="size-5" /> Insurance
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          File claims for completed vet consults and track each decision.
        </p>
      </div>

      {error && <p className="text-[13px] font-medium text-destructive">{error}</p>}
      {notice && <p className="text-[13px] font-medium text-emerald-700">{notice}</p>}

      {coverage.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[14px] font-bold">Coverage on file</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {coverage.map((c, i) => (
              <div key={i} className="border border-border rounded-2xl bg-card p-4">
                <p className="text-[13px] font-semibold">{c.insurer}</p>
                <p className="text-[12px] text-muted-foreground">
                  {c.policy ? `Policy ${c.policy}` : 'Policy number not recorded'}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {eligible.length > 0 && (
        <section className="space-y-3 border border-border rounded-2xl bg-card p-4">
          <h2 className="text-[14px] font-bold flex items-center gap-2">
            <FilePlus2 className="size-4" /> File a claim
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-[12px] font-medium space-y-1">
              <span>Completed consult</span>
              <select
                value={form.sessionId}
                onChange={(e) => setForm((f) => ({ ...f, sessionId: e.target.value }))}
                className="w-full h-9 rounded-md border border-border bg-background px-2 text-[13px]"
              >
                <option value="">Choose a consult…</option>
                {eligible.map((e) => (
                  <option key={e.id} value={e.id}>
                    {(e.pet_name || 'Your pet')} · {new Date(e.created_at).toLocaleDateString()} · fee {money(e.gross_consult_fee_cents, e.currency)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[12px] font-medium space-y-1">
              <span>Insurer</span>
              <input
                value={form.insurerName}
                onChange={(e) => setForm((f) => ({ ...f, insurerName: e.target.value }))}
                placeholder="Your insurance carrier"
                className="w-full h-9 rounded-md border border-border bg-background px-3 text-[13px]"
              />
            </label>
            <label className="text-[12px] font-medium space-y-1">
              <span>Policy number</span>
              <input
                value={form.policyNumber}
                onChange={(e) => setForm((f) => ({ ...f, policyNumber: e.target.value }))}
                className="w-full h-9 rounded-md border border-border bg-background px-3 text-[13px]"
              />
            </label>
            <label className="text-[12px] font-medium space-y-1">
              <span>Amount claimed ($)</span>
              <input
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                inputMode="decimal"
                placeholder="Usually the consult fee"
                className="w-full h-9 rounded-md border border-border bg-background px-3 text-[13px]"
              />
            </label>
          </div>
          <textarea
            value={form.notes}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            rows={2}
            placeholder="Anything the insurer should know (optional)"
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-[13px]"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void fileClaim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-4 text-[12px] font-bold uppercase tracking-wide text-brand-teal disabled:opacity-40"
          >
            <FilePlus2 className="size-3.5" /> {busy ? 'Filing…' : 'File claim'}
          </button>
          {partners.length > 0 && (
            <p className="text-[12px] text-muted-foreground">
              Carriers we work with: {partners.map((p) => p.name).join(', ')}.
            </p>
          )}
        </section>
      )}

      {claims.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[14px] font-bold">My claims</h2>
          {claims.map((c) => (
            <div key={c.id} className="border border-border rounded-2xl bg-card p-4 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-semibold">
                  {c.insurer_name} · {c.pet_name || 'Your pet'}
                </p>
                <span className={cn('inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase', tone(c.status))}>
                  {c.status.replace('_', ' ')}
                </span>
              </div>
              <p className="text-[12px] text-muted-foreground">
                Claimed {money(c.amount_claimed_cents)}
                {c.amount_approved_cents != null ? ` · Approved ${money(c.amount_approved_cents)}` : ''}
                {c.policy_number ? ` · Policy ${c.policy_number}` : ''}
                {c.claim_number ? ` · Claim #${c.claim_number}` : ''}
              </p>
              {c.denial_reason && (
                <p className="text-[12px] text-destructive">Decision note: {c.denial_reason}</p>
              )}
              {c.status === 'draft' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submitClaim(c.id)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[11px] font-bold uppercase tracking-wide text-primary-foreground disabled:opacity-40"
                >
                  <Send className="size-3" /> Submit claim
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
