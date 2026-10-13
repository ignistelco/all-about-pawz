'use client';

import { useEffect, useState } from 'react';
import { useAppStore } from '@/lib/store';

type GroomerAppointment = {
  id: string;
  appointment_number: string;
  starts_at: string;
  ends_at: string | null;
  status: string;
  deposit_amount: number | null;
  total: number | null;
  amount_paid: number | null;
  customer_notes: string | null;
  customer_id: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  email: string | null;
};

export default function GroomerSchedulePage() {
  const { currentUser } = useAppStore();
  const [appointments, setAppointments] = useState<GroomerAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    const userId = (currentUser as any)?.id;
    if (!userId) {
      setLoading(false);
      return;
    }
    fetch(`/api/groomer/appointments?user_id=${encodeURIComponent(userId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => {
        if (!isMounted) return;
        setAppointments(d.appointments || []);
      })
      .catch((e) => {
        if (!isMounted) return;
        setError(e.message || 'Failed to load schedule');
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });
    return () => { isMounted = false; };
  }, [currentUser]);

  const fmtDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    } catch { return iso; }
  };
  const fmtTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    } catch { return ''; }
  };

  if (loading) return <div className="p-8"><p className="text-muted-foreground">Loading your schedule…</p></div>;
  if (error) return <div className="p-8"><p className="text-red-600">Couldn&apos;t load your schedule: {error}</p></div>;

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My Schedule</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Appointments assigned to you. {appointments.length} upcoming.
        </p>
      </d

...[truncated 2213 chars]