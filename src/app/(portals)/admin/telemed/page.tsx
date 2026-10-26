'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  TRACK_STAGE_LABELS,
  type LicenseRow,
  type PacketItem,
  type PharmacyApplicationRow,
  type PharmacyProfileRow,
  type TrackStage,
  type VetApplicationRow,
  type VeterinarianRow,
} from '@/lib/telemed/shared';

// ============================================================================
// Credentialing Desk — the admin face of Telemedicine Module 1
// (§1.3 credentialing, §1.4 licensure verification, §1.7 the fulfillment
// partner record).
//
// The vet queue reads the applications the public intake writes, joined
// to the roster record each applicant is credentialed into. Every action
// stamps real columns through /api/admin/telemed/credentialing/vet/[id]:
// application status, the roster record, license rows and their
// verified_at, credential_status / credential_verified_at, activation.
// Licensure verification is a MANUAL admin attestation recorded on the
// row (verified_at + the audit entry naming the admin) — no external
// verification service exists and this page does not pretend otherwise.
//
// Pharmacy is NOT a per-applicant pipeline (Sunny's single-partner
// ruling): fulfillment is one national partner under one agreement. The
// desk administers that partner's profile record — its §1.7 packet and
// state license — through /api/admin/telemed/partner, and lists the
// public pharmacy intake applications as leads for reference.
// ============================================================================

interface AuditEntry {
  entity: string;
  entityId: string;
  action: string;
  summary: string | null;
  actor: string | null;
  createdAt: string;
}

interface VetQueueRow {
  application: VetApplicationRow;
  stage: TrackStage;
  veterinarian: VeterinarianRow | null;
  licenseCount: number;
  verifiedLicenseCount: number;
}

interface PharmacyQueueRow {
  application: PharmacyApplicationRow;
  stage: TrackStage;
  profile: PharmacyProfileRow | null;
  packet: PacketItem[] | null;
  packetComplete: boolean;
}

interface VetDetail {
  application: VetApplicationRow;
  stage: TrackStage;
  veterinarian: VeterinarianRow | null;
  licenses: LicenseRow[];
  portalUser: { id: string; roleType: string; displayName: string | null; userId: string } | null;
  audit: AuditEntry[];
  wizardSteps?: Record<string, unknown>;
  documents?: Array<{
    id: string;
    step: number;
    docType: string;
    filename: string;
    downloadUrl: string | null;
  }>;
}

interface PartnerEntry {
  profile: PharmacyProfileRow;
  portalEmail: string | null;
  packet: PacketItem[];
  packetComplete: boolean;
  audit: AuditEntry[];
}

