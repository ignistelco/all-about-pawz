'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

// Affiliate program desk — the admin write-back BL-4 builds:
//   • Applications: approve / reject / suspend / reactivate, set tier.
//     Before this desk, approval required manual SQL.
//   • Program settings: the commission rate (basis points) lives here
//     and nowhere else — the conversion engine reads it from
//     app_settings and never invents a percentage.
//   • Commissions awaiting approval, and payout requests awaiting
//     execution (Stripe transfer, or admin-confirmed manual settle).

type Application = {
  id: string;
  email: string;
  display_name: string | null;
  status: string;
  tier: string;
  niche: string | null;
  audience_size: string | null;
  bio: string | null;
  created_at: string;
  links: number;
  clicks: number;
  conversions: number;
  earned_cents: number;
};
type PendingCommission = {
  id: string;
  amount_cents: number;
  description: string | null;
  created_at: string;
  affiliate_email: string;
  affiliate_name: string | null;
};
type PayoutRequest = {
  id: string;
  amount_cents: number;
  method: string | null;
  status: string;
  created_at: string;
  affiliate_email: string;
  affiliate_name: string | null;
};
type DeskData = {
  applications: Application[];
  pending_commissions: PendingCommission[];
  payout_requests: PayoutRequest[];
  counts: Record<string, number>;
};
type ProgramSettings = {
  commission_rate_bps: number | null;
  promo_discount_percent: number | null;
  cookie_days: number;
  payout_threshold_cents: number;
  payout_day_of_month: number;
  tier_thresholds: Record<string, number> | null;
};

