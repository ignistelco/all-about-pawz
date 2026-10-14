'use client';

// Communication Preferences — My Profile tree (SA-144..SA-147).
// Real persistence: GET/PATCH /api/customer/preferences.
//   - Communication toggles write crm_customers opt-in columns.
//   - Booking preferences (groomer, days, time window, shampoo, cut
//     style) upsert crm_customer_preferences.
// "Saved" appears only after the server confirms.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Save } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';

interface Comms {
  transactionalEmail: boolean;
  transactionalSms: boolean;
  marketingEmail: boolean;
  marketingSms: boolean;
}
interface Booking {
  preferredGroomerId: string | null;
  preferredDays: string[];
  preferredTimeStart: string | null;
  preferredTimeEnd: string | null;
  preferredShampoo: string | null;
  preferredCutStyle: string | null;
  specialHandling: string | null;
  preferredPaymentMethod: string | null;
}

const PAYMENT_METHOD_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'No preference' },
  { value: 'card_on_file', label: 'Card on file' },
  { value: 'card', label: 'Card at the salon' },
  { value: 'cash', label: 'Cash' },
  { value: 'check', label: 'Check' },
  { value: 'gift_card', label: 'Gift card' },
];

const COMMS_ROWS: { key: keyof Comms; label: string; hint: string }[] = [
  { key: 'transactionalEmail', label: 'Appointment reminders by email', hint: 'Confirmations, reminders, and receipts for your bookings.' },
  { key: 'transactionalSms', label: 'Appointment reminders by text', hint: 'The same reminders as a text message.' },
  { key: 'marketingEmail', label: 'Promotions & offers by email', hint: 'Sales, new products, and salon offers.' },
  { key: 'marketingSms', label: 'Promotions by text', hint: 'Occasional offers by SMS.' },
];

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const DAY_LABEL: Record<string, string> = {
  monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu', friday: 'Fri', saturday: 'Sat', sunday: 'Sun',
};

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground focus:outline-none focus:ring-1 focus:ring-primary';

export default function CommunicationPreferencesPage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [comms, setComms] = useState<Comms>({ transactionalEmail: true, transactionalSms: false, marketingEmail: false, marketingSms: false });
  const [booking, setBooking] = useState<Booking>({
    preferredGroomerId: null, preferredDays: [], preferredTimeStart: null, preferredTimeEnd: null, preferredShampoo: null, preferredCutStyle: null,
    specialHandling: null, preferredPaymentMethod: null,
  });
  const [groomers, setGroomers] = useState<{ id: string; name: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/customer/preferences', { cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error || 'Could not load your preferences');
        setComms(j.comms);
        setBooking(j.booking);
        setGroomers(Array.isArray(j.groomers) ? j.groomers : []);
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : 'Could not load your preferences');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const save = async () => {
    setSaving(true);
    setSaved(false);
    setSaveError(null);
    try {
      const res = await fetch('/api/customer/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comms, booking }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save your preferences');
      setComms(j.comms);
      setBooking(j.booking);
      setSaved(true);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save your preferences');
    } finally {
      setSaving(false);
    }
  };

  const toggleDay = (d: string) =>
    setBooking((b) => ({
      ...b,
      preferredDays: b.preferredDays.includes(d) ? b.preferredDays.filter((x) => x !== d) : [...b.preferredDays, d],
    }));

  return (
    <div className="space-y-6">
      <div>
        <Link href="/customer/profile" className="inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> Back to profile
        </Link>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground mt-2">Communication Preferences</h1>
        <p className="text-[13px] text-muted-foreground mt-1">Choose how All About Pawz reaches you, and how you like to book.</p>
      </div>

      {loading ? (
        <PortalEmptyState icon={Loader2} title="Loading your preferences…" description="One moment while we pull up your settings." />
      ) : loadError ? (
        <PortalEmptyState icon={ArrowLeft} title="We couldn’t load your preferences" description={loadError} />
      ) : (
        <>
          <div className="rounded-xl border border-border bg-card divide-y divide-border">
            {COMMS_ROWS.map((row) => (
              <label key={row.key} className="flex items-center justify-between gap-4 px-5 py-4 cursor-pointer">
                <span>
                  <span className="block text-[14px] font-medium text-foreground">{row.label}</span>
                  <span className="block text-[12px] text-muted-foreground">{row.hint}</span>
                </span>
                <input
                  type="checkbox"
                  checked={comms[row.key]}
                  onChange={(e) => setComms((c) => ({ ...c, [row.key]: e.target.checked }))}
                  className="size-4 shrink-0 accent-primary"
                />
              </label>
            ))}
          </div>

          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div>
              <h2 className="text-[14px] font-semibold text-foreground">Booking preferences</h2>
              <p className="text-[12px] text-muted-foreground">We’ll use these when you book and when we suggest times.</p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Preferred groomer</label>
                <select
                  value={booking.preferredGroomerId || ''}
                  onChange={(e) => setBooking((b) => ({ ...b, preferredGroomerId: e.target.value || null }))}
                  className={inputCls}
                >
                  <option value="">No preference</option>
                  {groomers.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Preferred time window</label>
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={booking.preferredTimeStart || ''}
                    onChange={(e) => setBooking((b) => ({ ...b, preferredTimeStart: e.target.value || null }))}
                    className={inputCls}
                  />
                  <span className="text-muted-foreground text-[12px]">to</span>
                  <input
                    type="time"
                    value={booking.preferredTimeEnd || ''}
                    onChange={(e) => setBooking((b) => ({ ...b, preferredTimeEnd: e.target.value || null }))}
                    className={inputCls}
                  />
                </div>
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Preferred days</label>
              <div className="flex gap-1.5 flex-wrap mt-1">
                {DAYS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleDay(d)}
                    className={`px-3 py-1.5 rounded-lg border text-[12px] font-semibold cursor-pointer ${
                      booking.preferredDays.includes(d)
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {DAY_LABEL[d]}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Preferred shampoo</label>
                <input
                  value={booking.preferredShampoo || ''}
                  onChange={(e) => setBooking((b) => ({ ...b, preferredShampoo: e.target.value || null }))}
                  className={inputCls}
                  placeholder="e.g. Oatmeal / hypoallergenic"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Preferred cut style</label>
                <input
                  value={booking.preferredCutStyle || ''}
                  onChange={(e) => setBooking((b) => ({ ...b, preferredCutStyle: e.target.value || null }))}
                  className={inputCls}
                  placeholder="e.g. Teddy bear cut, short in summer"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Special handling</label>
              <textarea
                value={booking.specialHandling || ''}
                onChange={(e) => setBooking((b) => ({ ...b, specialHandling: e.target.value || null }))}
                className={inputCls}
                rows={2}
                placeholder="Anything the grooming team should know — anxiety, sensitivity, handling notes"
              />
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Preferred payment method</label>
                <select
                  value={booking.preferredPaymentMethod || ''}
                  onChange={(e) => setBooking((b) => ({ ...b, preferredPaymentMethod: e.target.value || null }))}
                  className={inputCls}
                >
                  {PAYMENT_METHOD_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={save}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-[13px] font-semibold hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save preferences
            </button>
            {saved && <span className="text-[13px] text-success">Saved — your preferences are on your record.</span>}
            {saveError && <span className="text-[13px] text-destructive">{saveError}</span>}
          </div>
        </>
      )}
    </div>
  );
}
