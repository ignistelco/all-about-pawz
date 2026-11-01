'use client';

import React, { useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import { AppointmentItem } from '@/lib/types';
import { 
  Calendar as CalendarIcon, 
  Clock, 
  ChevronLeft, 
  ChevronRight, 
  Plus, 
  Filter,
  Scissors
} from 'lucide-react';

interface FullCalendarViewProps {
  appointments: AppointmentItem[];
  onSelectAppointment: (appointment: AppointmentItem) => void;
  onAddAppointment: (dateStr?: string) => void;
  onDateChange?: (dateStr: string) => void;
  // Audit §1.4.2d — drag/resize persistence. The parent owns the call to
  // the reschedule action; it resolves true when the new slot was saved
  // (the calendar keeps the move) and false when it was not (the calendar
  // reverts the event to its real slot). Without this prop the calendar
  // is NOT editable — the footer never promises a drag that does nothing.
  onRescheduleAppointment?: (
    appointment: AppointmentItem,
    newStartIso: string,
    newEndIso: string | null,
  ) => Promise<boolean>;
}

export const FullCalendarView: React.FC<FullCalendarViewProps> = ({
  appointments,
  onSelectAppointment,
  onAddAppointment,
  onDateChange,
  onRescheduleAppointment,
}) => {
  const [calendarView, setCalendarView] = useState<'dayGridMonth' | 'timeGridWeek' | 'timeGridDay'>('timeGridWeek');
  const [groomerFilter, setGroomerFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const calendarRef = React.useRef<FullCalendar | null>(null);
  const [currentTitle, setCurrentTitle] = useState('');

  // Map appointment items to FullCalendar event format — from the REAL
  // ISO timestamps (startsAt/endsAt from crm_appointments). The old code
  // concatenated the locale display date ("10/20/2026") with a parsed
  // display time and fell back to '2025-05-16', producing invalid event
  // dates for every real appointment.
  const groomerOptions = Array.from(new Set(appointments.map((a) => a.staffName).filter((x): x is string => !!x))).sort();
  const statusOptions = Array.from(new Set(appointments.map((a) => a.status).filter(Boolean))).sort();
  const calendarEvents = appointments
    .filter((a) => {
      const matchGroomer = groomerFilter === 'All' || a.staffName === groomerFilter;
      const matchStatus = statusFilter === 'All' || a.status === statusFilter;
      return matchGroomer && matchStatus && !!a.startsAt;
    })
    .map((appt) => {
      const startIso = appt.startsAt as string;
      const endIso = (appt as any).endsAt
        || new Date(new Date(startIso).getTime() + 2 * 60 * 60 * 1000).toISOString();

      // Status color matching Design Spec
      let bg = '#4f46e5'; // indigo
      let border = '#4338ca';
      let textColor = '#ffffff';

      if (appt.status === 'Checked In') {
        bg = '#f59e0b'; // amber
        border = '#d97706';
      } else if (appt.status === 'In Progress') {
        bg = '#8b5cf6'; // purple
        border = '#7c3aed';
      } else if (appt.status === 'Completed') {
        bg = '#10b981'; // emerald
        border = '#059669';
      } else if (appt.status === 'Confirmed') {
        bg = '#059669'; // teal/emerald
        border = '#047857';
      } else if (appt.status === 'Canceled') {
        bg = '#f43f5e'; // rose
        border = '#e11d48';
      } else if (appt.status === 'Scheduled') {
        bg = '#007c7d'; // brand teal
        border = '#00585a';
      }

      return {
        id: appt.id,
        title: `${appt.petName} (${appt.serviceName})`,
        start: startIso,
        end: endIso,
        backgroundColor: bg,
        borderColor: border,
        textColor: textColor,
        extendedProps: {
          raw: appt,
        },
      };
    });

  const handleEventClick = (info: any) => {
    const rawAppt = info.event.extendedProps?.raw;
    if (rawAppt) {
      onSelectAppointment(rawAppt);
    }
  };

  const handleDateSelect = (selectInfo: any) => {
    onAddAppointment(selectInfo.startStr);
  };

  // Drag (move) and resize both land on the same reschedule action with
  // the event's new start/end. A failed save reverts the event so the
  // calendar never displays a slot the database doesn't hold.
  const handleEventDropOrResize = async (info: any) => {
    const rawAppt = info.event.extendedProps?.raw as AppointmentItem | undefined;
    if (!rawAppt || !onRescheduleAppointment || !info.event.start) {
      info.revert();
      return;
    }
    const ok = await onRescheduleAppointment(
      rawAppt,
      info.event.start.toISOString(),
      info.event.end ? info.event.end.toISOString() : null,
    );
    if (!ok) info.revert();
  };

  const handlePrev = () => {
    const api = calendarRef.current?.getApi();
    if (api) {
      api.prev();
      setCurrentTitle(api.view.title);
      if (onDateChange) onDateChange(api.getDate().toISOString().split('T')[0]);
    }
  };

  const handleNext = () => {
    const api = calendarRef.current?.getApi();
    if (api) {
      api.next();
      setCurrentTitle(api.view.title);
      if (onDateChange) onDateChange(api.getDate().toISOString().split('T')[0]);
    }
  };

  const handleToday = () => {
    const api = calendarRef.current?.getApi();
    if (api) {
      api.today();
      setCurrentTitle(api.view.title);
      if (onDateChange) onDateChange(api.getDate().toISOString().split('T')[0]);
    }
  };

  const handleChangeView = (viewName: 'dayGridMonth' | 'timeGridWeek' | 'timeGridDay') => {
    setCalendarView(viewName);
    const api = calendarRef.current?.getApi();
    if (api) {
      api.changeView(viewName);
      setCurrentTitle(api.view.title);
    }
  };

  return (
    <div className="bg-card rounded-2xl border border-border shadow-2xs p-5 space-y-4 font-sans">
      {/* Calendar Navigation & Filters Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-4">
        {/* Left: Date Controls */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleToday}
            className="px-3 py-1.5 rounded-xl border border-border bg-card hover:bg-muted/40 text-[13px] font-semibold text-foreground shadow-2xs transition cursor-pointer"
          >
            Today
          </button>

          <div className="flex items-center border border-border rounded-xl overflow-hidden shadow-2xs">
            <button
              type="button"
              onClick={handlePrev}
              className="p-1.5 hover:bg-muted/40 text-muted-foreground border-r border-border cursor-pointer"
              title="Previous"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="p-1.5 hover:bg-muted/40 text-muted-foreground cursor-pointer"
              title="Next"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <h3 className="text-base font-semibold text-foreground ml-1 tracking-tight">
            {currentTitle}
          </h3>
        </div>

        {/* Right: Groomer filter, Status filter & View Switcher */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Groomer Filter */}
          <select
            value={groomerFilter}
            onChange={(e) => setGroomerFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-border bg-card text-[13px] font-medium text-foreground focus:outline-none focus:border-primary shadow-2xs cursor-pointer"
          >
            <option value="All">All Groomers</option>
            {groomerOptions.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-border bg-card text-[13px] font-medium text-foreground focus:outline-none focus:border-primary shadow-2xs cursor-pointer"
          >
            <option value="All">All Statuses</option>
            {statusOptions.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>

          {/* View Mode Buttons */}
          <div className="flex items-center bg-muted/40 p-0.5 rounded-xl border border-border shadow-2xs">
            <button
              type="button"
              onClick={() => handleChangeView('dayGridMonth')}
              className={`px-3 py-1 text-[13px] font-semibold rounded-lg transition cursor-pointer ${
                calendarView === 'dayGridMonth'
                  ? 'bg-card text-primary shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => handleChangeView('timeGridWeek')}
              className={`px-3 py-1 text-[13px] font-semibold rounded-lg transition cursor-pointer ${
                calendarView === 'timeGridWeek'
                  ? 'bg-card text-primary shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Week
            </button>
            <button
              type="button"
              onClick={() => handleChangeView('timeGridDay')}
              className={`px-3 py-1 text-[13px] font-semibold rounded-lg transition cursor-pointer ${
                calendarView === 'timeGridDay'
                  ? 'bg-card text-primary shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Day
            </button>
          </div>

          <button
            type="button"
            onClick={() => onAddAppointment()}
            className="px-3 py-1.5 bg-primary hover:bg-primary/90 text-white rounded-xl text-[13px] font-semibold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Book Slot</span>
          </button>
        </div>
      </div>

      {/* FullCalendar React Container */}
      <div className="fullcalendar-custom-wrapper">
        <FullCalendar
          ref={calendarRef}
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          initialView="timeGridWeek"
          headerToolbar={false}
          events={calendarEvents}
          editable={!!onRescheduleAppointment}
          eventDrop={handleEventDropOrResize}
          eventResize={handleEventDropOrResize}
          selectable={true}
          selectMirror={true}
          dayMaxEvents={true}
          weekends={true}
          slotMinTime="07:00:00"
          slotMaxTime="20:00:00"
          slotDuration="00:30:00"
          allDaySlot={false}
          datesSet={(arg) => setCurrentTitle(arg.view.title)}
          eventClick={handleEventClick}
          select={handleDateSelect}
          height={680}
          eventClassNames="cursor-pointer hover:opacity-90 font-medium text-[13px] rounded-lg shadow-xs p-1"
        />
      </div>

      {/* Mini Legend Footer */}
      <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-4 flex-wrap">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-primary/50" />
            <span>Scheduled</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-success" />
            <span>Confirmed</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-warning/100" />
            <span>Checked In</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-primary" />
            <span>In Progress</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-primary" />
            <span>Completed</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-destructive/50" />
            <span>Canceled</span>
          </span>
        </div>
        <div className="text-muted-foreground/70 font-medium">
          {onRescheduleAppointment
            ? 'Drag & drop to reschedule or click any slot to book'
            : 'Click an appointment to open it or click any slot to book'}
        </div>
      </div>
    </div>
  );
};