const money = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function AdminAffiliatesPage() {
  const [desk, setDesk] = useState<DeskData | null>(null);
  const [settings, setSettings] = useState<ProgramSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [ratePct, setRatePct] = useState('');
  const [cookieDays, setCookieDays] = useState('');
  const [threshold, setThreshold] = useState('');
  const [payoutDay, setPayoutDay] = useState('');
  const [tiersJson, setTiersJson] = useState('');
  const [promoPct, setPromoPct] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dRes, sRes] = await Promise.all([
        fetch('/api/admin/affiliates'),
        fetch('/api/admin/settings/affiliate'),
      ]);
      const d = await dRes.json();
      const s = await sRes.json();
      if (!dRes.ok) throw new Error(d.message || d.error || 'Desk load failed');
      if (!sRes.ok) throw new Error(s.error || 'Settings load failed');
      setDesk(d);
      setSettings(s);
      setRatePct(s.commission_rate_bps === null ? '' : String(s.commission_rate_bps / 100));
      setPromoPct(s.promo_discount_percent == null ? '' : String(s.promo_discount_percent));
      setCookieDays(String(s.cookie_days));
      setThreshold(String((s.payout_threshold_cents ?? 0) / 100));
      setPayoutDay(String(s.payout_day_of_month));
      setTiersJson(s.tier_thresholds ? JSON.stringify(s.tier_thresholds) : '');
    } catch (e: any) {
      setError(e?.message || 'Load failed');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(payload: Record<string, unknown>, label: string) {
    setBusy(label);
    setNotice(null);
    setError(null);
    try {
      const r = await fetch('/api/admin/affiliates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || d.error || 'Action failed');
      setNotice(`${label} done.`);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Action failed');
    } finally {
      setBusy(null);
    }
  }

  async function saveSettings() {
    setBusy('settings');
    setNotice(null);
    setError(null);
    try {
      const rate = ratePct.trim();
      const body: Record<string, unknown> = {
        'affiliate.commission_rate_bps':
          rate === '' ? null : Math.round(Number.parseFloat(rate) * 100),
        'affiliate.cookie_days': Number.parseInt(cookieDays, 10),
        'affiliate.payout_threshold_cents': Math.round(
          Number.parseFloat(threshold || '0') * 100,
        ),
        'affiliate.payout_day_of_month': Number.parseInt(payoutDay, 10),
        'affiliate.tier_thresholds': tiersJson.trim() === '' ? null : tiersJson.trim(),
        'affiliate.promo_discount_percent':
          promoPct.trim() === '' ? null : Number.parseInt(promoPct, 10),
      };
      const r = await fetch('/api/admin/settings/affiliate', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Save failed');
      setNotice('Program settings saved.');
      await load();
    } catch (e: any) {
      setError(e?.message || 'Save failed');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Affiliate program</h1>
          <p className="text-sm text-neutral-500">
            Applications, the commission rate, commission approvals, and payout execution.
          </p>
        </div>
        <button
          className="inline-flex items-center gap-2 rounded border px-3 py-2 text-sm"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {error && <div className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {notice && <div className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</div>}
      {loading && !desk && <p className="text-sm text-neutral-500">Loading…</p>}

      {settings && (
        <section className="rounded border bg-white p-4">
          <h2 className="mb-1 text-lg font-medium">Program settings</h2>
          <p className="mb-4 text-sm text-neutral-500">
            The commission rate is set here and nowhere else. While it is unset, conversions
            still record — at $0 commission, with the ledger saying no rate was configured.
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <label className="block text-sm">
              Commission rate (%)
              <input
                className="mt-1 w-full rounded border px-2 py-1.5"
                value={ratePct}
                onChange={(e) => setRatePct(e.target.value)}
                placeholder="Not set"
                inputMode="decimal"
              />
            </label>
            <label className="block text-sm">
              Promo code discount (%)
              <input
                className="mt-1 w-full rounded border px-2 py-1.5"
                value={promoPct}
                onChange={(e) => setPromoPct(e.target.value)}
                placeholder="Off"
                inputMode="numeric"
              />
              <span className="mt-1 block text-xs text-neutral-500">
                When set, each affiliate can issue one personal promo code at this discount.
                Blank turns promo codes off.
              </span>
            </label>
            <label className="block text-sm">
              Attribution cookie (days)
              <input
                className="mt-1 w-full rounded border px-2 py-1.5"
                value={cookieDays}
                onChange={(e) => setCookieDays(e.target.value)}
                inputMode="numeric"
              />
            </label>
            <label className="block text-sm">
              Payout threshold ($)
              <input
                className="mt-1 w-full rounded border px-2 py-1.5"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                inputMode="decimal"
              />
            </label>
            <label className="block text-sm">
              Payout run day of month
              <input
                className="mt-1 w-full rounded border px-2 py-1.5"
                value={payoutDay}
                onChange={(e) => setPayoutDay(e.target.value)}
                inputMode="numeric"
              />
            </label>
          </div>
          <label className="mt-4 block text-sm">
            Tier thresholds (JSON: tier → lifetime earned cents)
            <input
              className="mt-1 w-full rounded border px-2 py-1.5 font-mono text-xs"
              value={tiersJson}
              onChange={(e) => setTiersJson(e.target.value)}
              placeholder='{"creator":0,"partner":50000,"elite":500000}'
            />
          </label>
          <button
            className="mt-4 rounded border border-border bg-card px-4 py-2 text-sm text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50"
            onClick={() => void saveSettings()}
            disabled={busy === 'settings'}
          >
            Save program settings
          </button>
        </section>
      )}

      {desk && (
        <>
          <section className="rounded border bg-white p-4">
            <h2 className="mb-3 text-lg font-medium">
              Applications{' '}
              <span className="text-sm text-neutral-500">
                ({desk.counts.pending ?? 0} pending · {desk.counts.active ?? 0} active ·{' '}
                {desk.counts.suspended ?? 0} suspended · {desk.counts.rejected ?? 0} rejected)
              </span>
            </h2>
            {desk.applications.length === 0 && (
              <p className="text-sm text-neutral-500">No applications on file.</p>
            )}
            <div className="divide-y">
              {desk.applications.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-56 flex-1">
                    <div className="font-medium">{a.display_name ?? a.email}</div>
                    <div className="text-xs text-neutral-500">
                      {a.email} · {a.niche ?? '—'} · audience {a.audience_size ?? '—'} · applied{' '}
                      {when(a.created_at)}
                    </div>
                    <div className="text-xs text-neutral-500">
                      {a.links} links · {a.clicks} clicks · {a.conversions} orders · earned{' '}
                      {money(a.earned_cents)}
                    </div>
                  </div>
                  <span className="rounded bg-neutral-100 px-2 py-1 text-xs">{a.status}</span>
                  <span className="rounded bg-neutral-100 px-2 py-1 text-xs">tier: {a.tier}</span>
                  {a.status === 'pending' && (
                    <>
                      <button
                        className="rounded border border-border bg-card px-3 py-1.5 text-xs text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50"
                        disabled={busy !== null}
                        onClick={() => void act({ action: 'approve_application', affiliate_id: a.id }, `Approve ${a.email}`)}
                      >
                        Approve
                      </button>
                      <button
                        className="rounded border px-3 py-1.5 text-xs disabled:opacity-50"
                        disabled={busy !== null}
                        onClick={() => void act({ action: 'reject_application', affiliate_id: a.id }, `Reject ${a.email}`)}
                      >
                        Reject
                      </button>
                    </>
                  )}
                  {(a.status === 'active' || a.status === 'approved') && (
                    <button
                      className="rounded border px-3 py-1.5 text-xs disabled:opacity-50"
                      disabled={busy !== null}
                      onClick={() => void act({ action: 'suspend_affiliate', affiliate_id: a.id }, `Suspend ${a.email}`)}
                    >
                      Suspend
                    </button>
                  )}
                  {a.status === 'suspended' && (
                    <button
                      className="rounded border border-border bg-card px-3 py-1.5 text-xs text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50"
                      disabled={busy !== null}
                      onClick={() => void act({ action: 'reactivate_affiliate', affiliate_id: a.id }, `Reactivate ${a.email}`)}
                    >
                      Reactivate
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="rounded border bg-white p-4">
            <h2 className="mb-3 text-lg font-medium">
              Commissions awaiting approval ({desk.pending_commissions.length})
            </h2>
            {desk.pending_commissions.length === 0 && (
              <p className="text-sm text-neutral-500">Nothing pending.</p>
            )}
            <div className="divide-y">
              {desk.pending_commissions.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <div className="min-w-56 flex-1">
                    <div className="font-medium">{money(c.amount_cents)}</div>
                    <div className="text-xs text-neutral-500">
                      {c.affiliate_name ?? c.affiliate_email} · {c.description ?? 'Commission'} ·{' '}
                      {when(c.created_at)}
                    </div>
                  </div>
                  <button
                    className="rounded border border-border bg-card px-3 py-1.5 text-xs text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50"
                    disabled={busy !== null}
                    onClick={() => void act({ action: 'approve_commission', commission_id: c.id }, 'Approve commission')}
                  >
                    Approve
                  </button>
                  <button
                    className="rounded border px-3 py-1.5 text-xs disabled:opacity-50"
                    disabled={busy !== null}
                    onClick={() => void act({ action: 'reverse_commission', commission_id: c.id }, 'Reverse commission')}
                  >
                    Reverse
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded border bg-white p-4">
            <h2 className="mb-3 text-lg font-medium">
              Payout requests ({desk.payout_requests.length})
            </h2>
            {desk.payout_requests.length === 0 && (
              <p className="text-sm text-neutral-500">No payout requests waiting.</p>
            )}
            <div className="divide-y">
              {desk.payout_requests.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <div className="min-w-56 flex-1">
                    <div className="font-medium">{money(p.amount_cents)}</div>
                    <div className="text-xs text-neutral-500">
                      {p.affiliate_name ?? p.affiliate_email} · method {p.method ?? '—'} · requested{' '}
                      {when(p.created_at)}
                    </div>
                  </div>
                  {p.method === 'stripe' ? (
                    <button
                      className="rounded border border-border bg-card px-3 py-1.5 text-xs text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50"
                      disabled={busy !== null}
                      onClick={() => void act({ action: 'execute_payout', payout_id: p.id, via: 'stripe' }, 'Execute payout')}
                    >
                      Execute Stripe transfer
                    </button>
                  ) : (
                    <button
                      className="rounded border border-border bg-card px-3 py-1.5 text-xs text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50"
                      disabled={busy !== null}
                      onClick={() => void act({ action: 'execute_payout', payout_id: p.id, via: 'manual' }, 'Confirm payout')}
                    >
                      Confirm manual settlement
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