function fmtDate(v: string | null | undefined): string {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm text-foreground">{value || '—'}</p>
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

const btnCls =
  'rounded-lg border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent disabled:opacity-50 cursor-pointer';

function PacketList({ packet }: { packet: PacketItem[] }) {
  return (
    <ul className="space-y-1.5">
      {packet.map((item) => (
        <li key={item.key} className="flex items-start gap-2 text-sm">
          {item.present ? (
            <CheckCircle2 className="size-4 mt-0.5 text-emerald-600 shrink-0" />
          ) : (
            <Circle className="size-4 mt-0.5 text-muted-foreground shrink-0" />
          )}
          <span>
            <span className="text-foreground">{item.label}</span>
            {item.detail && <span className="text-muted-foreground"> — {item.detail}</span>}
            {!item.present && <span className="text-muted-foreground"> — not on file</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function AuditList({ audit }: { audit: AuditEntry[] }) {
  if (audit.length === 0) return <p className="text-sm text-muted-foreground">No actions recorded yet.</p>;
  return (
    <ul className="space-y-2">
      {audit.map((a, i) => (
        <li key={`${a.entityId}-${a.createdAt}-${i}`} className="text-sm">
          <span className="text-foreground">{a.summary || a.action}</span>
          <span className="block text-xs text-muted-foreground">
            {a.action} · by {a.actor || 'system'} · {fmtDate(a.createdAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function TelemedCredentialingDeskPage() {
  const [vetQueue, setVetQueue] = useState<VetQueueRow[]>([]);
  const [pharmQueue, setPharmQueue] = useState<PharmacyQueueRow[]>([]);
  const [partners, setPartners] = useState<PartnerEntry[]>([]);
  const [selectedVetId, setSelectedVetId] = useState<string | null>(null);
  const [detail, setDetail] = useState<VetDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    const [q, p] = await Promise.all([
      fetch('/api/admin/telemed/credentialing', { cache: 'no-store' }).then((r) =>
        r.ok ? r.json() : Promise.reject(new Error('queue')),
      ),
      fetch('/api/admin/telemed/partner', { cache: 'no-store' }).then((r) =>
        r.ok ? r.json() : Promise.reject(new Error('partner')),
      ),
    ]);
    setVetQueue((q.vetApplications || []) as VetQueueRow[]);
    setPharmQueue((q.pharmacyApplications || []) as PharmacyQueueRow[]);
    setPartners((p.partners || []) as PartnerEntry[]);
  }, []);

  useEffect(() => {
    loadQueue()
      .catch(() => setError('The credentialing desk could not be loaded.'))
      .finally(() => setLoading(false));
  }, [loadQueue]);

  const openVet = useCallback(async (id: string) => {
    setSelectedVetId(id);
    setDetail(null);
    try {
      const r = await fetch(`/api/admin/telemed/credentialing/vet/${id}`, { cache: 'no-store' });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || 'Failed to load the application.');
      setDetail(j as VetDetail);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const vetAction = async (action: string, body: Record<string, unknown> = {}) => {
    if (!selectedVetId) return;
    setBusy(action);
    setError(null);
    try {
      const r = await fetch(`/api/admin/telemed/credentialing/vet/${selectedVetId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...body }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || 'The action could not be completed.');
      setDetail(j as VetDetail);
      await loadQueue();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const partnerAction = async (profileId: string, action: string, body: Record<string, unknown>) => {
    setBusy(`${action}-${profileId}`);
    setError(null);
    try {
      const r = await fetch('/api/admin/telemed/partner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, profile_id: profileId, ...body }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || 'The action could not be completed.');
      setPartners((j.partners || []) as PartnerEntry[]);
      await loadQueue();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <ShieldCheck className="size-6" /> Telemedicine — Credentialing Desk
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Credentialing (§1.3) · licensure verification (§1.4) · the fulfillment partner record (§1.7).
            License verification is a manual attestation recorded on the row — no external verification
            service is connected.
          </p>
        </div>
        <button
          onClick={() => loadQueue().catch(() => setError('Refresh failed.'))}
          className={`${btnCls} inline-flex items-center gap-1.5`}
        >
          <RefreshCw className="size-4" /> Refresh
        </button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {loading && <p className="text-sm text-muted-foreground">Loading the desk…</p>}

      {/* Vet queue */}
      <section className="rounded-lg border bg-card">
        <div className="border-b px-5 py-3">
          <h2 className="text-base font-semibold text-foreground">
            Veterinarian applications <span className="text-muted-foreground font-normal">({vetQueue.length})</span>
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[840px]">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground border-b bg-muted/40">
                <th className="py-2.5 px-4 font-medium">Practice</th>
                <th className="py-2.5 px-3 font-medium">Contact</th>
                <th className="py-2.5 px-3 font-medium">Track</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium">Stage</th>
                <th className="py-2.5 px-3 font-medium">Licenses verified</th>
                <th className="py-2.5 px-3 font-medium">Credential</th>
                <th className="py-2.5 px-4 font-medium">Applied</th>
              </tr>
            </thead>
            <tbody>
              {vetQueue.map((row) => (
                <tr
                  key={row.application.id}
                  onClick={() => openVet(row.application.id)}
                  className={`border-b last:border-0 cursor-pointer hover:bg-accent/50 ${
                    selectedVetId === row.application.id ? 'bg-accent/60' : ''
                  }`}
                >
                  <td className="py-2.5 px-4 font-medium text-foreground">{row.application.practice_name}</td>
                  <td className="py-2.5 px-3">
                    {row.application.contact_name}
                    <span className="block text-xs text-muted-foreground">{row.application.email}</span>
                  </td>
                  <td className="py-2.5 px-3">
                    {row.application.partner_type === 'telemedicine' ? 'Telemedicine' : 'Referral'}
                  </td>
                  <td className="py-2.5 px-3">{row.application.status}</td>
                  <td className="py-2.5 px-3">{TRACK_STAGE_LABELS[row.stage]}</td>
                  <td className="py-2.5 px-3">
                    {row.verifiedLicenseCount} / {row.licenseCount}
                  </td>
                  <td className="py-2.5 px-3">{row.veterinarian?.credential_status || 'No roster record'}</td>
                  <td className="py-2.5 px-4">{fmtDate(row.application.created_at)}</td>
                </tr>
              ))}
              {vetQueue.length === 0 && !loading && (
                <tr>
                  <td colSpan={8} className="py-6 px-4 text-center text-muted-foreground">
                    No veterinarian applications for this tenant yet. Applications arrive from the public
                    veterinarian partners page.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selectedVetId && (
        <VetDetailPanel detail={detail} busy={busy} onAction={vetAction} />
      )}

      {/* Pharmacy — the one fulfillment partner */}
      <section className="rounded-lg border bg-card">
        <div className="border-b px-5 py-3">
          <h2 className="text-base font-semibold text-foreground">Pharmacy fulfillment partner</h2>
          <p className="text-sm text-muted-foreground">
            One national partner under a single agreement. The partner&apos;s profile carries the §1.7 packet;
            public pharmacy applications below are intake leads, not a pipeline.
          </p>
        </div>
        <div className="p-5 space-y-6">
          {partners.length === 0 && !loading && (
            <p className="text-sm text-muted-foreground">
              No fulfillment partner profile has been provisioned for this tenant yet. The profile is created
              when the partner&apos;s portal account is set up under the agreement — the packet is administered
              here once it exists.
            </p>
          )}
          {partners.map((entry) => (
            <PartnerPanel key={entry.profile.id} entry={entry} busy={busy} onAction={partnerAction} />
          ))}

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">
              Pharmacy intake applications <span className="text-muted-foreground font-normal">({pharmQueue.length})</span>
            </h3>
            {pharmQueue.length === 0 ? (
              <p className="text-sm text-muted-foreground">No pharmacy intake applications for this tenant.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[720px]">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground border-b">
                      <th className="py-2 pr-4 font-medium">Pharmacy</th>
                      <th className="py-2 pr-4 font-medium">Pharmacist</th>
                      <th className="py-2 pr-4 font-medium">Model</th>
                      <th className="py-2 pr-4 font-medium">Status</th>
                      <th className="py-2 pr-4 font-medium">Partner profile</th>
                      <th className="py-2 font-medium">Submitted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pharmQueue.map((row) => (
                      <tr key={row.application.id} className="border-b last:border-0">
                        <td className="py-2 pr-4 font-medium text-foreground">{row.application.pharmacy_name}</td>
                        <td className="py-2 pr-4">{row.application.pharmacist_name}</td>
                        <td className="py-2 pr-4">{row.application.partner_type}</td>
                        <td className="py-2 pr-4">{row.application.status}</td>
                        <td className="py-2 pr-4">{row.profile ? 'Provisioned' : 'Not provisioned'}</td>
                        <td className="py-2">{fmtDate(row.application.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function VetDetailPanel({
  detail,
  busy,
  onAction,
}: {
  detail: VetDetail | null;
  busy: string | null;
  onAction: (action: string, body?: Record<string, unknown>) => Promise<void>;
}) {
  const [licenseForm, setLicenseForm] = useState({ state_code: '', license_number: '', issued_at: '', expires_at: '' });
  const [malpracticeForm, setMalpracticeForm] = useState({ malpractice_policy_number: '', malpractice_expires_at: '' });

  useEffect(() => {
    if (detail?.veterinarian) {
      setMalpracticeForm({
        malpractice_policy_number: detail.veterinarian.malpractice_policy_number || '',
        malpractice_expires_at: detail.veterinarian.malpractice_expires_at || '',
      });
    }
  }, [detail?.veterinarian?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!detail) {
    return (
      <section className="rounded-lg border bg-card p-5">
        <p className="text-sm text-muted-foreground">Loading the application…</p>
      </section>
    );
  }

  const app = detail.application;
  const vet = detail.veterinarian;
  const isTelemed = app.partner_type === 'telemedicine';

  return (
    <section className="rounded-lg border bg-card p-5 space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-base font-semibold text-foreground">
          {app.practice_name} — {app.contact_name}
        </h2>
        <span className="text-sm text-muted-foreground">Stage: {TRACK_STAGE_LABELS[detail.stage]}</span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Email" value={app.email} />
        <Fact label="Phone" value={app.phone} />
        <Fact label="Location" value={[app.city, app.state, app.zip].filter(Boolean).join(', ') || '—'} />
        <Fact label="Service area (ZIPs)" value={app.zip_codes_served} />
        <Fact label="License on application" value={app.license_number} />
        <Fact label="License state" value={app.license_state} />
        <Fact label="Application status" value={app.status} />
        <Fact
          label="Portal account"
          value={detail.portalUser ? `${detail.portalUser.roleType} — linked` : 'Not provisioned yet'}
        />
      </div>
      {app.notes && (
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Intake notes:</span> {app.notes}
        </p>
      )}

      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-foreground">
          Virtual-care attestation (vet's own statement, 2026-10-16 model)
        </h3>
        {app.vcpr_attestations?.length ? (
          <>
            <ul className="space-y-0.5 text-sm text-foreground">
              {app.vcpr_attestations.map((a) => (
                <li key={a.state}>
                  {a.state} —{' '}
                  {a.virtual_care_permitted
                    ? 'VCPR by virtual care attested PERMITTED'
                    : 'in-person exam required first (NOT permitted)'}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              Attested by {app.vcpr_attested_by_name || '—'} on{' '}
              {app.vcpr_attested_at ? fmtDate(app.vcpr_attested_at) : '—'}
              {app.vcpr_attestation_version
                ? ` · statement version ${app.vcpr_attestation_version}`
                : ''}
              . Copied onto the roster record at creation; consult routing reads the
              roster copy. state_vcpr_rules is reference only.
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            No attestation on file — this application predates attestation at onboarding
            (or was recorded during a migration window). Collect the attestation before
            activating the vet for telemedicine routing.
          </p>
        )}
      </div>

      {(detail.wizardSteps && Object.keys(detail.wizardSteps).length > 0) ||
      (detail.documents && detail.documents.length > 0) ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground">Wizard packet & documents</h3>
          {Object.entries(detail.wizardSteps ?? {}).map(([n, payload]) => (
            <p key={n} className="text-sm text-foreground">
              <span className="font-medium">Step {n}: </span>
              <span className="text-muted-foreground">
                {Object.entries(payload as Record<string, unknown>)
                  .filter(([, v]) => v !== '' && v != null)
                  .map(([k, v]) => `${k}: ${typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v)}`)
                  .join(' · ') || 'no data'}
              </span>
            </p>
          ))}
          {(detail.documents ?? []).map((d: any) => (
            <p key={d.id} className="text-sm text-foreground">
              Document · step {d.step} · {d.docType} · {d.filename}{' '}
              {d.downloadUrl ? (
                <a className="underline underline-offset-2" href={d.downloadUrl} target="_blank" rel="noreferrer">
                  Open (link expires in 15 min)
                </a>
              ) : null}
            </p>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {app.status === 'new' && (
          <button className={btnCls} disabled={busy !== null} onClick={() => onAction('begin_review')}>
            Begin review
          </button>
        )}
        {isTelemed && app.status === 'in_review' && (
          <button className={btnCls} disabled={busy !== null} onClick={() => onAction('begin_credentialing')}>
            Begin credentialing
          </button>
        )}
        {!isTelemed && app.status !== 'approved' && app.status !== 'rejected' && (
          <button className={btnCls} disabled={busy !== null} onClick={() => onAction('approve_application')}>
            Approve referral partner
          </button>
        )}
        {app.status !== 'approved' && app.status !== 'rejected' && (
          <button className={btnCls} disabled={busy !== null} onClick={() => onAction('reject_application')}>
            Reject application
          </button>
        )}
        {isTelemed && !vet && app.status !== 'rejected' && (
          <button className={btnCls} disabled={busy !== null} onClick={() => onAction('create_veterinarian')}>
            Create roster record
          </button>
        )}
      </div>

      {vet && (
        <div className="space-y-4 border-t pt-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Fact label="Roster name" value={vet.display_name || `${vet.first_name} ${vet.last_name}`} />
            <Fact label="Credential" value={vet.credential_status} />
            <Fact label="Credential verified" value={fmtDate(vet.credential_verified_at)} />
            <Fact label="Roster status" value={vet.status} />
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">
              Licenses (§1.4 — verification is a recorded manual attestation)
            </h3>
            {detail.licenses.length === 0 ? (
              <p className="text-sm text-muted-foreground">No license rows yet. Add the first license below.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[640px]">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground border-b">
                      <th className="py-2 pr-4 font-medium">State</th>
                      <th className="py-2 pr-4 font-medium">License</th>
                      <th className="py-2 pr-4 font-medium">Status</th>
                      <th className="py-2 pr-4 font-medium">Verified</th>
                      <th className="py-2 pr-4 font-medium">Expires</th>
                      <th className="py-2 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.licenses.map((l) => (
                      <tr key={l.id} className="border-b last:border-0">
                        <td className="py-2 pr-4">{l.state_code}</td>
                        <td className="py-2 pr-4">{l.license_number}</td>
                        <td className="py-2 pr-4">{l.license_status}</td>
                        <td className="py-2 pr-4">{l.verified_at ? fmtDate(l.verified_at) : 'Not verified'}</td>
                        <td className="py-2 pr-4">{fmtDate(l.expires_at)}</td>
                        <td className="py-2">
                          {!l.verified_at && (
                            <button
                              className={btnCls}
                              disabled={busy !== null}
                              onClick={() => onAction('verify_license', { license_id: l.id })}
                            >
                              Verify
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-4">
              <input
                className={inputCls}
                placeholder="State (TN)"
                maxLength={2}
                value={licenseForm.state_code}
                onChange={(e) => setLicenseForm((f) => ({ ...f, state_code: e.target.value }))}
              />
              <input
                className={inputCls}
                placeholder="License number"
                value={licenseForm.license_number}
                onChange={(e) => setLicenseForm((f) => ({ ...f, license_number: e.target.value }))}
              />
              <input
                type="date"
                className={inputCls}
                aria-label="Issued"
                value={licenseForm.issued_at}
                onChange={(e) => setLicenseForm((f) => ({ ...f, issued_at: e.target.value }))}
              />
              <input
                type="date"
                className={inputCls}
                aria-label="Expires"
                value={licenseForm.expires_at}
                onChange={(e) => setLicenseForm((f) => ({ ...f, expires_at: e.target.value }))}
              />
            </div>
            <button
              className={btnCls}
              disabled={busy !== null}
              onClick={() => onAction('add_license', licenseForm)}
            >
              Add license (starts PENDING)
            </button>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">Malpractice insurance on file (§12.2 record)</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                className={inputCls}
                placeholder="Policy number"
                value={malpracticeForm.malpractice_policy_number}
                onChange={(e) => setMalpracticeForm((f) => ({ ...f, malpractice_policy_number: e.target.value }))}
              />
              <input
                type="date"
                className={inputCls}
                aria-label="Malpractice expires"
                value={malpracticeForm.malpractice_expires_at}
                onChange={(e) => setMalpracticeForm((f) => ({ ...f, malpractice_expires_at: e.target.value }))}
              />
              <button
                className={btnCls}
                disabled={busy !== null}
                onClick={() => onAction('set_malpractice', malpracticeForm)}
              >
                Record malpractice
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {vet.credential_status === 'PENDING' && (
              <button className={btnCls} disabled={busy !== null} onClick={() => onAction('verify_credential')}>
                Verify credential (needs a verified license)
              </button>
            )}
            {vet.credential_status !== 'REJECTED' && (
              <button className={btnCls} disabled={busy !== null} onClick={() => onAction('reject_credential')}>
                Reject credential
              </button>
            )}
            {vet.credential_status === 'VERIFIED' && vet.status !== 'active' && (
              <button
                className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
                disabled={busy !== null}
                onClick={() => onAction('activate')}
              >
                Activate veterinarian
              </button>
            )}
          </div>
        </div>
      )}

      <div className="space-y-2 border-t pt-4">
        <h3 className="text-sm font-semibold text-foreground">Audit trail</h3>
        <AuditList audit={detail.audit} />
      </div>
    </section>
  );
}

function PartnerPanel({
  entry,
  busy,
  onAction,
}: {
  entry: PartnerEntry;
  busy: string | null;
  onAction: (profileId: string, action: string, body: Record<string, unknown>) => Promise<void>;
}) {
  const p = entry.profile;
  const [licenseForm, setLicenseForm] = useState({
    license_number: p.license_number || '',
    license_state: p.license_state || '',
    license_expires_at: p.license_expires_at || '',
  });
  const [packetForm, setPacketForm] = useState({
    dea_number: p.dea_number || '',
    dea_expires_at: p.dea_expires_at || '',
    vet_vipps_accredited: p.vet_vipps_accredited,
    vet_vipps_expires_at: p.vet_vipps_expires_at || '',
    insurance_provider: p.insurance_provider || '',
    insurance_policy_number: p.insurance_policy_number || '',
    insurance_expires_at: p.insurance_expires_at || '',
    w9_on_file: p.w9_on_file,
  });
  const setP = (k: keyof typeof packetForm) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setPacketForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  return (
    <div className="space-y-4 border rounded-lg p-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Partner" value={p.pharmacy_name || 'Fulfillment partner'} />
        <Fact label="Portal account" value={entry.portalEmail} />
        <Fact label="Profile status" value={p.status} />
        <Fact label="Packet complete" value={entry.packetComplete ? 'Yes — all five items on file' : 'No'} />
        <Fact label="State license" value={p.license_number} />
        <Fact label="License state" value={p.license_state} />
        <Fact label="License expires" value={fmtDate(p.license_expires_at)} />
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">Packet on file (§1.7)</h3>
        <PacketList packet={entry.packet} />
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">State license</h3>
        <div className="grid gap-3 sm:grid-cols-4">
          <input
            className={inputCls}
            placeholder="License number"
            value={licenseForm.license_number}
            onChange={(e) => setLicenseForm((f) => ({ ...f, license_number: e.target.value }))}
          />
          <input
            className={inputCls}
            placeholder="State (TN)"
            maxLength={2}
            value={licenseForm.license_state}
            onChange={(e) => setLicenseForm((f) => ({ ...f, license_state: e.target.value }))}
          />
          <input
            type="date"
            className={inputCls}
            aria-label="License expires"
            value={licenseForm.license_expires_at}
            onChange={(e) => setLicenseForm((f) => ({ ...f, license_expires_at: e.target.value }))}
          />
          <button
            className={btnCls}
            disabled={busy !== null}
            onClick={() => onAction(p.id, 'set_license', licenseForm)}
          >
            Record license
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">Packet (DEA · Vet-VIPPS · insurance · W-9)</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-muted-foreground">DEA registration number</span>
            <input className={inputCls} value={packetForm.dea_number} onChange={setP('dea_number')} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-muted-foreground">DEA expires</span>
            <input type="date" className={inputCls} value={packetForm.dea_expires_at} onChange={setP('dea_expires_at')} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-muted-foreground">Insurance provider</span>
            <input className={inputCls} value={packetForm.insurance_provider} onChange={setP('insurance_provider')} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-muted-foreground">Insurance policy number</span>
            <input className={inputCls} value={packetForm.insurance_policy_number} onChange={setP('insurance_policy_number')} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-muted-foreground">Insurance expires</span>
            <input type="date" className={inputCls} value={packetForm.insurance_expires_at} onChange={setP('insurance_expires_at')} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-muted-foreground">Vet-VIPPS expires</span>
            <input type="date" className={inputCls} value={packetForm.vet_vipps_expires_at} onChange={setP('vet_vipps_expires_at')} />
          </label>
        </div>
        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" checked={packetForm.vet_vipps_accredited} onChange={setP('vet_vipps_accredited')} />
            Vet-VIPPS accredited
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" checked={packetForm.w9_on_file} onChange={setP('w9_on_file')} />
            W-9 on file
          </label>
        </div>
        <button
          className={btnCls}
          disabled={busy !== null}
          onClick={() => onAction(p.id, 'update_packet', packetForm)}
        >
          Save packet
        </button>
      </div>

      <div className="space-y-2 border-t pt-3">
        <h3 className="text-sm font-semibold text-foreground">Audit trail</h3>
        <AuditList audit={entry.audit} />
      </div>
    </div>
  );
}
