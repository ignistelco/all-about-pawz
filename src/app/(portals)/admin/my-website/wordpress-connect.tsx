'use client';

// Website source — template or WordPress (owner model, 2026-10-17).
// A franchise site comes one of two ways: a platform template (the
// picker on this page) or the owner's own WordPress. This section
// manages the WordPress way: connect with a WP application password
// (the standard WP REST handshake verifies it before anything is
// stored), see the connection state, re-verify, or disconnect.
// State comes from /api/admin/my-website/wordpress — the password is
// never returned by the API, only ever sent once by this form.

import { useCallback, useEffect, useState } from 'react';
import { Globe, Plug, RefreshCw, Unplug } from 'lucide-react';

type WpState = {
  websiteMode: string;
  connected: boolean;
  connection: {
    siteUrl: string;
    username: string;
    status: string;
    siteName: string | null;
    wpUserName: string | null;
    wpUserSlug: string | null;
    wpRoles: string[];
    lastVerifiedAt: string | null;
    lastError: string | null;
  } | null;
};

const inputCls = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px]';
const labelCls = 'block text-[11px] font-medium uppercase tracking-wide text-muted-foreground';

export default function WordPressConnect({ websiteMode, onModeChange }: {
  websiteMode?: string;
  onModeChange?: (mode: string) => void;
}) {
  const notifyMode = (m: string) => { try { onModeChange?.(m); } catch { /* parent refresh is best-effort */ } };
  const [state, setState] = useState<WpState | null>(null);
  const [siteUrl, setSiteUrl] = useState('');
  const [username, setUsername] = useState('');
  const [appPassword, setAppPassword] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/my-website/wordpress');
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        setState(j);
        notifyMode(j.websiteMode || "template");
      }
    } catch { /* the section simply stays unloaded */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(); }, [load]);

  const connect = async () => {
    setBusy('connect');
    setError('');
    setNotice('');
    try {
      const r = await fetch('/api/admin/my-website/wordpress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ siteUrl, username, appPassword }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Connection failed (${r.status})`);
      setState(j);
      setAppPassword('');
      notifyMode("wordpress");
      setNotice(`Connected — WordPress verified “${j.connection?.siteName || siteUrl}” and the site now runs on WordPress.`);
    } catch (e: any) {
      setError(e.message || 'Connection failed');
    } finally {
      setBusy('');
    }
  };

  const verify = async () => {
    setBusy('verify');
    setError('');
    setNotice('');
    try {
      const r = await fetch('/api/admin/my-website/wordpress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify' }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok && !j.connection) throw new Error(j.error || `Verify failed (${r.status})`);
      setState(j);
      if (j.verified) setNotice('Connection verified — WordPress answered and the credentials check out.');
      else setError(j.error || 'WordPress did not verify this time.');
    } catch (e: any) {
      setError(e.message || 'Verify failed');
    } finally {
      setBusy('');
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Disconnect WordPress? Your site will switch back to your platform template.')) return;
    setBusy('disconnect');
    setError('');
    try {
      const r = await fetch('/api/admin/my-website/wordpress', { method: 'DELETE' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Disconnect failed (${r.status})`);
      setState(j);
      notifyMode("template");
      setNotice('WordPress disconnected — your site runs on your platform template again.');
    } catch (e: any) {
      setError(e.message || 'Disconnect failed');
    } finally {
      setBusy('');
    }
  };

  const conn = state?.connection;
  const mode = state?.websiteMode || websiteMode || 'template';

  return (
    <section className="rounded-xl border border-border bg-card p-4 space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Globe className="size-4" /> Website source
        </h2>
        <p className="text-[13px] text-muted-foreground mt-1">
          Your website comes one of two ways: a platform template (chosen above), or your own
          WordPress. Right now your site runs on{' '}
          <span className="font-medium text-foreground">{mode === 'wordpress' ? 'your WordPress' : 'a platform template'}</span>.
          There is no marketplace on a franchise site — your website is your template or your WordPress.
        </p>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-700">{notice}</div>}

      {conn ? (
        <div className="space-y-3">
          <div className="rounded-lg border border-border p-3 text-[13px] space-y-1">
            <p>
              <span className={`mr-2 inline-block rounded px-2 py-0.5 text-[11px] font-medium ${conn.status === 'connected' ? 'border border-emerald-200 bg-emerald-50 text-emerald-700' : 'border border-red-200 bg-red-50 text-red-700'}`}>
                {conn.status}
              </span>
              <span className="font-medium text-foreground">{conn.siteName || conn.siteUrl}</span>
              <span className="text-muted-foreground"> · {conn.siteUrl}</span>
            </p>
            <p className="text-muted-foreground">
              Signed in as {conn.wpUserName || conn.username}
              {conn.wpRoles?.length ? ` (${conn.wpRoles.join(', ')})` : ''}
              {conn.lastVerifiedAt ? ` · last verified ${new Date(conn.lastVerifiedAt).toLocaleString()}` : ''}
            </p>
            {conn.status !== 'connected' && conn.lastError && (
              <p className="text-red-700">{conn.lastError}</p>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={busy === 'verify'} onClick={verify}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-[13px] font-medium text-foreground hover:bg-muted/50 disabled:opacity-50">
              <RefreshCw className="size-4" /> {busy === 'verify' ? 'Verifying…' : 'Verify connection'}
            </button>
            <button type="button" disabled={busy === 'disconnect'} onClick={disconnect}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-[13px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
              <Unplug className="size-4" /> Disconnect
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className={labelCls}>WordPress site address</label>
              <input className={inputCls} placeholder="https://yourshop.com" value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>WordPress username</label>
              <input className={inputCls} value={username} onChange={(e) => setUsername(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Application password</label>
              <input className={inputCls} type="password" autoComplete="off" value={appPassword} onChange={(e) => setAppPassword(e.target.value)} />
            </div>
          </div>
          <p className="text-[12px] text-muted-foreground">
            Create the application password in your WordPress admin under Users → Profile →
            Application Passwords (name it “All About Pawz”). We verify it against your site
            before saving anything, and it is stored encrypted — it is never shown again.
          </p>
          <button type="button" disabled={busy === 'connect' || !siteUrl || !username || !appPassword} onClick={connect}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-[13px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
            <Plug className="size-4" /> {busy === 'connect' ? 'Verifying with WordPress…' : 'Connect WordPress'}
          </button>
        </div>
      )}
    </section>
  );
}
