'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Lock,
  Unlock,
  ShieldCheck,
  FileText,
  Upload,
  Download,
  Eye,
  KeyRound,
  Smartphone,
  AlertTriangle,
} from 'lucide-react';
import { cn } from '@/lib/utils';

// ============================================================================
// CabinetGate — the telemedicine FILE CABINET face (one component, both
// audiences; only apiBase differs). The cabinet is NOT the portal: this
// face walks Sunny's gate in order — separate privilege → 4-digit PIN on
// every open → authenticator (TOTP) on the high-risk acts (first unlock
// on a new device; every download). Every refusal the server returns is
// rendered as the gate's own explanation; there are no dead buttons —
// an act the gate will refuse is not offered, and the state says why.
//
// The unlock token lives in sessionStorage (this tab's session only);
// the device id lives in localStorage (this browser is "a device" the
// server learns at the first TOTP-verified unlock).
// ============================================================================

interface CabinetConsult {
  id: string;
  petId: string | null;
  petName: string | null;
  scheduledAt: string | null;
  status: string;
}
interface CabinetFile {
  id: string;
  sessionId: string;
  petId: string | null;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number;
  scanStatus: string;
  uploadedByType: string;
  uploadedByMe: boolean;
  createdAt: string | null;
}
interface CabinetState {
  gate:
    | 'no_privilege'
    | 'pin_setup_required'
    | 'totp_enrollment_required'
    | 'pin_locked_out'
    | 'locked'
    | 'unlocked';
  privilege: string | null;
  pinSet: boolean;
  totpEnrolled: boolean;
  pinLockedUntil: string | null;
  unlockExpiresAt: string | null;
  unlockTtlMinutes: number;
  consults: CabinetConsult[];
  files: CabinetFile[] | null;
}

const DEVICE_KEY = 'aapawz-cabinet-device';
const TOKEN_KEY = 'aapawz-cabinet-unlock';

function deviceId(): string {
  try {
    let id = window.localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = window.crypto.randomUUID();
      window.localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return 'unknown-device';
  }
}

