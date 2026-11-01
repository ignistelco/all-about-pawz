'use client';

/* Admin → Settings → Mux (live selling): the platform's streaming
 * credentials. Secrets are stored in the app_settings table (mux.*
 * keys) and are never returned in full by the API — only configured
 * flags + last-4 masks. Mux is the PLATFORM's account: one plug serves
 * every seller's lives. Zoom carries the live classroom; Mux carries
 * live selling. */

import { useEffect, useState } from 'react';

type Config = {
  configured: boolean;
  tokenId: { configured: boolean; masked: string | null };
  tokenSecret: { configured: boolean; masked: string | null };
  signingSecret: { configured: boolean; masked: string | null };
  updatedAt: string | null;
};

const WEBHOOK_URL = 'https://www.aapawz.com/api/seller/live/events';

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

export default function MuxSettingsPage() {
  const [config, setConfig] = useState<Config | null>(null);
  const [tokenId, setTokenId] = useState('');
  const [tokenSecret, setTokenSecret] = useState('');
  const [signingSecret, setSigningSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    fetch('/api/admin/settings/mux')
      .then((r) => r.json())
      .then((j) => { if (j?.ok) setConfig(j as Config); })
      .catch(() => {});
  }, []);

  const save = async () => {
    setSaving(true);
    setMsg('');
    try {
      const body: Record<string, string> = {};
      if (tokenId.trim()) body['mux.token_id'] = tokenId.trim();
      if (tokenSecret.trim()) body['mux.token_secret'] = tokenSecret.trim();
      if (signingSecret.trim()) body['mux.signing_secret'] = signingSecret.trim();
      if (Object.keys(body).length === 0) {
        setMsg('Nothing to save — every field is blank, and blank keeps the current value.');
        return;
      }
      const r = await fetch('/api/admin/settings/mux', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || 'Save failed');
      setTokenId(''); setTokenSecret(''); setSigningSecret('');
      const fresh = await fetch('/api/admin/settings/mux').then((x) => x.json());
      if (fresh?.ok) setConfig(fresh as Config);
      setMsg('Saved.');
    } catch (e: any) {
      setMsg(e?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-6">
      <div>
        <h1 className="text-xl font-bold">Mux — live selling</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The platform's streaming account for seller live selling. One plug
          serves every seller's lives: a seller goes live from their seller
          page, and viewers buy the promoted products through the normal
          marketplace. (Zoom carries the live classroom — this is the selling
          side.)
        </p>
        {config && (
          <p className="mt-2 text-sm">
            Status:{' '}
            <span className={config.configured ? 'font-semibold text-green-700' : 'font-semibold text-amber-700'}>
              {config.configured ? 'Connected — all three credentials are in.' : 'Not fully connected.'}
            </span>
          </p>
        )}
      </div>

      <section className="rounded-xl border border-border bg-card p-5">
        <SecretField
          label="Mux Token ID"
          masked={config?.tokenId.masked ?? null}
          value={tokenId}
          onChange={setTokenId}
          hint="From the Mux dashboard → Settings → API Access Tokens."
        />
        <SecretField
          label="Mux Token Secret"
          masked={config?.tokenSecret.masked ?? null}
          value={tokenSecret}
          onChange={setTokenSecret}
          hint="The secret half of the same API access token. Shown by Mux once, at creation."
        />
        <SecretField
          label="Mux Webhook Signing Secret"
          masked={config?.signingSecret.masked ?? null}
          value={signingSecret}
          onChange={setSigningSecret}
          hint="From the webhook you register below — Mux issues it per webhook endpoint."
        />
        <button
          onClick={save}
          disabled={saving}
          className="rounded border border-border bg-card px-4 py-2 text-sm font-semibold text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-40"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
        {msg && <p className="mt-2 text-sm">{msg}</p>}
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold">Webhook endpoint</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Register this URL in the Mux dashboard (Settings → Webhooks) so stream
          states and finished recordings land on the platform's records:
        </p>
        <p className="mt-2 rounded bg-neutral-100 p-3 font-mono text-sm break-all">{WEBHOOK_URL}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Subscribe it to the live-stream and asset events (at minimum:
          video.live_stream.active, video.live_stream.idle,
          video.live_stream.disconnected, video.live_stream.recording_completed,
          video.asset.ready). Mux shows the endpoint's signing secret when you
          create the webhook — paste that into the signing-secret field above.
        </p>
      </section>
    </div>
  );
}
