'use client';

/* Admin → Settings → Twilio: per-tenant Twilio credentials for the
 * support SMS channel. Customers text the support number; replies from
 * the desk go back out by text. Secrets are never returned in full by
 * the API — this page only ever sees masks, and a blank field on save
 * keeps the stored value (the email settings discipline). */

import { useEffect, useState } from 'react';

type Config = {
  configured: boolean;
  source: string | null;
  tenant: {
    hasOwn: boolean;
    accountSidMasked: string | null;
    authTokenMasked: string | null;
    phoneNumber: string | null;
  };
  platform: {
    hasAny: boolean;
    accountSidMasked: string | null;
    authTokenMasked: string | null;
    phoneNumber: string | null;
  };
  envFallback: { accountSid: boolean; authToken: boolean; phoneNumber: boolean };
  smsInboundPath: string;
  note: string;
};

function SecretField({
  label, hint, masked, value, onChange,
}: {
  label: string; hint?: string; masked: string | null;
  value: string; onChange: (v: string) => void;
}) {
  return (
    <div className="mb-4">
      <label className="text-xs font-semibold uppercase tracking-wider">{label}</label>
      {masked && <div className="text-xs text-muted-foreground mt-0.5">Current: <span className="font-mono">{masked}</span></div>}
      <input
        type="password" value={value} onChange={(e) => onChange(e.target.value)}
        placeholder="Leave blank to keep current value"
        autoComplete="off"
        className="w-full mt-1 border border-border rounded p-2 text-sm bg-background font-mono"
      />
      {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
    </div>
  );
}

function TextField({
  label, hint, value, onChange, placeholder,
}: {
  label: string; hint?: string; value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  return (
    <div className="mb-4">
      <label className="text-xs font-semibold uppercase tracking-wider">{label}</label>
      <input
        type="text" value={value} onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="w-full mt-1 border border-border rounded p-2 text-sm bg-background"
      />
      {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
    </div>
  );
}

export default function TwilioSettingsPage() {
  const [config, setConfig] = useState<Config | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  const [accountSid, setAccountSid] = useState('');
  const [authToken, setAuthToken] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/settings/twilio');
      const j = await res.json();
      if (j?.ok) {
        setConfig(j);
        setPhoneNumber(j.tenant.phoneNumber || '');
      } else setMsg(j?.error || 'Failed to load Twilio settings.');
    } catch { setMsg('Failed to load Twilio settings.'); }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const save = async () => {
    setSaving(true); setMsg('');
    const body: Record<string, string> = { phone_number: phoneNumber.trim() };
    if (accountSid.trim()) body.account_sid = accountSid.trim();
    if (authToken.trim()) body.auth_token = authToken.trim();
    try {
      const res = await fetch('/api/admin/settings/twilio', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const j = await res.json();
      if (j?.ok) {
        setMsg(j.configured
          ? 'Saved. Twilio resolves as configured for this tenant.'
          : 'Saved. Twilio is not fully configured yet — all three values are needed.');
        setAccountSid('');
        setAuthToken('');
        load();
      } else setMsg(j?.error || 'Save failed.');
    } catch { setMsg('Save failed.'); }
    setSaving(false);
  };

  const remove = async () => {
    setRemoving(true); setMsg('');
    try {
      const res = await fetch('/api/admin/settings/twilio', { method: 'DELETE' });
      const j = await res.json();
      if (j?.ok) {
        setMsg('This tenant\'s Twilio credentials were removed. Resolution now falls through to the platform keys / environment.');
        setAccountSid('');
        setAuthToken('');
        setPhoneNumber('');
        load();
      } else setMsg(j?.error || 'Remove failed.');
    } catch { setMsg('Remove failed.'); }
    setRemoving(false);
  };

  if (loading) return <div className="p-8 text-sm text-muted-foreground">Loading Twilio settings…</div>;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="p-8 max-w-2xl">
      <h1 className="text-2xl font-bold mb-1">Twilio Settings</h1>
      <p className="text-sm text-muted-foreground mb-6">
        Twilio credentials for the support texting channel, for this tenant. Customers text the
        support number and land in the same Support Desk queue; desk replies go back out by text.
      </p>

      {msg && <p className="text-sm mb-4 p-2 border border-border rounded bg-muted">{msg}</p>}

      {config && (
        <div className="flex gap-2 mb-6 text-xs">
          <span className={`px-2 py-1 rounded ${config.configured ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200' : 'bg-muted text-muted-foreground'}`}>
            Twilio {config.configured ? `· configured (${config.source || 'set'})` : '· not configured'}
          </span>
          <span className="px-2 py-1 rounded bg-brand-teal/10 text-brand-teal dark:bg-brand-teal/20 dark:text-brand-teal">
            Secrets · write-only
          </span>
        </div>
      )}

      <div className="border border-border rounded p-4 mb-6">
        <h2 className="text-sm font-semibold mb-3">This tenant&apos;s credentials</h2>
        <SecretField
          label="Account SID"
          hint="Starts with AC. Found in the Twilio Console dashboard."
          masked={config?.tenant.accountSidMasked || null}
          value={accountSid}
          onChange={setAccountSid}
        />
        <SecretField
          label="Auth token"
          hint="The account's auth token from the Twilio Console. Never shown again after saving."
          masked={config?.tenant.authTokenMasked || null}
          value={authToken}
          onChange={setAuthToken}
        />
        <TextField
          label="Phone number"
          hint="The Twilio number customers text, with country code, e.g. +1 901 555 0100."
          value={phoneNumber}
          onChange={setPhoneNumber}
          placeholder="+1 901 555 0100"
        />
        <p className="text-xs text-muted-foreground">
          In the Twilio Console, point this number&apos;s inbound-message webhook at{' '}
          <span className="font-mono">{origin}{config?.smsInboundPath || '/api/support/sms/inbound'}</span>{' '}
          (POST). Until credentials are saved, texting stays honestly unconfigured — the desk
          reports it instead of pretending to send.
        </p>
      </div>

      {config && (config.platform.hasAny || config.envFallback.accountSid || config.envFallback.authToken || config.envFallback.phoneNumber) && (
        <div className="border border-border rounded p-4 mb-6">
          <h2 className="text-sm font-semibold mb-3">Fallbacks in effect</h2>
          <p className="text-xs text-muted-foreground">
            {config.platform.hasAny && (
              <>Platform keys are set (SID {config.platform.accountSidMasked || '—'}, token {config.platform.authTokenMasked || '—'}
                {config.platform.phoneNumber ? `, number ${config.platform.phoneNumber}` : ''}) and apply to any tenant without its own. </>
            )}
            {(config.envFallback.accountSid || config.envFallback.authToken || config.envFallback.phoneNumber) && (
              <>Environment variables provide a further fallback.</>
            )}
            {' '}Tenant keys always win for this tenant.
          </p>
        </div>
      )}

      <div className="flex gap-2">
        <button
          onClick={save} disabled={saving}
          className="px-4 py-2 rounded bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save Twilio settings'}
        </button>
        {config?.tenant.hasOwn && (
          <button
            onClick={remove} disabled={removing}
            className="px-4 py-2 rounded border border-border text-sm font-medium disabled:opacity-50"
          >
            {removing ? 'Removing…' : 'Remove tenant credentials'}
          </button>
        )}
      </div>

      <p className="text-xs text-muted-foreground mt-6">{config?.note}</p>
    </div>
  );
}
