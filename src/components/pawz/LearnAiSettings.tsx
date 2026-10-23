'use client';

import { useEffect, useState } from 'react';
import { Settings2 } from 'lucide-react';

// ============================================================================
// Learn AI settings (§6.16.11.1.5) — the Learning Center's own AI
// settings surface: the tutor model choice (lms.learner_ai_preferences
// via /api/customer/learn/ai-preferences) and the Pawzsly capability
// governor (the same store the profile page drives, via
// /api/customer/pawzly/preferences) — what the AI may do for this
// learner, set from inside Learn instead of only from the profile.
// ============================================================================

interface Capability {
  key: string;
  label: string;
  group: string;
  write: boolean;
}

export default function LearnAiSettings() {
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [capabilities, setCapabilities] = useState<Capability[]>([]);
  const [preferences, setPreferences] = useState<Record<string, boolean>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [aiRes, govRes] = await Promise.all([
          fetch('/api/customer/learn/ai-preferences', { cache: 'no-store' }),
          fetch('/api/customer/pawzly/preferences', { cache: 'no-store' }),
        ]);
        if (cancelled) return;
        if (aiRes.ok) {
          const d = await aiRes.json();
          if (Array.isArray(d.models)) setModels(d.models);
          setSelectedModel(typeof d.selected === 'string' ? d.selected : '');
        }
        if (govRes.ok) {
          const j = await govRes.json();
          if (Array.isArray(j.capabilities)) setCapabilities(j.capabilities);
          if (j.preferences && typeof j.preferences === 'object') setPreferences(j.preferences);
        }
      } catch {
        if (!cancelled) setError('AI settings could not be loaded just now.');
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function chooseModel(model: string) {
    setSelectedModel(model);
    await fetch('/api/customer/learn/ai-preferences', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: model || null }),
    }).catch(() => setError('The model choice could not be saved.'));
  }

  async function toggle(cap: Capability, allowed: boolean) {
    setSavingKey(cap.key);
    setError(null);
    try {
      const res = await fetch('/api/customer/pawzly/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ capability: cap.key, allowed }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save that setting.');
      if (j.preferences && typeof j.preferences === 'object') setPreferences(j.preferences);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that setting.');
    } finally {
      setSavingKey(null);
    }
  }

  if (!loaded) return null;

  return (
    <section aria-label="AI settings" className="mb-8 rounded-xl border bg-card p-5 shadow-sm">
      <h2 className="inline-flex items-center gap-1.5 text-[14.5px] font-semibold text-foreground">
        <Settings2 className="size-4" /> AI settings
      </h2>
      <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
        Choose the model your tutor answers with, and what Pawzsly may do for you across the
        platform. These are the same settings as Profile → Pawzsly &amp; AI — changes apply
        everywhere.
      </p>
      {error && <p className="mt-2 text-[12.5px] text-destructive">{error}</p>}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="text-[12.5px] font-medium text-foreground" htmlFor="learn-ai-model">
          Tutor model
        </label>
        <select
          id="learn-ai-model"
          value={selectedModel}
          onChange={(e) => void chooseModel(e.target.value)}
          className="rounded-md border border-border bg-background px-2 py-1.5 text-[13px] text-foreground"
        >
          <option value="">Automatic (recommended)</option>
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {capabilities.length > 0 && (
        <div className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {capabilities.map((cap) => {
            const allowed = preferences[cap.key] !== false;
            return (
              <label key={cap.key} className="flex cursor-pointer items-center justify-between gap-3 text-[13px] text-foreground">
                <span>
                  {cap.label}
                  <span className="block text-[11px] text-muted-foreground">{cap.group}</span>
                </span>
                <input
                  type="checkbox"
                  checked={allowed}
                  disabled={savingKey === cap.key}
                  onChange={(e) => void toggle(cap, e.target.checked)}
                  className="size-4 shrink-0 accent-primary"
                />
              </label>
            );
          })}
        </div>
      )}
    </section>
  );
}
