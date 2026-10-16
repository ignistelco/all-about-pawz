'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Award, BookOpen, Camera, FileText, GraduationCap, Loader2, Plus, Save, TrendingUp, User, X,
} from 'lucide-react';
import Link from 'next/link';
import { useAppStore } from '@/lib/store';
import { ClockWidget } from '@/components/pawz/employee/ClockWidget';
import { PortalThemeSetting } from '@/components/pawz/settings/PortalThemeSetting';
import { OpenInClassroom } from '@/components/learn/open-in-classroom';

// ============================================================================
// HR & Profile — the employee's own HR surface, all real:
//   profile + edit (phone / bio)  GET + PATCH /api/employee/hr
//   profile photo (§6.4.1)       POST + DELETE /api/employee/hr (staff-photos)
//   service specialties (§6.4.3)  edited with the profile, same PATCH
//   documents (SA-134)            crm_staff_documents
//   training records              crm_staff_training_records (certificates)
//   training & resources (§6.5,   /api/employee/training → lms enrollments
//     SA-137 View Training)       + published catalog, launch to course
//   performance (SA-135)          this month's appointments, hours, and
//                                 commission from the real ledgers
//   time clock (SA-132/133)       ClockWidget → crm_staff_time_clock_entries
//   incident reports (SA-138)     /api/employee/incidents (crm_staff_incident_reports)
//   appearance                    the shared PortalThemeSetting (GET/PUT
//                                 /api/account/theme — the user's band +
//                                 sidebar color, keyed to their account)
// Pay, role, and identity are manager-set and read-only here.
// ============================================================================

interface HrData {
  profile: {
    name: string | null; email: string | null; phone: string | null;
    bio: string | null; role: string | null; isGroomer: boolean; hireDate: string | null;
    imageUrl: string | null; serviceSpecialties: string[];
  } | null;
  documents: { id: string; name: string | null; type: string | null; status: string | null; uploadedAt: string | null; expiresAt: string | null; url: string | null }[];
  training: { id: string; name: string | null; status: string | null; completedAt: string | null; expiresAt: string | null; certificateUri: string | null }[];
  performance: {
    completedThisMonth: number; appointmentsThisMonth: number; inServiceNow: number;
    hoursThisMonth: number; commissionPending: number; commissionPaid: number;
  };
}

interface TrainingCourse {
  id: string; title: string; code: string | null; slug: string; description: string | null;
  courseType: string; difficultyLevel: string; totalEstimatedHours: number | null;
  coverImageUrl: string | null; category: string | null;
}

interface TrainingData {
  staff: { id: string; name: string | null } | null;
  enrollments: {
    id: string; status: string; progressPercentage: number;
    enrolledAt: string | null; completedAt: string | null; course: TrainingCourse;
    launchUrl?: string;
  }[];
  catalog: (TrainingCourse & { enrolled: boolean; launchUrl?: string })[];
}

interface IncidentRow {
  id: string; severity: string; description: string; action_taken: string | null;
  appointment_number: string | null; pet_name: string | null; created_at: string;
}

interface MyAppointment { id: string; appointment_number: string | null; starts_at: string; pet_names: string | null }

const TZ = 'America/Chicago';
const fmtDay = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' }) : '—';
const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const money = (n: number) => `$${n.toFixed(2)}`;

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary';

