'use client';

import React, { useEffect, useState } from 'react';
import { useAppStore } from '@/lib/store';
import { FullCalendarView } from '@/components/pawz/FullCalendarView';
import { fetchEnrichedAppointments, type MappedAppointment } from '@/lib/appointments-map';

// Admin Calendar — REAL appointments from the enriched CRM API, mapped
// through the same shared transformation as the Appointments page.
// (This page previously fed FullCalendarView from the zustand store,
// which is seeded with the legacy RICH_APPOINTMENTS_DATA demo dataset —
// the calendar showed fabricated appointments and never fetched.)
export default function CalendarPage() {
  const setActiveModal = useAppStore((s) => s.setActiveModal);
  const [appointments, setAppointments] = useState<MappedAppointment[]>([]);

  useEffect(() => {
    let mounted = true;
    fetchEnrichedAppointments()
      .then((rows) => { if (mounted) setAppointments(rows); })
      .catch(() => {});
    return () => { mounted = false; };
  }, []);

  return (
    <div className="p-6">
      <FullCalendarView
        appointments={appointments}
        onSelectAppointment={() => { window.location.href = '/admin/appointments'; }}
        onAddAppointment={() => setActiveModal('appointment')}
      />
    </div>
  );
}
