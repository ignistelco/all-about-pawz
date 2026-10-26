'use client';

/* Admin → Settings → Email: per-tenant Resend credentials.
 * Franchisees set their own Resend API key + from address so branded emails
 * send from their domain. Templates are brand-controlled (locked) — this page
 * only manages the sender key. Secrets are never returned in full by the API. */

import { useEffect, useState } from 'react';

type Config = {
  tableExists: boolean;
  configured: boolean;
  hasOwnRow: boolean;
  keyMasked: string | null;
  from: string;
  fromEmail: string | null;
  fromName: string | null;
  fromDomain: string | null;
  templatesLocked: boolean;
  templateNote: string;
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

export default function EmailSettingsPage() {
  const [config, setConfig] = useState<Config | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const [resendKey, setResendKey] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [fromName, setFromName] = useState('');
  const [fromDomain, setFromDomain] = useState('');
  const [testTo, setTestTo] = useState('');
  const [testing, setTesting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/settings/email');
      const j = await res.json();
      if (j?.ok) {
        setConfig(j);
        setFromEmail(j.fromEmail || '');
        setFromName(j.fromName || '');
        setFromDomain(j.fromDomain || '');
      } else setMsg(j?.error || 'Failed to load email settings.');
    } catch { setMsg('Failed to load email settings.'); }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const save = async () => {
    setSaving(true); setMsg('');
    const body: Record<string, string> = {
      from_email: fromEmail.trim(),
      from_name: fromName.trim(),
      from_domain: fromDomain.trim(),
    };
    if (resendKey.trim()) body.resend_api_key = resendKey.trim();
    try {
      const res = await fetch('/api/admin/settings/email', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const j = await res.json();
      if (j?.ok) {
        setMsg('Saved. Changes take effect within ~5 minutes.');
        setResendKey('');
        load();
      } else setMsg(j?.error || 'Save failed.');
    } catch { setMsg('Save failed.'); }
    setSaving(false);
  };

  const sendTest = async () => {
    if (!testTo.trim()) { setMsg('Enter a recipient email for the test.'); return; }
    setTesting(true); setMsg('');
    try {
      const res = await fetch('/api/admin/settings/email?action=test', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: testTo.trim() }),
      });
      const j = await res.json();
      setMsg(j?.ok ? `Test email sent (id ${j.messageId || 'unknown'}).` : (j?.error || 'Test failed.'));
    } catch { setMsg('Test failed.'); }
    setTesting(false);
  };

  if (loading) return <div className="p-8 text-sm text-muted-foreground">Loading email settings…</div>;

  return (
    <div className="p-8 max-w-2xl">
      <h1 className="text-2xl font-bold mb-1">Email Settings</h1>
      <p className="text-sm text-muted-foreground mb-6">
        Resend credentials for this tenant. Franchisees set their own key so branded emails
        send from their domain. Templates are brand-controlled and cannot be edited here.
      </p>

      {msg && <p className="text-sm mb-4 p-2 border border-border rounded bg-muted">{msg}</p>}

      {config && !config.tableExists && (
        <div className="text-sm mb-4 p-3 border border-amber-500 rounded bg-amber-50 dark:bg-amber-950">
          The <span className="font-mono">franchise_email_settings</span> table does not exist yet —
          run <span className="font-mono">franchise-email-settings.sql</span> in the Supabase SQL Editor,
          then reload this page. Until then, the master env key is used.
        </div>
      )}

      {config && (
        <div className="flex gap-2 mb-6 text-xs">
          <span className={`px-2 py-1 rounded ${config.configured ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200' : 'bg-muted text-muted-foreground'}`}>
            Resend {config.configured ? (config.hasOwnRow ? '· tenant key' : '· env key') : '· not configured'}
          </span>
          <span className="px-2 py-1 rounded bg-brand-teal/10 text-brand-teal dark:bg-brand-teal/20 dark:text-brand-teal">
            Templates · brand-controlled
          </span>
        </div>
      )}

      <div className="border border-border rounded p-4 mb-6">
        <h2 className="text-sm font-semibold mb-3">Sender identity</h2>
        <SecretField
          label="Resend API key"
          hint="Starts with re_. Only set this if this tenant sends from its own Resend account/domain."
          masked={config?.keyMasked || null}
          value={resendKey}
          onChange={setResendKey}
        />
        <TextField
          label="From email"
          hint="The address emails are sent from, e.g. hello@franchiseshop.com. Leave blank to use the parent default."
          value={fromEmail}
          onChange={setFromEmail}
          placeholder="hello@example.com"
        />
        <TextField
          label="From name"
          hint="Display name, e.g. your shop name."
          value={fromName}
          onChange={setFromName}
          placeholder="All About Pawz"
        />
        <TextField
          label="From domain"
          hint="Your verified sending domain in Resend."
          value={fromDomain}
          onChange={setFromDomain}
          placeholder="example.com"
        />
      </div>

      <div className="border border-border rounded p-4 mb-6">
        <h2 className="text-sm font-semibold mb-3">Templates</h2>
        <p className="text-xs text-muted-foreground">
          {config?.templateNote || 'Templates are brand-controlled by All About Pawz.'}
        </p>
      </div>

      <button
        onClick={save} disabled={saving}
        className="px-4 py-2 rounded bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50"
      >
        {saving ? 'Saving…' : 'Save email settings'}
      </button>

      <div className="border border-border rounded p-4 mt-8">
        <h2 className="text-sm font-semibold mb-3">Send a test email</h2>
        <div className="flex gap-2">
          <input
            type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)}
            placeholder="you@example.com"
            className="flex-1 border border-border rounded p-2 text-sm bg-background"
          />
          <button
            onClick={sendTest} disabled={testing || !config?.configured}
            className="px-4 py-2 rounded border border-border text-sm font-medium disabled:opacity-50"
          >
            {testing ? 'Sending…' : 'Send test'}
          </button>
        </div>
        {!config?.configured && (
          <p className="text-xs text-muted-foreground mt-2">Configure a Resend key first.</p>
        )}
      </div>
    </div>
  );
}