const fmtSize = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`;
const fmtWhen = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

export default function CabinetGate({ apiBase }: { apiBase: string }) {
  const [state, setState] = useState<CabinetState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [enrollment, setEnrollment] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [downloadFor, setDownloadFor] = useState<string | null>(null);
  const [uploadSession, setUploadSession] = useState('');
  const [showChangePin, setShowChangePin] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const token = useCallback(() => {
    try {
      return window.sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }, []);

  const call = useCallback(
    async (path: string, init?: RequestInit) => {
      const t = token();
      const res = await fetch(`${apiBase}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(t ? { 'x-cabinet-unlock': t } : {}),
          ...(init?.headers || {}),
        },
      });
      const body = await res.json().catch(() => ({}));
      return { res, body };
    },
    [apiBase, token],
  );

  const refresh = useCallback(async () => {
    const { res, body } = await call('');
    if (!res.ok) {
      setLoadError(body?.error || 'The cabinet could not be reached.');
      setState(null);
      return;
    }
    setLoadError(null);
    setState(body as CabinetState);
    if ((body as CabinetState).gate !== 'unlocked') {
      try {
        window.sessionStorage.removeItem(TOKEN_KEY);
      } catch { /* noop */ }
    }
  }, [call]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNotice(null);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const submitSetPin = () =>
    act(async () => {
      if (pin !== pinConfirm) {
        setNotice('The two PIN entries do not match.');
        return;
      }
      const { res, body } = await call('/pin', {
        method: 'POST',
        body: JSON.stringify({ pin, currentPin: currentPin || null }),
      });
      if (!res.ok) {
        setNotice(body?.error || 'The PIN could not be set.');
        return;
      }
      setPin('');
      setPinConfirm('');
      setCurrentPin('');
      setShowChangePin(false);
      setNotice(body.changed ? 'Your cabinet PIN has been changed.' : 'Your cabinet PIN is set.');
      await refresh();
    });

  const submitEnroll = () =>
    act(async () => {
      const { res, body } = await call('/totp/enroll', { method: 'POST', body: '{}' });
      if (!res.ok) {
        setNotice(body?.error || 'Authenticator setup could not start.');
        return;
      }
      setEnrollment({ secret: body.secret, otpauthUri: body.otpauthUri });
    });

  const submitConfirmEnroll = () =>
    act(async () => {
      const { res, body } = await call('/totp/confirm', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      });
      if (!res.ok) {
        setNotice(body?.error === 'invalid_code' ? 'That code did not match. Check the authenticator app and try again.' : body?.error || 'Confirmation failed.');
        return;
      }
      setEnrollment(null);
      setTotpCode('');
      setNotice('Authenticator enrolled. Your first unlock on a new device will ask for a code.');
      await refresh();
    });

  const submitUnlock = () =>
    act(async () => {
      const { res, body } = await call('/unlock', {
        method: 'POST',
        body: JSON.stringify({ pin, deviceId: deviceId() }),
      });
      if (!res.ok) {
        if (body?.error === 'pin_locked_out') {
          setNotice('Too many wrong PIN entries. The cabinet is locked for a while — try again later.');
        } else if (body?.error === 'incorrect_pin') {
          setNotice(`Incorrect PIN. ${body?.attemptsRemaining != null ? `${body.attemptsRemaining} attempt(s) remain before lockout.` : ''}`);
        } else if (body?.error === 'totp_enrollment_required') {
          setNotice('Set up your authenticator before the first unlock on this device.');
        } else {
          setNotice(body?.error || 'The cabinet could not be opened.');
        }
        await refresh();
        return;
      }
      setPin('');
      if (body.status === 'totp_required') {
        setChallenge(body.challengeId);
        setNotice('First unlock on this device: enter the 6-digit code from your authenticator app.');
        return;
      }
      try {
        window.sessionStorage.setItem(TOKEN_KEY, body.unlockToken);
      } catch { /* noop */ }
      await refresh();
    });

  const submitChallenge = () =>
    act(async () => {
      const { res, body } = await call('/unlock/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId: challenge, code: totpCode }),
      });
      if (!res.ok) {
        setNotice(body?.error === 'invalid_code' ? 'That code did not match.' : body?.error || 'The challenge could not be completed.');
        return;
      }
      setChallenge(null);
      setTotpCode('');
      try {
        window.sessionStorage.setItem(TOKEN_KEY, body.unlockToken);
      } catch { /* noop */ }
      await refresh();
    });

  const lockNow = () =>
    act(async () => {
      await call('/lock', { method: 'POST', body: '{}' });
      try {
        window.sessionStorage.removeItem(TOKEN_KEY);
      } catch { /* noop */ }
      await refresh();
    });

  const viewFile = (file: CabinetFile) =>
    act(async () => {
      const { res, body } = await call(`/files/${file.id}/view`);
      if (!res.ok) {
        setNotice(body?.message || body?.error || 'The file could not be opened.');
        if (body?.gate === 'locked') await refresh();
        return;
      }
      window.open(body.url, '_blank', 'noopener');
    });

  const downloadFile = (file: CabinetFile) =>
    act(async () => {
      const { res, body } = await call(`/files/${file.id}/download`, {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      });
      if (!res.ok) {
        setNotice(
          body?.error === 'invalid_code'
            ? 'That authenticator code did not match. Downloads need a fresh code.'
            : body?.error === 'totp_enrollment_required'
              ? 'Downloads need an authenticator. Enroll one first (you will be asked on your next new-device unlock), then try again.'
              : body?.message || body?.error || 'The download could not be prepared.',
        );
        return;
      }
      setDownloadFor(null);
      setTotpCode('');
      window.open(body.url, '_blank', 'noopener');
    });

  const uploadFile = () =>
    act(async () => {
      const f = fileInput.current?.files?.[0];
      if (!uploadSession || !f) {
        setNotice('Pick the consult and choose a file first.');
        return;
      }
      const form = new FormData();
      form.set('sessionId', uploadSession);
      form.set('file', f);
      const t = token();
      const res = await fetch(`${apiBase}/files`, {
        method: 'POST',
        headers: { ...(t ? { 'x-cabinet-unlock': t } : {}) },
        body: form,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice(body?.error || 'The upload failed.');
        return;
      }
      if (fileInput.current) fileInput.current.value = '';
      setNotice(`Uploaded ${body.file?.fileName}. It shows as Awaiting scan until the platform scanner clears it.`);
      await refresh();
    });

  const panel = 'bg-card border border-border rounded-xl shadow-card p-5';
  const inputCls =
    'w-full rounded-md border border-input bg-background px-3 py-2 text-sm tracking-widest';
  const primaryBtn =
    'inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50';

  if (loadError) {
    return (
      <div className={panel}>
        <p className="flex items-center gap-2 text-sm font-medium">
          <AlertTriangle className="size-4 text-destructive" /> File Cabinet
        </p>
        <p className="mt-2 text-sm text-muted-foreground">{loadError}</p>
      </div>
    );
  }
  if (!state) {
    return (
      <div className={panel}>
        <p className="text-sm text-muted-foreground">Opening the file cabinet…</p>
      </div>
    );
  }

  const consultLabel = (c: CabinetConsult) =>
    `${c.petName || 'Visit'}${c.scheduledAt ? ` · ${fmtWhen(c.scheduledAt)}` : ''} · ${c.status.replace('_', ' ')}`;

  return (
    <div className="space-y-4">
      <div className={panel}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-[15px] font-semibold">
              <Lock className="size-4 text-primary" /> File Cabinet
            </p>
            <p className="mt-1 text-[12px] text-muted-foreground max-w-prose">
              The documents of your telemedicine visits live here — in our storage, not in the
              video provider. Cabinet access is a separate permission with its own 4-digit PIN,
              and downloads ask for your authenticator.
            </p>
          </div>
          {state.gate === 'unlocked' && (
            <button type="button" onClick={lockNow} disabled={busy} className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-[12px] font-medium">
              <Lock className="size-3.5" /> Lock now
            </button>
          )}
        </div>
        {notice && (
          <p className="mt-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-[12px]">{notice}</p>
        )}

        {state.gate === 'no_privilege' && (
          <div className="mt-4 text-sm text-muted-foreground space-y-2">
            <p>
              <strong className="text-foreground">Cabinet access is not enabled for your account.</strong>
            </p>
            <p>
              Being signed into the portal is not access to files. The cabinet is a separate
              permission an administrator grants on its own — ask the practice to enable it if
              you need the documents of a visit.
            </p>
          </div>
        )}

        {state.gate === 'pin_setup_required' && (
          <div className="mt-4 space-y-3 max-w-sm">
            <p className="flex items-center gap-2 text-sm font-medium">
              <KeyRound className="size-4 text-primary" /> Set your cabinet PIN
            </p>
            <p className="text-[12px] text-muted-foreground">
              A 4-digit PIN of your own, asked on every cabinet open. It is not your portal
              password, and it is stored only as a scrambled hash.
            </p>
            <input className={inputCls} inputMode="numeric" autoComplete="off" maxLength={4} placeholder="4-digit PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
            <input className={inputCls} inputMode="numeric" autoComplete="off" maxLength={4} placeholder="Repeat the PIN" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, ''))} />
            <button type="button" className={primaryBtn} disabled={busy || pin.length !== 4} onClick={submitSetPin}>
              Set PIN
            </button>
          </div>
        )}

        {state.gate === 'totp_enrollment_required' && !enrollment && (
          <div className="mt-4 space-y-3 max-w-md">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Smartphone className="size-4 text-primary" /> Set up your authenticator
            </p>
            <p className="text-[12px] text-muted-foreground">
              One more layer, because these documents are stored with us: an authenticator app
              (6-digit codes). It is asked the first time you open the cabinet on a new device,
              and before any download. Daily opens on a device you have used stay PIN-only.
            </p>
            <button type="button" className={primaryBtn} disabled={busy} onClick={submitEnroll}>
              Set up authenticator
            </button>
          </div>
        )}

        {enrollment && (
          <div className="mt-4 space-y-3 max-w-md">
            <p className="text-sm font-medium">Add this secret to your authenticator app</p>
            <p className="text-[12px] text-muted-foreground">
              Enter it manually (it is shown only now), or paste the full setup link into the app:
            </p>
            <code className="block break-all rounded-md bg-muted px-3 py-2 text-[12px]">{enrollment.secret}</code>
            <code className="block break-all rounded-md bg-muted px-3 py-2 text-[11px] text-muted-foreground">{enrollment.otpauthUri}</code>
            <input className={inputCls} inputMode="numeric" autoComplete="off" maxLength={6} placeholder="6-digit code from the app" value={totpCode} onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))} />
            <button type="button" className={primaryBtn} disabled={busy || totpCode.length !== 6} onClick={submitConfirmEnroll}>
              Confirm authenticator
            </button>
          </div>
        )}

        {state.gate === 'pin_locked_out' && (
          <p className="mt-4 flex items-center gap-2 text-sm">
            <AlertTriangle className="size-4 text-destructive" />
            Too many wrong PIN entries. The cabinet unlocks again
            {state.pinLockedUntil ? ` after ${fmtWhen(state.pinLockedUntil)}` : ' shortly'}.
          </p>
        )}

        {state.gate === 'locked' && !challenge && (
          <div className="mt-4 space-y-3 max-w-sm">
            <p className="flex items-center gap-2 text-sm font-medium">
              <KeyRound className="size-4 text-primary" /> Enter your cabinet PIN
            </p>
            <input className={inputCls} type="password" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="4-digit PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter' && pin.length === 4) void submitUnlock(); }} />
            <button type="button" className={primaryBtn} disabled={busy || pin.length !== 4} onClick={submitUnlock}>
              <Unlock className="size-4" /> Open the cabinet
            </button>
          </div>
        )}

        {challenge && (
          <div className="mt-4 space-y-3 max-w-sm">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Smartphone className="size-4 text-primary" /> New device — authenticator check
            </p>
            <p className="text-[12px] text-muted-foreground">
              Your PIN is correct. This device has never opened your cabinet, so one code from
              your authenticator app completes the unlock. After this, this device opens with
              the PIN alone.
            </p>
            <input className={inputCls} inputMode="numeric" autoComplete="off" maxLength={6} placeholder="6-digit code" value={totpCode} onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))} />
            <button type="button" className={primaryBtn} disabled={busy || totpCode.length !== 6} onClick={submitChallenge}>
              Verify and open
            </button>
          </div>
        )}

        {state.gate === 'unlocked' && (
          <div className="mt-4 space-y-4">
            <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <ShieldCheck className="size-4 text-primary" />
              Cabinet open{state.unlockExpiresAt ? ` until ${fmtWhen(state.unlockExpiresAt)}` : ''}. It locks itself after {state.unlockTtlMinutes} minutes.
            </p>

            {(state.privilege === 'write' || state.privilege === 'full') && (
              <div className="rounded-lg border border-border p-3 space-y-2">
                <p className="flex items-center gap-2 text-[13px] font-medium">
                  <Upload className="size-4 text-primary" /> Add a document to a visit
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <select className="rounded-md border border-input bg-background px-2 py-2 text-sm" value={uploadSession} onChange={(e) => setUploadSession(e.target.value)}>
                    <option value="">Choose the visit…</option>
                    {state.consults.map((c) => (
                      <option key={c.id} value={c.id}>{consultLabel(c)}</option>
                    ))}
                  </select>
                  <input ref={fileInput} type="file" className="text-sm" />
                  <button type="button" className={primaryBtn} disabled={busy} onClick={uploadFile}>
                    Upload
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  PDF or image, up to 10 MB. New files show as Awaiting scan until the platform
                  scanner clears them.
                </p>
              </div>
            )}

            <div className="space-y-2">
              {(state.files ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No files yet. Documents from your visits — uploads, shared records — will appear here.
                </p>
              )}
              {(state.files ?? []).map((f) => (
                <div key={f.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-2">
                  <FileText className="size-4 text-primary shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{f.fileName}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {fmtSize(f.sizeBytes)} · {fmtWhen(f.createdAt)} ·{' '}
                      {f.scanStatus === 'pending' ? 'Awaiting scan' : f.scanStatus} ·{' '}
                      {f.uploadedByMe ? 'Uploaded by you' : f.uploadedByType === 'vet' ? 'Uploaded by your vet' : 'Uploaded by the pet owner'}
                    </p>
                  </div>
                  <button type="button" className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-[12px]" disabled={busy} onClick={() => viewFile(f)}>
                    <Eye className="size-3.5" /> View
                  </button>
                  {downloadFor === f.id ? (
                    <span className="inline-flex items-center gap-1">
                      <input className="w-24 rounded-md border border-input bg-background px-2 py-1.5 text-[12px] tracking-widest" inputMode="numeric" maxLength={6} placeholder="Code" value={totpCode} onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))} />
                      <button type="button" className="rounded-md bg-primary px-2.5 py-1.5 text-[12px] text-primary-foreground" disabled={busy || totpCode.length !== 6} onClick={() => downloadFile(f)}>
                        Confirm
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-[12px]" disabled={busy} onClick={() => { setDownloadFor(f.id); setTotpCode(''); }}>
                      <Download className="size-3.5" /> Download
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div>
              <button type="button" className="text-[12px] font-medium text-primary underline" onClick={() => setShowChangePin((v) => !v)}>
                Change my cabinet PIN
              </button>
              {showChangePin && (
                <div className="mt-2 space-y-2 max-w-sm">
                  <input className={inputCls} type="password" inputMode="numeric" maxLength={4} placeholder="Current PIN" value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))} />
                  <input className={inputCls} inputMode="numeric" maxLength={4} placeholder="New 4-digit PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
                  <input className={inputCls} inputMode="numeric" maxLength={4} placeholder="Repeat new PIN" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, ''))} />
                  <button type="button" className={primaryBtn} disabled={busy || pin.length !== 4} onClick={submitSetPin}>
                    Change PIN
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      <p className={cn('text-[11px] text-muted-foreground')}>
        Every cabinet open, upload, view and download is recorded in the telemedicine audit trail.
      </p>
    </div>
  );
}
