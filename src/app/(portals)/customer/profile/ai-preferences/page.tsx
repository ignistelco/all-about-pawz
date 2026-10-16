'use client';

// Pawzsly & AI — the customer's Manage surface for the Pawzsly governor.
// Pawzsly may help with everything below unless the customer prevents it
// here; each toggle writes one row to pawzly_ai_preferences through
// GET/PUT /api/customer/pawzly/preferences (no row = allowed).
// Tele-triage escalation is a safety floor: always on, never listed here.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, ShieldAlert } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';

interface Capability {
  key: string;
  label: string;
  group: string;
  write: boolean;
}

export default function AiPreferencesPage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<Capability[]>([]);
  const [preferences, setPreferences] = useState<Record<string, boolean>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/customer/pawzly/preferences', { cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error || 'Could not load your Pawzsly settings');
        setCapabilities(Array.isArray(j.capabilities) ? j.capabilities : []);
        setPreferences(j.preferences && typeof j.preferences === 'object' ? j.preferences : {});
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : 'Could not load your Pawzsly settings');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const toggle = async (cap: Capability, allowed: boolean) => {
    setSavingKey(cap.key);
    setSaveError(null);
    setSavedKey(null);
    try {
      const res = await fetch('/api/customer/pawzly/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ capability: cap.key, allowed }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save your Pawzsly setting');
      setPreferences(j.preferences && typeof j.preferences === 'object' ? j.preferences : {});
      setSavedKey(cap.key);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save your Pawzsly setting');
    } finally {
      setSavingKey(null);
    }
  };

  const groups: { name: string; items: Capability[] }[] = [];
  for (const cap of capabilities) {
    const existing = groups.find((g) => g.name === cap.group);
    if (existing) existing.items.push(cap);
    else groups.push({ name: cap.group, items: [cap] });
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href="/customer/profile" className="inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> Back to profile
        </Link>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground mt-2">Pawzsly &amp; AI</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Pawzsly, our helper, can join in across your account by default. Anything you don&apos;t want Pawzsly
          doing, prevent it here — your choices take effect right away and you can change them any time.
        </p>
      </div>

      <div className="flex gap-3 rounded-xl border border-border bg-card px-5 py-4">
        <ShieldAlert className="size-5 shrink-0 text-primary" />
        <p className="text-[13px] text-foreground">
          One thing is never on this list: if a chat suggests your pet may need urgent care, Pawzsly always
          points you to a veterinarian right away. That safety step is always on and isn&apos;t controlled here.
        </p>
      </div>

      {loading ? (
        <PortalEmptyState icon={Loader2} title="Loading your Pawzsly settings…" description="One moment while we pull up your choices." />
      ) : loadError ? (
        <PortalEmptyState icon={ArrowLeft} title="We couldn’t load your Pawzsly settings" description={loadError} />
      ) : (
        <>
          {groups.map((group) => (
            <div key={group.name} className="space-y-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group.name}</h2>
              <div className="rounded-xl border border-border bg-card divide-y divide-border">
                {group.items.map((cap) => {
                  const allowed = preferences[cap.key] !== false;
                  return (
                    <label key={cap.key} className="flex items-center justify-between gap-4 px-5 py-4 cursor-pointer">
                      <span>
                        <span className="block text-[14px] font-medium text-foreground">{cap.label}</span>
                        <span className="block text-[12px] text-muted-foreground">
                          {allowed ? 'Pawzsly may do this.' : 'Pawzsly will not do this.'}
                          {cap.write ? ' This takes an action on your account.' : ''}
                          {savedKey === cap.key ? ' Saved.' : ''}
                        </span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {savingKey === cap.key && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                        <input
                          type="checkbox"
                          checked={allowed}
                          disabled={savingKey === cap.key}
                          onChange={(e) => toggle(cap, e.target.checked)}
                          aria-label={cap.label}
                          className="size-4 shrink-0 accent-primary"
                        />
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
          {saveError && <p className="text-[13px] text-destructive">{saveError}</p>}
        </>
      )}
    </div>
  );
}