export default function EmployeeHrPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;

  const [data, setData] = useState<HrData | null>(null);
  const [training, setTraining] = useState<TrainingData | null>(null);
  const [trainingErr, setTrainingErr] = useState(false);
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [myAppointments, setMyAppointments] = useState<MyAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [phone, setPhone] = useState('');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  const [specialties, setSpecialties] = useState<string[]>([]);
  const [specInput, setSpecInput] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [docBusy, setDocBusy] = useState(false);
  const [docErr, setDocErr] = useState<string | null>(null);
  const [docType, setDocType] = useState('certification');
  const docInputRef = useRef<HTMLInputElement | null>(null);

  const [severity, setSeverity] = useState('low');
  const [description, setDescription] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const [incidentAppt, setIncidentAppt] = useState('');
  const [filing, setFiling] = useState(false);
  const [incidentMsg, setIncidentMsg] = useState<string | null>(null);
  const [incidentErr, setIncidentErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const [hrRes, incRes, apptRes] = await Promise.all([
        fetch(`/api/employee/hr?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' }),
        fetch(`/api/employee/incidents?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' }),
        fetch(`/api/employee/appointments?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' }),
      ]);
      const hr = await hrRes.json().catch(() => ({}));
      if (!hrRes.ok) throw new Error(hr.error || 'Failed to load HR profile');
      setData(hr);
      setPhone(hr.profile?.phone || '');
      setBio(hr.profile?.bio || '');
      setSpecialties(Array.isArray(hr.profile?.serviceSpecialties) ? hr.profile.serviceSpecialties : []);
      const inc = await incRes.json().catch(() => ({}));
      if (incRes.ok) setIncidents(Array.isArray(inc.incidents) ? inc.incidents : []);
      const appts = await apptRes.json().catch(() => ({}));
      if (apptRes.ok) setMyAppointments(Array.isArray(appts.appointments) ? appts.appointments : []);
      try {
        const tRes = await fetch(`/api/employee/training?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
        const t = await tRes.json().catch(() => ({}));
        if (tRes.ok) {
          setTraining(t as TrainingData);
          setTrainingErr(false);
        } else {
          setTrainingErr(true);
        }
      } catch {
        setTrainingErr(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load HR profile');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const saveProfile = async () => {
    if (!userId) return;
    setSaving(true);
    setSaveMsg(null);
    setSaveErr(null);
    try {
      const res = await fetch('/api/employee/hr', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, phone: phone.trim(), bio: bio.trim(), service_specialties: specialties }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save profile');
      setSaveMsg('Profile saved.');
      await load();
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : 'Could not save profile');
    } finally {
      setSaving(false);
    }
  };

  const uploadPhoto = async (file: File | null) => {
    if (!userId || !file) return;
    setPhotoBusy(true);
    setPhotoErr(null);
    try {
      const form = new FormData();
      form.set('user_id', userId);
      form.set('file', file);
      const res = await fetch('/api/employee/hr', { method: 'POST', body: form });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not upload photo');
      await load();
    } catch (e) {
      setPhotoErr(e instanceof Error ? e.message : 'Could not upload photo');
    } finally {
      setPhotoBusy(false);
    }
  };

  const uploadDocument = async (file: File | null) => {
    if (!userId || !file) return;
    setDocBusy(true);
    setDocErr(null);
    try {
      const form = new FormData();
      form.set('user_id', userId);
      form.set('kind', 'document');
      form.set('document_type', docType);
      form.set('file', file);
      const res = await fetch('/api/employee/hr', { method: 'POST', body: form });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not upload document');
      await load();
    } catch (e) {
      setDocErr(e instanceof Error ? e.message : 'Could not upload document');
    } finally {
      setDocBusy(false);
    }
  };

  const removeDocument = async (documentId: string) => {
    if (!userId) return;
    setDocBusy(true);
    setDocErr(null);
    try {
      const res = await fetch(`/api/employee/hr?user_id=${encodeURIComponent(userId)}&document_id=${encodeURIComponent(documentId)}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not remove document');
      await load();
    } catch (e) {
      setDocErr(e instanceof Error ? e.message : 'Could not remove document');
    } finally {
      setDocBusy(false);
    }
  };

  const removePhoto = async () => {
    if (!userId) return;
    setPhotoBusy(true);
    setPhotoErr(null);
    try {
      const res = await fetch(`/api/employee/hr?user_id=${encodeURIComponent(userId)}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not remove photo');
      await load();
    } catch (e) {
      setPhotoErr(e instanceof Error ? e.message : 'Could not remove photo');
    } finally {
      setPhotoBusy(false);
    }
  };

  const addSpecialty = () => {
    const v = specInput.trim();
    if (!v) return;
    if (specialties.some((s) => s.toLowerCase() === v.toLowerCase())) { setSpecInput(''); return; }
    if (specialties.length >= 20) return;
    setSpecialties([...specialties, v]);
    setSpecInput('');
  };

  const fileIncident = async () => {
    if (!userId || !description.trim()) return;
    setFiling(true);
    setIncidentMsg(null);
    setIncidentErr(null);
    try {
      const res = await fetch('/api/employee/incidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          severity,
          description: description.trim(),
          action_taken: actionTaken.trim() || undefined,
          appointment_id: incidentAppt || undefined,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not file report');
      setDescription('');
      setActionTaken('');
      setIncidentAppt('');
      setSeverity('low');
      setIncidentMsg('Report filed — management can see it on your record.');
      const incRes = await fetch(`/api/employee/incidents?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const inc = await incRes.json().catch(() => ({}));
      if (incRes.ok) setIncidents(Array.isArray(inc.incidents) ? inc.incidents : []);
    } catch (e) {
      setIncidentErr(e instanceof Error ? e.message : 'Could not file report');
    } finally {
      setFiling(false);
    }
  };

  const perf = data?.performance;

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">HR &amp; Profile</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Your documents, training, performance, and profile — pulled from your real staff record.
        </p>
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading your HR profile…
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button onClick={load} className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer">
            Retry
          </button>
        </div>
      ) : !data?.profile ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center text-[13px] text-muted-foreground">
          No staff profile is linked to your login yet. Ask a manager to link your employee profile — your documents, training, and performance live there.
        </div>
      ) : (
        <>
          <div className="grid lg:grid-cols-2 gap-6 items-start">
            <div className="bg-card border border-border rounded-xl shadow-card p-5 space-y-4">
              <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                <User className="size-4 text-muted-foreground" /> My profile
              </h2>
              <div className="flex items-center gap-4">
                {data.profile.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={data.profile.imageUrl} alt={data.profile.name || 'Profile photo'} className="size-16 rounded-full object-cover border border-border" />
                ) : (
                  <div className="size-16 rounded-full border border-border bg-muted flex items-center justify-center text-lg font-semibold text-muted-foreground">
                    {(data.profile.name || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
                  </div>
                )}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => photoInputRef.current?.click()}
                      disabled={photoBusy}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-[12px] font-semibold text-foreground hover:bg-muted disabled:opacity-60 cursor-pointer"
                    >
                      {photoBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
                      {data.profile.imageUrl ? 'Change photo' : 'Upload photo'}
                    </button>
                    {data.profile.imageUrl && (
                      <button
                        onClick={removePhoto}
                        disabled={photoBusy}
                        className="text-[12px] font-semibold text-muted-foreground hover:text-destructive disabled:opacity-60 cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">Your profile photo, shown on your staff profile.</p>
                  {photoErr && <p className="text-[12px] text-destructive">{photoErr}</p>}
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/gif,image/webp,image/heic"
                    className="hidden"
                    onChange={(e) => { uploadPhoto(e.target.files?.[0] || null); e.target.value = ''; }}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-[13px]">
                <div>
                  <p className="text-[11px] text-muted-foreground">Name</p>
                  <p className="font-medium text-foreground">{data.profile.name || '—'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">Role</p>
                  <p className="font-medium text-foreground">{data.profile.role || '—'}{data.profile.isGroomer ? ' · Groomer' : ''}</p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">Email</p>
                  <p className="font-medium text-foreground break-all">{data.profile.email || '—'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">Hired</p>
                  <p className="font-medium text-foreground">{fmtDay(data.profile.hireDate)}</p>
                </div>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Phone</label>
                  <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} placeholder="Your phone number" />
                </div>
                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Bio</label>
                  <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} maxLength={1000} className={inputCls} placeholder="A line or two customers and teammates see about you" />
                </div>
                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Service specialties</label>
                  {specialties.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {specialties.map((s) => (
                        <span key={s} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[12px] font-medium text-foreground">
                          {s}
                          <button
                            onClick={() => setSpecialties(specialties.filter((x) => x !== s))}
                            className="text-muted-foreground hover:text-destructive cursor-pointer"
                            aria-label={`Remove ${s}`}
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <input
                      value={specInput}
                      onChange={(e) => setSpecInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSpecialty(); } }}
                      maxLength={60}
                      className={inputCls}
                      placeholder="e.g. Doodle cuts, anxious dogs, cat grooming"
                    />
                    <button
                      onClick={addSpecialty}
                      disabled={!specInput.trim()}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-border text-[12px] font-semibold text-foreground hover:bg-muted disabled:opacity-60 cursor-pointer shrink-0"
                    >
                      <Plus className="size-3.5" /> Add
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1.5">The services you specialize in — saved with your profile.</p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={saveProfile}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />} Save profile
                  </button>
                  {saveMsg && <span className="text-[12px] text-success">{saveMsg}</span>}
                  {saveErr && <span className="text-[12px] text-destructive">{saveErr}</span>}
                </div>
                <p className="text-[11px] text-muted-foreground">Pay, role, and email are set by management — ask a manager to change those.</p>
              </div>
            </div>

            <div className="space-y-6">
              <div className="bg-card border border-border rounded-xl shadow-card p-5">
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-3">Time clock</h2>
                <ClockWidget userId={userId} />
              </div>

              <div className="bg-card border border-border rounded-xl shadow-card p-5">
                <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground mb-3">
                  <TrendingUp className="size-4 text-muted-foreground" /> Performance — this month
                </h2>
                <div className="grid grid-cols-3 gap-4 text-[13px]">
                  <div>
                    <p className="text-[11px] text-muted-foreground">Completed</p>
                    <p className="text-lg font-semibold tabular-nums text-foreground">{perf?.completedThisMonth ?? 0}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">Appointments</p>
                    <p className="text-lg font-semibold tabular-nums text-foreground">{perf?.appointmentsThisMonth ?? 0}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">Hours clocked</p>
                    <p className="text-lg font-semibold tabular-nums text-foreground">{(perf?.hoursThisMonth ?? 0).toFixed(1)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">Commission pending</p>
                    <p className="text-lg font-semibold tabular-nums text-foreground">{money(perf?.commissionPending ?? 0)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">Commission paid</p>
                    <p className="text-lg font-semibold tabular-nums text-foreground">{money(perf?.commissionPaid ?? 0)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">In service now</p>
                    <p className="text-lg font-semibold tabular-nums text-foreground">{perf?.inServiceNow ?? 0}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-6 items-start">
            <div className="bg-card border border-border rounded-xl shadow-card p-5">
              <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground mb-3">
                <FileText className="size-4 text-muted-foreground" /> My documents
              </h2>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <select value={docType} onChange={(e) => setDocType(e.target.value)} className="rounded-md border px-2 py-1.5 text-[12px]">
                  <option value="certification">Certification</option>
                  <option value="offer_letter">Offer letter</option>
                  <option value="handbook_acknowledgement">Handbook acknowledgement</option>
                  <option value="identification">Identification</option>
                  <option value="other">Other</option>
                </select>
                <button type="button" disabled={docBusy} onClick={() => docInputRef.current?.click()} className="rounded-md border px-3 py-1.5 text-[12px] font-medium hover:bg-muted disabled:opacity-50">
                  {docBusy ? 'Uploading…' : 'Upload document'}
                </button>
                <input ref={docInputRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.doc,.docx,.txt" className="hidden" onChange={(e) => { uploadDocument(e.target.files?.[0] || null); e.target.value = ''; }} />
                {docErr && <span className="text-[12px] text-red-600">{docErr}</span>}
              </div>
              {data.documents.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">No documents on your file yet. Upload certifications and acknowledgements here; management can add offer letters and other records to the same file.</p>
              ) : (
                <div className="divide-y divide-border">
                  {data.documents.map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-foreground truncate">{d.name || d.type || 'Document'}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {d.type || 'Document'}{d.status ? ` · ${d.status}` : ''} · {fmtDay(d.uploadedAt)}
                          {d.expiresAt ? ` · expires ${fmtDay(d.expiresAt)}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {d.url && (
                          <a href={d.url} target="_blank" rel="noreferrer" className="text-[12px] font-semibold text-primary hover:text-primary/80">
                            Open
                          </a>
                        )}
                        <button type="button" disabled={docBusy} onClick={() => removeDocument(d.id)} className="text-[12px] font-medium text-muted-foreground hover:text-red-600 disabled:opacity-50">
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-card border border-border rounded-xl shadow-card p-5">
              <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground mb-3">
                <GraduationCap className="size-4 text-muted-foreground" /> Training &amp; certifications
              </h2>
              {data.training.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">No training records yet. Completed courses and certifications will appear here with their expiry dates.</p>
              ) : (
                <div className="divide-y divide-border">
                  {data.training.map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-foreground truncate">{t.name || 'Training'}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {t.status || ''}{t.completedAt ? ` · completed ${fmtDay(t.completedAt)}` : ''}
                          {t.expiresAt ? ` · expires ${fmtDay(t.expiresAt)}` : ''}
                        </p>
                      </div>
                      {t.certificateUri && /^https?:\/\//.test(t.certificateUri) ? (
                        <a href={t.certificateUri} target="_blank" rel="noreferrer" className="text-[12px] font-semibold text-primary hover:text-primary/80 shrink-0">
                          Certificate
                        </a>
                      ) : (
                        <Award className="size-4 text-muted-foreground shrink-0" />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="bg-card border border-border rounded-xl shadow-card p-5">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground mb-1">
              <BookOpen className="size-4 text-muted-foreground" /> Training &amp; Resources
            </h2>
            <p className="text-[12px] text-muted-foreground mb-3">
              Your mandated and enrolled training. The classroom canvas is one surface for
              every audience — Launch opens it with your courses in it. Courses are assigned
              by management — your completions are recorded under Training &amp; certifications above.
            </p>
            {trainingErr ? (
              <p className="text-[13px] text-muted-foreground">Couldn&apos;t load your courses right now — try again in a moment.</p>
            ) : (
              <>
                {!training || training.enrollments.length === 0 ? (
                  <p className="text-[13px] text-muted-foreground">No courses on your list yet. When management assigns you training, it will appear here with your progress.</p>
                ) : (
                  <div className="divide-y divide-border">
                    {training.enrollments.map((e) => (
                      <div key={e.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium text-foreground truncate">{e.course.title}</p>
                          <p className="text-[11px] text-muted-foreground">
                            <span className="capitalize">{e.status}</span>
                            {e.course.category ? ` · ${e.course.category}` : ''}
                            {e.course.totalEstimatedHours ? ` · ${e.course.totalEstimatedHours}h` : ''}
                            {e.completedAt ? ` · completed ${fmtDay(e.completedAt)}` : e.enrolledAt ? ` · enrolled ${fmtDay(e.enrolledAt)}` : ''}
                          </p>
                          <div className="mt-1.5 h-1.5 w-full max-w-xs rounded-full bg-muted">
                            <div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, e.progressPercentage))}%` }} />
                          </div>
                        </div>
                        <span className="text-[12px] tabular-nums text-muted-foreground shrink-0">{Math.round(e.progressPercentage)}%</span>
                        <button
                          type="button"
                          className="text-[12px] font-semibold text-primary hover:text-primary/80 shrink-0"
                          onClick={async () => {
                            // Record the launch in the training register, then
                            // open the canvas at this course. The canvas opens
                            // either way — a failed record never traps the
                            // learner — and the register row is what the
                            // Training & certifications list above reads.
                            try {
                              await fetch('/api/employee/training', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ user_id: userId, course_id: e.course.id, action: 'launch' }),
                              });
                            } catch { /* canvas still opens */ }
                            window.open(e.launchUrl || `/customer/learn?course=${encodeURIComponent(e.course.id)}`, '_blank', 'noreferrer');
                            load();
                          }}
                        >
                          Launch
                        </button>
                        <OpenInClassroom
                          courseUuid={e.course.id}
                          label="Classroom"
                          className="text-[12px] font-semibold text-primary hover:text-primary/80 shrink-0 disabled:opacity-50"
                        />
                      </div>
                    ))}
                  </div>
                )}
                {training && training.catalog.some((c) => !c.enrolled) && (
                  <div className="border-t border-border mt-3 pt-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">Resources — course catalog</p>
                    <div className="divide-y divide-border">
                      {training.catalog.filter((c) => !c.enrolled).map((c) => (
                        <div key={c.id} className="py-2 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-foreground truncate">{c.title}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {c.category || c.courseType || 'Course'}
                              {c.totalEstimatedHours ? ` · ${c.totalEstimatedHours}h` : ''}
                              {c.difficultyLevel ? ` · ${c.difficultyLevel}` : ''}
                            </p>
                          </div>
                          <a href={c.launchUrl || `/customer/learn?course=${encodeURIComponent(c.id)}`} target="_blank" rel="noreferrer" className="text-[12px] font-semibold text-primary hover:text-primary/80 shrink-0">
                            View
                          </a>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="bg-card border border-border rounded-xl shadow-card p-5 space-y-4">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
              <AlertTriangle className="size-4 text-muted-foreground" /> File an incident report
            </h2>
            <div className="grid md:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Severity</label>
                <select value={severity} onChange={(e) => setSeverity(e.target.value)} className={inputCls}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Appointment (optional)</label>
                <select value={incidentAppt} onChange={(e) => setIncidentAppt(e.target.value)} className={inputCls}>
                  <option value="">Not tied to an appointment</option>
                  {myAppointments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.appointment_number || 'Appointment'} — {a.pet_names || 'Pet'} ({fmtDay(a.starts_at)})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">What happened</label>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={4000} className={inputCls} placeholder="Describe the incident plainly — pet injuries, equipment failures, safety issues." />
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Action taken (optional)</label>
              <input value={actionTaken} onChange={(e) => setActionTaken(e.target.value)} maxLength={2000} className={inputCls} placeholder="What you did right away" />
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={fileIncident}
                disabled={filing || !description.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
              >
                {filing ? <Loader2 className="size-3.5 animate-spin" /> : <AlertTriangle className="size-3.5" />} File report
              </button>
              {incidentMsg && <span className="text-[12px] text-success">{incidentMsg}</span>}
              {incidentErr && <span className="text-[12px] text-destructive">{incidentErr}</span>}
            </div>
            {incidents.length > 0 && (
              <div className="border-t border-border pt-3 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">My reports</p>
                {incidents.map((i) => (
                  <div key={i.id} className="text-[13px]">
                    <p className="text-foreground">
                      <span className="font-semibold capitalize">{i.severity}</span>
                      {i.pet_name ? ` · ${i.pet_name}` : ''}
                      {i.appointment_number ? ` · ${i.appointment_number}` : ''}
                      <span className="text-muted-foreground"> · {fmtWhen(i.created_at)}</span>
                    </p>
                    <p className="text-muted-foreground whitespace-pre-wrap">{i.description}</p>
                    {i.action_taken && <p className="text-muted-foreground">Action taken: {i.action_taken}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="bg-card border border-border rounded-xl shadow-card p-5">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground mb-2">
              <FileText className="size-4 text-muted-foreground" /> Shop policies
            </h2>
            <p className="text-[13px] text-muted-foreground">
              The published policies that govern this shop, and your own acceptance record.{' '}
              <Link href="/employee/policies" className="font-semibold text-primary hover:text-primary/80">
                Read the policies →
              </Link>
            </p>
          </div>
        </>
      )}

      {/* Appearance — per-account, so it renders whether or not a staff
          profile is linked yet: the shared portal theme setting. */}
      <PortalThemeSetting />
    </div>
  );
}
