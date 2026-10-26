'use client';

import React, { useState, useRef } from 'react';
import { AppointmentItem, AppointmentStatus } from '@/lib/types';
import { useAppStore } from '@/lib/store';
// Admin quick-action hooks — real API mutations (no toasts pretending to work)
import {
  useCheckInAppointment,
  useStartAppointmentService,
  useCompleteAppointment,
  useHoldAppointment,
  useMarkNoShow,
  useCancelAppointment,
  useConfirmAppointment,
  useRescheduleAppointment,
  useSendAppointmentReminder,
  useDuplicateAppointment,
  useAddToWaitlist,
  useFollowUpAppointment,
  useLogCall,
  useCreateInvoiceAction,
  useAddInventory,
  useSendMagicLink,
} from '@/hooks/admin/useActions';
import { fetchEnrichedAppointments } from '@/lib/appointments-map';
import { NeedsAttentionPanel } from './NeedsAttentionPanel';
import { FullCalendarView } from './FullCalendarView';
import { KanbanView } from './KanbanView';
import { HourlyTimelineView } from './HourlyTimelineView';
import { AppointmentActionMenu } from './AppointmentActionMenu';
import { StatusLegendModal } from './StatusLegendModal';
import { AppointmentTaskModals, AppointmentActionType } from './AppointmentTaskModals';
import { QuickActionsModal, UnifiedQuickActionType } from './QuickActionsModal';
import {
  PageHeader,
  PageTabs,
  PageToolbar,
  FilterSelect,
  ViewSwitcher,
} from './_shared/PageHeader';
import { TablePagination, useTablePagination } from './_shared/TablePagination';
import { sortByDateTime, type SortDirection } from './_shared/sortByDateTime';
import { cn } from '@/lib/utils';
import { 
  Calendar as CalendarIcon, 
  Search, 
  Filter, 
  Plus, 
  RotateCw, 
  List, 
  LayoutGrid, 
  Columns,
  Clock,
  Download, 
  MoreHorizontal,
  Info,
  CheckCircle2,
  Zap,
  X
} from 'lucide-react';

interface AppointmentsViewProps {
  appointments?: AppointmentItem[];
  onAddAppointment?: () => void;
  onUpdateStatus?: (id: string, newStatus: AppointmentItem['status']) => void;
}

type HorizonTab = 
  | 'All Appointments' 
  | 'Today' 
  | 'Tomorrow' 
  | 'This Week' 
  | 'Next 7 Days' 
  | 'This Month' 
  | 'Waitlist' 
  | 'Past' 
  | 'Canceled';

type ViewMode = 'list' | 'kanban' | 'timeline' | 'calendar' | 'grid';

// Booking outcome options (1.16)
const BOOKING_OUTCOMES = [
  { value: 'booked', label: 'Booked' },
  { value: 'pending', label: 'Pending' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'lost', label: 'Lost' },
  { value: 'no_response', label: 'No Response' },
] as const;

// OutcomeCell: shows booking outcome badge + dropdown to change it.
// When outcome is 'lost', shows a second dropdown for lost reason (1.17).
function OutcomeCell({
  appt,
  onUpdate,
}: {
  appt: AppointmentItem;
  onUpdate: (id: string, outcome: string, lostReasonId?: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [lostReasons, setLostReasons] = useState<{ id: string; name: string }[]>([]);
  const [showLostReason, setShowLostReason] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Load lost reasons when outcome is 'lost' OR when the picker opens the
  // lost-reason step (first-time Lost picks need the list before the
  // outcome value changes — keying only on bookingOutcome left the picker
  // stuck on "Loading reasons…").
  React.useEffect(() => {
    if ((appt.bookingOutcome === 'lost' || showLostReason) && lostReasons.length === 0) {
      fetch('/api/admin/crm/lost-reasons')
        .then((r) => r.json())
        .then((d) => {
          const rows = d?.data || d?.lost_reasons || [];
          setLostReasons(rows.map((x: any) => ({ id: x.id, name: x.name })));
        })
        .catch(() => {});
    }
  }, [appt.bookingOutcome, showLostReason]);

  // Close on outside click
  React.useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const outcomeLabel = BOOKING_OUTCOMES.find((o) => o.value === appt.bookingOutcome)?.label;
  const outcomeColor =
    appt.bookingOutcome === 'booked' ? 'bg-success/10 text-success' :
    appt.bookingOutcome === 'lost' ? 'bg-destructive/10 text-destructive' :
    appt.bookingOutcome === 'cancelled' ? 'bg-destructive/5 text-destructive' :
    appt.bookingOutcome === 'pending' ? 'bg-warning/10 text-warning' :
    'bg-muted text-muted-foreground';

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={`inline-flex items-center px-1.5 py-0.5 border border-border text-[9px] font-semibold uppercase tracking-wider cursor-pointer hover:opacity-80 ${outcomeColor}`}
        title="Click to set booking outcome"
      >
        {outcomeLabel || '— Set —'}
      </button>
      {open && (
        <div className="absolute z-50 mt-1 bg-card border border-border shadow-lg min-w-[140px]">
          {BOOKING_OUTCOMES.map((o) => (
            <button
              key={o.value}
              onClick={() => {
                if (o.value === 'lost') {
                  setShowLostReason(true);
                } else {
                  onUpdate(appt.id, o.value, null);
                  setOpen(false);
                }
              }}
              className={`block w-full text-left px-3 py-2 text-[12px] hover:bg-accent ${appt.bookingOutcome === o.value ? 'font-bold' : ''}`}
            >
              {o.label}
            </button>
          ))}
          {showLostReason && (
            <div className="border-t border-border">
              <div className="px-3 py-1 text-[10px] uppercase text-muted-foreground font-semibold">Lost reason</div>
              {lostReasons.map((r) => (
                <button
                  key={r.id}
                  onClick={() => {
                    onUpdate(appt.id, 'lost', r.id);
                    setOpen(false);
                    setShowLostReason(false);
                  }}
                  className="block w-full text-left px-3 py-2 text-[12px] hover:bg-accent"
                >
                  {r.name}
                </button>
              ))}
              {lostReasons.length === 0 && (
                <div className="px-3 py-2 text-[11px] text-muted-foreground">Loading reasons…</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const AppointmentsView: React.FC<AppointmentsViewProps> = ({
  appointments: initialPropAppointments,
  onAddAppointment: propOnAddAppointment,
  onUpdateStatus: propOnUpdateStatus,
}) => {
  const nextIdRef = useRef(1000);

  // State for appointments — REAL data only. The list loads from the
  // enriched admin API; an empty result is an honest empty list (the old
  // RICH_APPOINTMENTS_DATA fake dataset fallback is gone).
  // Always start empty and fill from the API — the prop list comes from
  // the zustand store, which is still seeded with the legacy demo dataset;
  // painting it would flash fabricated appointments before the fetch lands.
  void initialPropAppointments;
  const [appointmentsList, setAppointmentsList] = useState<AppointmentItem[]>([]);
  const setActiveModal = useAppStore((s) => s.setActiveModal);

  const loadAppointments = React.useCallback(async () => {
    try {
      // Shared mapping (lib/appointments-map) — the admin Calendar page
      // renders the exact same transformation of the exact same API rows.
      const mapped = await fetchEnrichedAppointments();
      setAppointmentsList(mapped as AppointmentItem[]);
    } catch (err) {
      console.log('Failed to load appointments:', err);
    }
  }, []);

  React.useEffect(() => {
    loadAppointments();
  }, [loadAppointments]);

  // ── Waitlist tab (B.1.4.1.7) — REAL crm_waitlist rows ────────────────
  // The tab used to filter appointmentsList for a 'Waitlisted' UI status
  // that no real appointment can ever carry, so it was empty forever.
  // It now reads the actual queue (GET /api/admin/crm/waitlist) and its
  // row actions hit the waitlist API: convert books a real appointment,
  // remove flips the row to 'cancelled', contact uses the real phone /
  // customer record on the row.
  interface WaitlistRow {
    id: string;
    customer_id: string;
    customer_name: string | null;
    customer_email: string | null;
    customer_phone: string | null;
    pet_name: string | null;
    pet_breed: string | null;
    service_name: string | null;
    location_name: string | null;
    groomer_name: string | null;
    priority: number;
    status: string;
    notes: string | null;
    requested_start_at: string | null;
    created_at: string;
  }
  const [waitlistRows, setWaitlistRows] = useState<WaitlistRow[]>( []);
  const loadWaitlist = React.useCallback(async () => {
    try {
      const res = await fetch('/api/admin/crm/waitlist');
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      const rows = data?.waitlist || data?.data || [];
      if (Array.isArray(rows)) setWaitlistRows(rows as WaitlistRow[]);
    } catch (err) {
      console.log('Failed to load waitlist:', err);
    }
  }, []);
  React.useEffect(() => { loadWaitlist(); }, [loadWaitlist]);

  const removeFromWaitlist = async (row: WaitlistRow) => {
    try {
      const res = await fetch(`/api/admin/crm/waitlist/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d?.error) { showToast(d?.error || 'Could not remove that waitlist entry — nothing changed.'); return; }
      setWaitlistRows((prev) => prev.filter((r) => r.id !== row.id));
      showToast(`${row.customer_name || 'Customer'} removed from the waitlist.`);
    } catch (e: any) {
      showToast(e?.message || 'Could not remove that waitlist entry — nothing changed.');
    }
  };

  const convertWaitlistRow = async (row: WaitlistRow) => {
    let startsAt: string | null = row.requested_start_at;
    if (!startsAt) {
      const picked = typeof window !== 'undefined'
        ? window.prompt(`No requested time on this waitlist entry. Enter an appointment date for ${row.customer_name || 'the customer'} (YYYY-MM-DD):`)
        : null;
      if (!picked || !/^\d{4}-\d{2}-\d{2}$/.test(picked.trim())) {
        if (picked !== null) showToast('Enter a date as YYYY-MM-DD to book this waitlist entry.');
        return;
      }
      startsAt = new Date(`${picked.trim()}T14:00:00`).toISOString();
    }
    try {
      const res = await fetch(`/api/admin/crm/waitlist/${row.id}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ starts_at: startsAt }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d?.error) { showToast(d?.error || 'The waitlist booking could not be saved — nothing was booked.'); return; }
      setWaitlistRows((prev) => prev.filter((r) => r.id !== row.id));
      loadAppointments();
      showToast(`Booked ${row.customer_name || 'customer'} from the waitlist${row.pet_name ? ` for ${row.pet_name}` : ''}.`);
    } catch (e: any) {
      showToast(e?.message || 'The waitlist booking could not be saved — nothing was booked.');
    }
  };

  const contactWaitlistRow = (row: WaitlistRow) => {
    if (row.customer_phone) { window.location.href = `tel:${row.customer_phone}`; return; }
    if (row.customer_id) { window.location.href = `/admin/customers?customer_id=${row.customer_id}`; return; }
    showToast('No phone or customer record on this waitlist entry.');
  };

  // Book Next Visit (customer profile) lands here with ?action=new —
  // open the real booking modal once.
  const bookNewHandledRef = useRef(false);
  React.useEffect(() => {
    if (bookNewHandledRef.current) return;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'new') {
      bookNewHandledRef.current = true;
      if (propOnAddAppointment) propOnAddAppointment();
      else setActiveModal('appointment');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Global search lands here with ?appointment_id=<id> — open that
  // appointment's detail once the list has loaded.
  const apptDeepLinkHandledRef = useRef(false);
  React.useEffect(() => {
    if (apptDeepLinkHandledRef.current) return;
    if (typeof window === 'undefined') return;
    const param = new URLSearchParams(window.location.search).get('appointment_id');
    if (!param || appointmentsList.length === 0) return;
    const appt = appointmentsList.find((a) => a.id === param);
    if (appt) {
      apptDeepLinkHandledRef.current = true;
      setActiveTaskAppointment(appt);
      setActiveTaskAction('view-details');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointmentsList]);

  // Navigation Horizon Tabs matching designs
  const [activeTab, setActiveTab] = useState<HorizonTab>('All Appointments');
  
  // View mode switcher: List vs Kanban vs Timeline vs Calendar vs Grid
  const [viewMode, setViewMode] = useState<ViewMode>('list');

  const handleTabChange = (tab: HorizonTab) => {
    setActiveTab(tab);
  };

  const handleViewModeChange = (mode: ViewMode) => {
    setViewMode(mode);
  };

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [locationFilter, setLocationFilter] = useState('All Locations');
  const [groomerFilter, setGroomerFilter] = useState('All Groomers');
  const [serviceFilter, setServiceFilter] = useState('All Services');
  const [statusFilter, setStatusFilter] = useState('All Statuses');
  // Sort control for the LIST tables. The designed element names one
  // field — 'Date & Time' — so direction is the control's only variable.
  // Default 'asc' reproduces the API's starts_at ASC order exactly.
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  // Active row dropdown state
  const [activeActionMenuId, setActiveActionMenuId] = useState<string | null>(null);

  // Modals & Tasks
  const [showStatusLegend, setShowStatusLegend] = useState(false);
  const [activeTaskAction, setActiveTaskAction] = useState<AppointmentActionType | null>(null);
  const [activeTaskAppointment, setActiveTaskAppointment] = useState<AppointmentItem | null>(null);
  const [isGlobalQuickActionsOpen, setIsGlobalQuickActionsOpen] = useState(false);
  const [selectedAppointmentForQuickActions, setSelectedAppointmentForQuickActions] = useState<AppointmentItem | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Groomer assignment — fetch active groomers from crm_staff for the
  // assignment dropdown. Non-fatal: the appointments list works without it.
  const [groomerList, setGroomerList] = useState<Array<{ id: string; displayName: string }>>([]);
  React.useEffect(() => {
    let isMounted = true;
    fetch('/api/admin/crm/staff?is_groomer=true&limit=100')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!isMounted) return;
        const raw = data?.data || data?.staff || [];
        if (Array.isArray(raw)) {
          setGroomerList(raw.map((s: any) => ({ id: String(s.id), displayName: s.displayName || s.display_name || '—' })));
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, []);

  // Assign (or unassign) a groomer to an appointment. PATCHes
  // assigned_groomer_id on the CRM appointment row.
  const assignGroomer = async (appointmentId: string, groomerId: string | null) => {
    setAppointmentsList((prev) =>
      prev.map((a) => (a.id === appointmentId ? { ...a, assignedGroomerId: groomerId } : a))
    );
    try {
      const res = await fetch(`/api/admin/crm/appointments/${appointmentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assigned_groomer_id: groomerId }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d?.error) {
        console.error('Groomer assignment failed:', d?.error || res.status);
        setToastMessage('Groomer assignment failed — please try again.');
      } else {
        const g = groomerList.find((x) => x.id === groomerId);
        setToastMessage(g ? `Assigned to ${g.displayName}.` : 'Groomer unassigned.');
      }
    } catch (e) {
      console.error('Groomer assignment failed:', e);
    }
  };

  // Real API mutations for appointment actions (TanStack Query).
  // These POST to /api/admin/crm/appointments/actions and invalidate
  // the appointment list queries on success.
  const sendMagicLinkMut = useSendMagicLink();
  const checkInMut = useCheckInAppointment();
  const startServiceMut = useStartAppointmentService();
  const completeMut = useCompleteAppointment();
  const holdMut = useHoldAppointment();
  const noShowMut = useMarkNoShow();
  const cancelMut = useCancelAppointment();
  const confirmMut = useConfirmAppointment();
  const rescheduleMut = useRescheduleAppointment();
  const sendReminderMut = useSendAppointmentReminder();
  const duplicateMut = useDuplicateAppointment();
  const waitlistMut = useAddToWaitlist();
  const followUpMut = useFollowUpAppointment();
  const logCallMut = useLogCall();

  // Call Customer (audit §1.5.2b/§1.24.2) — the call itself is a tel:
  // handoff to the staff member's phone; the CRM's leg is the log
  // (apt_log_call → crm_messages channel 'call' on the customer's
  // communication history). Fire-and-forget: logging never blocks the call.
  const placeCall = (appt: AppointmentItem) => {
    if (!appt.customerPhone) {
      showToast(`No phone number on file for ${appt.customerName || 'this customer'}.`);
      return;
    }
    logCallMut.mutate({ appointment_id: appt.id } as never);
    window.location.href = `tel:${appt.customerPhone}`;
  };
  const createInvoiceMut = useCreateInvoiceAction();
  const addInventoryMut = useAddInventory();

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Calendar drag & drop / resize (audit §1.4.2d) — persists through the
  // SAME reschedule action the menu/modal use (apt_reschedule →
  // appointments/actions case reschedule: updates the slot, writes
  // status history, sends the branded old→new email). Resolves false on
  // failure so FullCalendarView reverts the event to its real slot.
  const handleCalendarReschedule = async (
    appt: AppointmentItem,
    newStartIso: string,
    newEndIso: string | null,
  ): Promise<boolean> => {
    try {
      await rescheduleMut.mutateAsync({
        appointment_id: appt.id,
        new_starts_at: newStartIso,
        new_ends_at: newEndIso,
      } as never);
      showToast(`Appointment for ${appt.petName} moved to ${new Date(newStartIso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
      loadAppointments();
      return true;
    } catch (err: any) {
      showToast(err?.message || `Reschedule failed for ${appt.petName} — the original time was kept.`);
      return false;
    }
  };

  // Local-only status set (optimistic paint). Persistence is the caller's
  // job via exactly ONE mutation — the old code fired updateAppointmentStatus
  // (its own POST) AND a TanStack mutation for the same transition, writing
  // duplicate status-history rows.
  const setLocalStatus = (id: string, status: AppointmentStatus) => {
    setAppointmentsList((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)));
    if (propOnUpdateStatus) propOnUpdateStatus(id, status as any);
  };

  // One real status transition: optimistic local paint + ONE mutation,
  // reverting honestly on failure.
  const runStatusAction = (
    appt: AppointmentItem,
    uiStatus: AppointmentStatus,
    mut: { mutate: (vars: any, opts?: any) => void },
    successMsg: string,
  ) => {
    const prevStatus = appt.status;
    setLocalStatus(appt.id, uiStatus);
    mut.mutate({ appointment_id: appt.id } as never, {
      onSuccess: () => showToast(successMsg),
      onError: (err: any) => {
        setLocalStatus(appt.id, prevStatus);
        showToast(err?.message || `That change could not be saved for ${appt.petName} — nothing changed.`);
      },
    });
  };

  const handleUnifiedQuickAction = (action: UnifiedQuickActionType) => {
    setIsGlobalQuickActionsOpen(false);
    const targetAppt = selectedAppointmentForQuickActions || appointmentsList[0];
    if (!targetAppt) return;

    if (action === 'status-check-in') {
      runStatusAction(targetAppt, 'Checked In', checkInMut, `✓ ${targetAppt.petName} checked in.`);
    } else if (action === 'status-in-service') {
      runStatusAction(targetAppt, 'In Progress', startServiceMut, `⏱ Grooming in progress for ${targetAppt.petName}.`);
    } else if (action === 'status-complete') {
      runStatusAction(targetAppt, 'Completed', completeMut, `🎉 Appointment completed for ${targetAppt.petName}.`);
    } else if (action === 'status-no-show') {
      runStatusAction(targetAppt, 'No Show', noShowMut, `${targetAppt.petName} marked as no-show.`);
    } else if (action === 'status-hold') {
      // No dedicated UI 'Hold' status — the server records hold + history;
      // the local row keeps its current status.
      holdMut.mutate({ appointment_id: targetAppt.id } as never, {
        onSuccess: () => showToast(`Appointment for ${targetAppt.petName} placed on hold.`),
        onError: (err: any) => showToast(err?.message || `Hold could not be saved for ${targetAppt.petName}.`),
      });
    } else if (
      action === 'reschedule' ||
      action === 'duplicate' ||
      action === 'cancel'
    ) {
      if (action === 'duplicate') {
        duplicateMut.mutate({ appointment_id: targetAppt.id } as never, {
          onSuccess: () => { loadAppointments(); showToast(`Duplicated appointment for ${targetAppt.petName}.`); },
          onError: (err: any) => showToast(err?.message || `Duplicate failed for ${targetAppt.petName} — nothing was created.`),
        });
      } else {
        setActiveTaskAppointment(targetAppt);
        setActiveTaskAction(action as AppointmentActionType);
      }
    } else if (action === 'confirm-appointment') {
      runStatusAction(targetAppt, 'Confirmed', confirmMut, `Appointment confirmed for ${targetAppt.petName}.`);
    } else if (action === 'send-reminder') {
      // Real API call — sends the branded reminder email via Resend.
      // The API returns { reminderSent: true } only if the email actually went out.
      sendReminderMut.mutate(
        { appointment_id: targetAppt.id },
        {
          onSuccess: (d: any) => {
            showToast(
              d?.reminderSent
                ? `Reminder email sent to ${targetAppt.customerName}`
                : `Reminder logged — no email on file for ${targetAppt.customerName}`
            );
          },
          onError: () => showToast(`Reminder failed for ${targetAppt.customerName}`),
        }
      );
    } else if (action === 'follow-up') {
      followUpMut.mutate({ appointment_id: targetAppt.id } as never, {
        onSuccess: () => showToast(`Follow-up note recorded for ${targetAppt.customerName || targetAppt.petName}.`),
        onError: (err: any) => showToast(err?.message || `Follow-up could not be recorded for ${targetAppt.petName}.`),
      });
    } else if (action === 'waitlist') {
      if (!targetAppt.customerId) {
        showToast(`Can't add to the waitlist — this appointment isn't linked to a customer record.`);
      } else {
        waitlistMut.mutate(
          { customer_id: targetAppt.customerId, pet_id: targetAppt.petId || null, notes: `Waitlist from appointment ${targetAppt.appointmentNumber || targetAppt.id}` } as never,
          {
            onSuccess: () => showToast(`${targetAppt.customerName || targetAppt.petName} added to the waitlist.`),
            onError: (err: any) => showToast(err?.message || `Waitlist add failed for ${targetAppt.petName}.`),
          },
        );
      }
    } else if (action === 'new-appointment') {
      if (propOnAddAppointment) propOnAddAppointment();
      else setActiveModal('appointment');
    } else if (action === 'take-payment') {
      setActiveTaskAppointment(targetAppt);
      setActiveTaskAction('take-payment');
    } else if (action === 'send-message') {
      setActiveTaskAppointment(targetAppt);
      setActiveTaskAction('send-message');
    } else if (action === 'add-note') {
      setActiveTaskAppointment(targetAppt);
      setActiveTaskAction('add-note');
    } else if (action === 'add-pet') {
      setActiveModal('pet');
    } else if (action === 'call-customer') {
      placeCall(targetAppt);
    } else if (action === 'view-customer') {
      if (targetAppt.customerId) {
        window.location.href = `/admin/customers?customer_id=${targetAppt.customerId}`;
      } else {
        showToast(`This appointment isn't linked to a customer record.`);
      }
    } else if (action === 'create-invoice') {
      // Real finance invoice for THIS appointment's customer + total
      // (fin_create_invoice → acct_ar_invoices), not a generic modal.
      if (!targetAppt.customerId) {
        showToast(`Can't create an invoice — this appointment isn't linked to a customer record.`);
      } else if (!targetAppt.price || targetAppt.price <= 0) {
        showToast(`Can't create an invoice — this appointment has no total on file.`);
      } else {
        createInvoiceMut.mutate(
          {
            customer_id: targetAppt.customerId,
            appointment_id: targetAppt.id,
            line_items: [{ description: `${targetAppt.serviceName || 'Grooming appointment'} — ${targetAppt.petName || ''}`.trim(), quantity: 1, unit_price_cents: Math.round(targetAppt.price * 100) }],
          } as never,
          {
            onSuccess: (d: any) => showToast(`Invoice ${d?.invoiceNumber || ''} created for ${targetAppt.customerName || targetAppt.petName}.`),
            onError: (err: any) => showToast(err?.message || `Invoice could not be created for ${targetAppt.petName} — nothing was issued.`),
          },
        );
      }
    } else if (action === 'issue-refund') {
      showToast('Refunds are issued from the payment record — open Payments and pick the payment to refund.');
    } else if (action === 'send-magic-link') {
      // Same SA the customer profile fires (sys_send_magic_link).
      if (!targetAppt.customerId) {
        showToast(`This appointment isn't linked to a customer record — no link sent.`);
      } else {
        sendMagicLinkMut.mutate(
          { customer_id: targetAppt.customerId, email: targetAppt.customerEmail || '' } as never,
          {
            onSuccess: (d: any) => showToast(
              d?.emailed
                ? `Magic link emailed to ${targetAppt.customerName || 'the customer'}.`
                : 'Magic link created, but the email could not be sent.',
            ),
            onError: (err: any) => showToast(err?.message || 'Failed to send magic link — nothing was sent.'),
          },
        );
      }
    } else if (action === 'update-documents') {
      if (targetAppt.customerId) {
        window.location.href = `/admin/customers?customer_id=${targetAppt.customerId}`;
      } else {
        showToast(`This appointment isn't linked to a customer record.`);
      }
    } else if (action === 'add-custom-action') {
      showToast('Custom quick actions aren\'t configurable yet.');
    } else {
      showToast(`"${action}" isn't wired yet.`);
    }
  };

  const getAvatarBg = (initials?: string) => {
    if (!initials) return 'bg-warning/10 text-warning';
    if (initials === 'KM' || initials === 'AC') return 'text-primary';
    if (initials === 'DJ' || initials === 'BT') return 'text-primary';
    if (initials === 'SP' || initials === 'NH') return 'text-primary';
    if (initials === 'MB' || initials === 'PA') return 'bg-warning/10 text-warning';
    if (initials === 'JC' || initials === 'EM') return 'bg-destructive/10 text-destructive';
    if (initials === 'LW') return 'text-primary';
    if (initials === 'AG') return 'bg-success/10 text-success';
    if (initials === 'TA') return 'text-primary';
    if (initials === 'RG') return 'bg-destructive/10 text-destructive';
    return 'bg-warning/10 text-warning';
  };

  const getCanceledAvatarBg = (initials?: string) => {
    if (!initials) return 'bg-muted/40 text-foreground';
    if (initials === 'PA') return 'bg-warning/10 text-warning';
    if (initials === 'AC') return 'text-primary';
    if (initials === 'BT') return 'text-primary';
    if (initials === 'NH') return 'text-primary';
    if (initials === 'EM') return 'bg-muted text-foreground';
    return 'bg-muted/40 text-foreground';
  };

  const getStaffBadgeBg = (initials?: string) => {
    if (!initials) return 'text-primary';
    if (initials.includes('J') || initials === 'JL') return 'text-primary';
    if (initials.includes('M') || initials === 'MR') return 'text-primary';
    return 'text-primary';
  };

  const getStatusBadgeStyle = (status: AppointmentStatus) => {
    switch (status) {
      case 'Checked In':
        return 'bg-warning/10 text-warning border-warning/20';
      case 'In Progress':
        return 'bg-primary/5 text-primary border-primary/20';
      case 'Confirmed':
        return 'bg-success/10 text-success border-success/20';
      case 'Completed':
        return 'bg-primary/5 text-primary border-primary/20';
      case 'Canceled':
        return 'bg-destructive/5 text-destructive border-destructive/20';
      case 'No Show':
        return 'bg-muted/40 text-foreground border-border';
      case 'Waitlisted':
        return 'bg-warning/5 text-warning border-warning/20';
      case 'Scheduled':
      default:
        return 'bg-primary/5 text-primary border-primary/20';
    }
  };

  const formatDateHeader = (dateStr?: string, tab?: HorizonTab) => {
    void tab;
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  };

  // Filter logic based on active horizon tab — REAL date math against
  // each appointment's starts_at (the old version compared against the
  // fake dataset's hardcoded 2025-05 dates and appt-1xx ids, so real
  // appointments could never appear on these tabs).
  const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const itemDay = (item: AppointmentItem): Date | null => {
    const raw = item.startsAt || item.date;
    if (!raw) return null;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : startOfDay(d);
  };
  const filteredAppointments = appointmentsList.filter((item) => {
    // 1. Tab filter
    const today = startOfDay(new Date());
    const day = itemDay(item);
    if (activeTab === 'Today') {
      if (!day || day.getTime() !== today.getTime()) return false;
    } else if (activeTab === 'Tomorrow') {
      const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
      if (!day || day.getTime() !== tomorrow.getTime()) return false;
    } else if (activeTab === 'Next 7 Days') {
      const end = new Date(today); end.setDate(end.getDate() + 7);
      if (!day || day < today || day >= end) return false;
      if (item.status === 'Completed' || item.status === 'Canceled') return false;
    } else if (activeTab === 'This Week') {
      const weekStart = new Date(today); weekStart.setDate(weekStart.getDate() - weekStart.getDay());
      const weekEnd = new Date(weekStart); weekEnd.setDate(weekEnd.getDate() + 7);
      if (!day || day < weekStart || day >= weekEnd) return false;
      if (item.status === 'Completed' || item.status === 'Canceled' || item.status === 'Waitlisted') return false;
    } else if (activeTab === 'This Month') {
      if (!day || day.getFullYear() !== today.getFullYear() || day.getMonth() !== today.getMonth()) return false;
      if (item.status === 'Canceled') return false;
    } else if (activeTab === 'Waitlist') {
      if (item.status !== 'Waitlisted') return false;
    } else if (activeTab === 'Past') {
      const isPast = item.status === 'Completed' || (day !== null && day < today && item.status !== 'Canceled');
      if (!isPast) return false;
    } else if (activeTab === 'Canceled') {
      if (item.status !== 'Canceled' && item.status !== 'No Show') return false;
    }

    // 2. Search filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchPet = item.petName.toLowerCase().includes(q);
      const matchCustomer = item.customerName?.toLowerCase().includes(q);
      const matchService = item.serviceName.toLowerCase().includes(q);
      const matchGroomer = item.staffName?.toLowerCase().includes(q);
      if (!matchPet && !matchCustomer && !matchService && !matchGroomer) return false;
    }

    // 3. Dropdown filters — applied on EVERY tab (the old code skipped
    //    Waitlist/Canceled entirely) and every comparison is exact against
    //    the real field, so an unassigned / location-less row can no
    //    longer slip through a groomer/location filter it doesn't match.
    if (groomerFilter === 'Unassigned') {
      if ((item as any).assignedGroomerId) return false;
    } else if (groomerFilter !== 'All Groomers' && item.staffName !== groomerFilter) {
      return false;
    }
    if (serviceFilter !== 'All Services') {
      const services = (item.serviceName || '').split(',').map((s) => s.trim());
      if (!services.includes(serviceFilter)) return false;
    }
    if (statusFilter !== 'All Statuses' && item.status !== statusFilter) {
      return false;
    }
    if (locationFilter !== 'All Locations' && item.location !== locationFilter) {
      return false;
    }

    return true;
  });

  // Filter options come from the REAL loaded set (the old hardcoded
  // lists named services/locations that may not exist and missed the
  // ones that do — e.g. real locations are 'All About Pawz – Main
  // Location' and 'Test Annex', real services number 18).
  const locationOptions = React.useMemo(
    () => Array.from(new Set(appointmentsList.map((a) => a.location).filter((x): x is string => !!x))).sort(),
    [appointmentsList],
  );
  const serviceOptions = React.useMemo(
    () => Array.from(new Set(appointmentsList.flatMap((a) => (a.serviceName || '').split(',').map((s) => s.trim()).filter(Boolean)))).sort(),
    [appointmentsList],
  );
  // The Waitlist tab renders the real queue, not appointments — every
  // other view (table/kanban/hourly/calendar/grid) gets the same
  // filtered appointment set so their counts agree by construction.
  const effectiveViewMode: ViewMode = activeTab === 'Waitlist' ? 'list' : viewMode;
  const displayCount = activeTab === 'Waitlist' ? waitlistRows.length : filteredAppointments.length;

  // Sort (list tables only): 'Date & Time' over the filtered set —
  // appointments by starts_at, the Waitlist queue by its preferred
  // (requested) date & time, undated rows last in both directions.
  // Calendar / kanban / timeline / grid keep consuming the unsorted
  // filtered set exactly as before.
  const sortedAppointments = sortByDateTime(filteredAppointments, (a) => a.startsAt || a.date, sortDirection);
  const sortedWaitlistRows = sortByDateTime(waitlistRows, (r) => r.requested_start_at, sortDirection);

  // Real client-side pagination for the LIST tables (calendar / kanban /
  // timeline / grid keep the full filtered set — they are not tables).
  // Paging composes AFTER the tab + search + dropdown filters and the
  // sort above; any of them changing resets to page 1. The Waitlist tab
  // pages its own queue through the same footer.
  const apptPager = useTablePagination(sortedAppointments, {
    resetDeps: [activeTab, searchQuery, groomerFilter, serviceFilter, statusFilter, locationFilter, sortDirection],
  });
  const waitlistPager = useTablePagination(sortedWaitlistRows, {
    resetDeps: [activeTab, sortDirection],
  });
  const listPager = activeTab === 'Waitlist' ? waitlistPager : apptPager;

  const updateAppointmentStatus = async (id: string, newStatus: AppointmentStatus) => {
    // Optimistic UI update
    setAppointmentsList((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status: newStatus } : a))
    );
    if (propOnUpdateStatus) {
      propOnUpdateStatus(id, newStatus as any);
    }

    // P0-7: Persist via the real transition API (was POST /api/bookings
    // with arbitrary status — no state machine, no history).
    // Maps UI Title Case → API action verbs.
    const ACTION_MAP: Record<string, string> = {
      'Checked In': 'check_in',
      'In Progress': 'in_service',
      'Completed': 'complete',
      'No Show': 'no_show',
      'Cancelled': 'cancel',
      'Confirmed': 'confirm',
      'Scheduled': 'confirm',
    };
    const action = ACTION_MAP[newStatus];
    if (!action) {
      // No server verb for this UI status (e.g. 'Waitlisted') — say so
      // instead of silently keeping a local-only change.
      showToast(`"${newStatus}" isn't a status the schedule can save — use Add to Waitlist from the row menu instead.`);
      return;
    }
    try {
      const res = await fetch('/api/admin/crm/appointments/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: `apt_${action}`, payload: { appointment_id: id } }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d?.error) {
        // The server did not take it — resync the list from the server
        // instead of leaving the optimistic paint standing.
        loadAppointments();
        showToast(d?.error || `Status change to "${newStatus}" could not be saved.`);
      }
    } catch (e: any) {
      loadAppointments();
      showToast(e?.message || `Status change to "${newStatus}" could not be saved.`);
    }
  };

  // Booking outcome update (1.16) — PATCH booking_outcome (+ lost_reason_id when lost)
  const updateBookingOutcome = async (id: string, outcome: string, lostReasonId?: string | null) => {
    // Optimistic UI update
    setAppointmentsList((prev) =>
      prev.map((a) => (a.id === id ? { ...a, bookingOutcome: outcome as any, lostReasonId: lostReasonId ?? a.lostReasonId } : a))
    );
    try {
      const body: Record<string, any> = { booking_outcome: outcome };
      if (outcome === 'lost' && lostReasonId) body.lost_reason_id = lostReasonId;
      if (outcome !== 'lost') body.lost_reason_id = null;
      const res = await fetch(`/api/admin/crm/appointments/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d?.error) {
        // Honest failure: revert the optimistic badge from the server and
        // say so — never leave an unsaved outcome on screen.
        loadAppointments();
        showToast(d?.error || 'Booking outcome could not be saved — nothing was changed.');
      }
    } catch (e: any) {
      loadAppointments();
      showToast(e?.message || 'Booking outcome could not be saved — nothing was changed.');
    }
  };

  // Action Menu Dispatcher — every branch performs exactly ONE real
  // server write (or opens the modal that does), with honest toasts.
  const handleActionClick = (actionKey: string, appt: AppointmentItem) => {
    setActiveActionMenuId(null);
    if (actionKey === 'quick-actions') {
      setSelectedAppointmentForQuickActions(appt);
      setIsGlobalQuickActionsOpen(true);
    } else if (actionKey === 'convert-to-customer') {
      // Appointments here are already linked to a crm_customers record —
      // there is nothing to convert; open the real customer record.
      if (appt.customerId) {
        window.location.href = `/admin/customers?customer_id=${appt.customerId}`;
      } else {
        showToast(`This appointment isn't linked to a customer record yet.`);
      }
    } else if (actionKey === 'call-customer') {
      placeCall(appt);
    } else if (actionKey === 'issue-refund') {
      // A.3.17 pattern: refunds issue from the payment record (SA-29,
      // commerce_refunds + GL) — route to Payments, never fake one here.
      window.location.href = '/admin/payments';
    } else if (actionKey === 'add-inventory') {
      // SA-30 restock path: a real erp_inventory_movements row via the
      // commerce actions route (com_add_inventory), keyed by a real SKU.
      const sku = window.prompt('Product ID or SKU code to restock:');
      if (!sku) return;
      const qtyRaw = window.prompt(`Quantity to add for ${sku}:`, '1');
      const qty = Number(qtyRaw);
      if (!qtyRaw || !Number.isFinite(qty) || qty <= 0) { showToast('Enter a positive quantity to restock.'); return; }
      addInventoryMut.mutate(
        { sku_id: sku, quantity: qty, reason: `appointment_${appt.appointmentNumber || appt.id}` } as never,
        {
          onSuccess: () => showToast(`Restocked ${qty} × ${sku} — inventory movement recorded.`),
          onError: (err: any) => showToast(err?.message || `Restock for ${sku} could not be recorded — nothing was added.`),
        },
      );
    } else if (actionKey === 'check-in') {
      runStatusAction(appt, 'Checked In', checkInMut, `✓ ${appt.petName} checked in successfully!`);
    } else if (actionKey === 'mark-in-progress') {
      runStatusAction(appt, 'In Progress', startServiceMut, `⏱ Grooming marked in progress for ${appt.petName}.`);
    } else if (actionKey === 'mark-complete') {
      runStatusAction(appt, 'Completed', completeMut, `🎉 Appointment completed for ${appt.petName}! Ready for pickup.`);
    } else if (actionKey === 'confirm') {
      runStatusAction(appt, 'Confirmed', confirmMut, `Appointment confirmed for ${appt.petName}.`);
    } else if (actionKey === 'hold') {
      holdMut.mutate({ appointment_id: appt.id } as never, {
        onSuccess: () => showToast(`Appointment for ${appt.petName} placed on hold.`),
        onError: (err: any) => showToast(err?.message || `Hold could not be saved for ${appt.petName}.`),
      });
    } else if (actionKey === 'send-reminder') {
      sendReminderMut.mutate({ appointment_id: appt.id } as never, {
        onSuccess: (d: any) => showToast(
          d?.reminderSent
            ? `Reminder email sent to ${appt.customerName}`
            : `Reminder logged — no email on file for ${appt.customerName}`,
        ),
        onError: (err: any) => showToast(err?.message || `Reminder failed for ${appt.customerName}.`),
      });
    } else if (actionKey === 'view-customer') {
      if (appt.customerId) {
        window.location.href = `/admin/customers?customer_id=${appt.customerId}`;
      } else {
        showToast(`This appointment isn't linked to a customer record.`);
      }
    } else if (actionKey === 'create-invoice') {
      if (!appt.customerId) {
        showToast(`Can't create an invoice — this appointment isn't linked to a customer record.`);
      } else if (!appt.price || appt.price <= 0) {
        showToast(`Can't create an invoice — this appointment has no total on file.`);
      } else {
        createInvoiceMut.mutate(
          {
            customer_id: appt.customerId,
            appointment_id: appt.id,
            line_items: [{ description: `${appt.serviceName || 'Grooming appointment'} — ${appt.petName || ''}`.trim(), quantity: 1, unit_price_cents: Math.round(appt.price * 100) }],
          } as never,
          {
            onSuccess: (d: any) => showToast(`Invoice ${d?.invoiceNumber || ''} created for ${appt.customerName || appt.petName}.`),
            onError: (err: any) => showToast(err?.message || `Invoice could not be created for ${appt.petName} — nothing was issued.`),
          },
        );
      }
    } else if (actionKey === 'duplicate') {
      // Real API call. No fabricated local row — the list refetches and
      // shows the server's actual clone.
      duplicateMut.mutate({ appointment_id: appt.id } as never, {
        onSuccess: () => { loadAppointments(); showToast(`Duplicated appointment for ${appt.petName}.`); },
        onError: (err: any) => showToast(err?.message || `Duplicate failed for ${appt.petName} — nothing was created.`),
      });
    } else if (actionKey === 'add-waitlist') {
      if (!appt.customerId) {
        showToast(`Can't add to the waitlist — this appointment isn't linked to a customer record.`);
        return;
      }
      waitlistMut.mutate(
        { customer_id: appt.customerId, pet_id: appt.petId || null, notes: `Waitlist from appointment ${appt.appointmentNumber || appt.id}` } as never,
        {
          onSuccess: () => showToast(`Added ${appt.customerName || appt.petName} to the waitlist.`),
          onError: (err: any) => showToast(err?.message || `Waitlist add failed for ${appt.petName}.`),
        },
      );
    } else if (actionKey === 'follow-up' || actionKey === 'follow_up') {
      followUpMut.mutate({ appointment_id: appt.id } as never, {
        onSuccess: () => showToast(`Follow-up note recorded for ${appt.customerName || appt.petName}.`),
        onError: (err: any) => showToast(err?.message || `Follow-up could not be recorded for ${appt.petName}.`),
      });
    } else {
      // Direct task modal handlers: view-details, edit, reschedule, add-on, take-payment, send-message, add-note, print-sheet, print-invoice, cancel, no-show, delete
      setActiveTaskAppointment(appt);
      setActiveTaskAction(actionKey as AppointmentActionType);
    }
  };

  const handleAddNewAppointment = (prefilledDate?: string, time?: string, groomer?: string, status?: AppointmentStatus) => {
    // The real booking flow is the global appointment modal (SA-01) —
    // never fabricate a local appointment row.
    void prefilledDate; void time; void groomer; void status;
    if (propOnAddAppointment) {
      propOnAddAppointment();
      return;
    }
    setActiveModal('appointment');
  };

  const hasActiveFilters = 
    locationFilter !== 'All Locations' || 
    groomerFilter !== 'All Groomers' || 
    serviceFilter !== 'All Services' || 
    statusFilter !== 'All Statuses' || 
    searchQuery.trim().length > 0;

  const resetFilters = () => {
    setLocationFilter('All Locations');
    setGroomerFilter('All Groomers');
    setServiceFilter('All Services');
    setStatusFilter('All Statuses');
    setSearchQuery('');
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-background text-foreground font-sans">
      {/* Toast banner */}
      {toastMessage && (
        <div className="fixed top-4 right-4 z-50 bg-card text-foreground px-4 py-2.5 border border-border rounded-md shadow-popover flex items-center gap-2.5 text-[13px] font-medium animate-in fade-in slide-in-from-top-3">
          <CheckCircle2 className="w-4 h-4 text-success" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Page header — polished enterprise chrome */}
      <PageHeader
        contextLabel="Appointments"
        statusItems={[
          { label: "Active:", value: `${displayCount}` },
          {
            label: "View:",
            value: viewMode.charAt(0).toUpperCase() + viewMode.slice(1),
          },
        ]}
        title="Appointments"
        badge={`${displayCount} Active`}
        description="Manage scheduled, in-progress, and completed grooming appointments across all locations and groomers."
        actions={
          <>
            <ViewSwitcher
              modes={[
                { id: "list", label: "Table", icon: List, title: "Table View with Row Actions" },
                { id: "kanban", label: "Kanban", icon: Columns, title: "Kanban Board View by Stage" },
                { id: "timeline", label: "Hourly", icon: Clock, title: "Collision-Free Hourly Timeline by Groomer" },
                { id: "calendar", label: "Calendar", icon: CalendarIcon, title: "FullCalendar Day/Week/Month" },
                { id: "grid", label: "Grid", icon: LayoutGrid, title: "Card Grid View" },
              ]}
              activeId={viewMode}
              onSelect={(id) => handleViewModeChange(id as typeof viewMode)}
            />
            <button
              type="button"
              onClick={() => {
                // Real CSV export of the currently filtered real set.
                const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                const header = ['Date', 'Time', 'Customer', 'Pet', 'Service', 'Groomer', 'Location', 'Status', 'Total', 'Amount Paid', 'Outstanding'];
                const lines = filteredAppointments.map((a) => [
                  a.date, a.time, a.customerName || '', a.petName || '', a.serviceName || '',
                  a.staffName || '', a.location || '', a.status,
                  a.price != null ? a.price.toFixed(2) : '',
                  a.amountPaid != null ? a.amountPaid.toFixed(2) : '',
                  a.outstandingAmount != null ? a.outstandingAmount.toFixed(2) : '',
                ].map(esc).join(','));
                const blob = new Blob([[header.map(esc).join(','), ...lines].join('\n')], { type: 'text/csv' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `appointments-${activeTab.toLowerCase().replace(/\s+/g, '-')}.csv`;
                link.click();
                URL.revokeObjectURL(url);
                showToast(`Exported ${filteredAppointments.length} appointments to CSV.`);
              }}
              className="hidden lg:inline-flex items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent hover:text-accent-foreground h-8 px-3 text-[12px] font-medium text-foreground transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Download className="size-3.5" />
              <span>Export</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedAppointmentForQuickActions(appointmentsList[0] || null);
                setIsGlobalQuickActionsOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent hover:text-accent-foreground h-8 px-3 text-[12px] font-medium text-foreground transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Zap className="size-3.5 text-quick" />
              <span>Quick Actions</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddNewAppointment()}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 h-8 px-3.5 text-[13px] font-medium shadow-card transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Plus className="size-4" />
              <span>Book Appointment</span>
            </button>
          </>
        }
      />

      {/* Horizon Filter Tabs */}
      <div className="bg-background border-b border-border px-6 sm:px-8 flex-shrink-0">
        <nav className="flex space-x-1 overflow-x-auto custom-scrollbar">
          {([
            "All Appointments",
            "Calendar",
            "Today",
            "Tomorrow",
            "This Week",
            "Next 7 Days",
            "This Month",
            "Waitlist",
            "Past",
            "Canceled",
          ] as HorizonTab[]).map((tab) => {
            const isActive = activeTab === tab;
            return (
              <button
                key={tab}
                onClick={() => handleTabChange(tab)}
                className={cn(
                  "py-3 px-3 text-[13px] font-medium whitespace-nowrap transition-colors  cursor-pointer -mb-px",
                  isActive
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:bg-accent/50",
                )}
              >
                {tab}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Main Workspace Area (100% Full Width) */}
      <div className="flex-1 flex overflow-hidden bg-background text-foreground">
        <main className="flex-1 flex flex-col overflow-y-auto px-6 sm:px-8 py-4 space-y-4 custom-scrollbar">
          {/* Filters row */}
          <PageToolbar>
            <div className="flex items-center gap-2 flex-1 max-w-5xl flex-wrap">
              <span className="text-[12px] font-semibold text-muted-foreground flex items-center gap-1.5 mr-1">
                <Filter className="size-3.5" />
                Filters:
              </span>

              {/* Location Select */}
              <FilterSelect
                aria-label="Filter by location"
                value={locationFilter}
                onChange={(v) => setLocationFilter(v)}
              >
                <option>All Locations</option>
                {locationOptions.map((loc) => (
                  <option key={loc} value={loc}>{loc}</option>
                ))}
              </FilterSelect>

              {/* Groomer Select */}
              <FilterSelect
                aria-label="Filter by groomer"
                value={groomerFilter}
                onChange={(v) => setGroomerFilter(v)}
              >
                <option>All Groomers</option>
                <option>Unassigned</option>
                {groomerList.map((g) => (
                  <option key={g.id} value={g.displayName}>{g.displayName}</option>
                ))}
              </FilterSelect>

              {/* Service Select */}
              <FilterSelect
                aria-label="Filter by service"
                value={serviceFilter}
                onChange={(v) => setServiceFilter(v)}
              >
                <option>All Services</option>
                {serviceOptions.map((svc) => (
                  <option key={svc} value={svc}>{svc}</option>
                ))}
              </FilterSelect>

              {/* Status Select */}
              <FilterSelect
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(v) => setStatusFilter(v)}
              >
                <option>All Statuses</option>
                <option>Scheduled</option>
                <option>Confirmed</option>
                <option>Checked In</option>
                <option>In Progress</option>
                <option>Completed</option>
                <option>Canceled</option>
                <option>No Show</option>
              </FilterSelect>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 rounded-md bg-muted hover:bg-accent text-muted-foreground hover:text-accent-foreground h-8 px-2.5 text-[12px] font-medium transition-colors duration-150 cursor-pointer"
                >
                  <X className="size-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            {/* Status Legend Modal Trigger */}
            <button
              type="button"
              onClick={() => setShowStatusLegend(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent hover:text-accent-foreground h-8 px-3 text-[12px] font-medium text-foreground transition-colors duration-150 cursor-pointer"
            >
              <Info className="size-3.5" />
              <span>Status Legend</span>
            </button>
          </PageToolbar>

          {/* Section Counter */}
          <div className="flex items-center justify-between text-[12px] px-1 flex-shrink-0">
            <div className="flex items-center gap-2 font-semibold text-foreground">
              <span>
                {displayCount}{' '}
                {activeTab === 'Waitlist'
                  ? 'Pets on Waitlist'
                  : activeTab === 'Past'
                  ? 'Past Appointments'
                  : activeTab === 'Canceled'
                  ? 'Canceled Appointments'
                  : activeTab === 'Tomorrow'
                  ? 'Appointments Tomorrow'
                  : activeTab === 'Next 7 Days'
                  ? 'Appointments Next 7 Days'
                  : activeTab === 'Today'
                  ? 'Appointments Today'
                  : activeTab === 'This Week'
                  ? 'Appointments This Week'
                  : activeTab === 'This Month'
                  ? 'Appointments This Month'
                  : 'Appointments'}
              </span>
              <button
                onClick={() => { loadAppointments(); loadWaitlist(); showToast('Appointment list refreshed from the server.'); }}
                className="p-1.5 rounded-md hover:bg-accent text-muted-foreground hover:text-accent-foreground transition-colors cursor-pointer border border-transparent hover:border-border"
                title="Refresh"
                aria-label="Refresh appointment list"
              >
                <RotateCw className="size-3.5" />
              </button>
            </div>

            {effectiveViewMode === 'list' && (
              <div className="flex items-center gap-1.5 text-muted-foreground text-[11px]">
                <span>Sort:</span>
                <select
                  aria-label="Sort by date and time"
                  value={sortDirection}
                  onChange={(e) => setSortDirection(e.target.value as SortDirection)}
                  className="font-semibold text-foreground text-[11px] bg-transparent cursor-pointer focus:outline-none"
                >
                  <option value="asc">Date &amp; Time — Earliest first</option>
                  <option value="desc">Date &amp; Time — Newest first</option>
                </select>
              </div>
            )}
          </div>

          {/* Main View Mode Switch: Calendar / Kanban / Timeline / Grid / List */}
          {effectiveViewMode === 'calendar' ? (
            /* FullCalendar Interactive Engine — SAME filtered set as the
               table/kanban/hourly/grid views (was the unfiltered list,
               so its counts could never agree with the other views). */
            <FullCalendarView
              appointments={filteredAppointments}
              onSelectAppointment={(appt) => handleActionClick('view-details', appt)}
              onAddAppointment={(dateStr) => handleAddNewAppointment(dateStr)}
              onRescheduleAppointment={handleCalendarReschedule}
            />
          ) : effectiveViewMode === 'kanban' ? (
            /* Kanban Board by Stage */
            <KanbanView
              appointments={filteredAppointments}
              onSelectAppointment={(appt) => handleActionClick('view-details', appt)}
              onUpdateStatus={updateAppointmentStatus}
              onAddAppointment={(status) => handleAddNewAppointment(undefined, undefined, undefined, status)}
              onActionClick={handleActionClick}
            />
          ) : effectiveViewMode === 'timeline' ? (
            /* Hourly Timeline by Groomer (Collision-Free) */
            <HourlyTimelineView
              appointments={filteredAppointments}
              onSelectAppointment={(appt) => handleActionClick('view-details', appt)}
              onAddAppointment={(date, time, groomer) => handleAddNewAppointment(date, time, groomer)}
              onUpdateStatus={updateAppointmentStatus}
              onActionClick={handleActionClick}
            />
          ) : effectiveViewMode === 'grid' ? (
            /* Grid View */
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredAppointments.map((appt) => (
                <div
                  key={appt.id}
                  onClick={() => handleActionClick('view-details', appt)}
                  className="bg-card border border-border p-4 space-y-3 relative hover:border-2 hover:border-border transition cursor-pointer"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 border border-border bg-background flex items-center justify-center font-semibold text-foreground text-base">
                        {appt.petEmoji}
                      </div>
                      <div>
                        <h4 className="font-semibold text-foreground text-[13px] uppercase">{appt.customerName || 'Pet Parent'}</h4>
                        <p className="text-[11px] text-muted-foreground font-medium">{appt.petName} • {appt.breed}</p>
                      </div>
                    </div>
                    <span className={`inline-flex items-center px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider border border-border ${
                      appt.status === 'Checked In'
                        ? 'bg-warning/10 text-warning'
                        : appt.status === 'In Progress'
                        ? 'bg-primary/5 text-primary'
                        : appt.status === 'Confirmed'
                        ? 'bg-success/10 text-success'
                        : appt.status === 'Completed'
                        ? 'bg-primary/5 text-primary'
                        : appt.status === 'Canceled'
                        ? 'bg-destructive/5 text-destructive'
                        : appt.status === 'Waitlisted'
                        ? 'bg-warning/5 text-warning'
                        : 'bg-primary/5 text-primary'
                    }`}>
                      {appt.status}
                    </span>
                  </div>

                  <div className="bg-card border border-border p-2.5 text-[11px] space-y-1">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground uppercase tabular-nums">Service:</span>
                      <span className="font-semibold text-foreground">{appt.serviceName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground uppercase tabular-nums">Time:</span>
                      <span className="font-semibold text-foreground tabular-nums">{appt.time}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground uppercase tabular-nums">Groomer:</span>
                      <span className="font-semibold text-foreground">{appt.staffName || 'Unassigned'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground uppercase tabular-nums">Price:</span>
                      <span className="font-semibold text-foreground tabular-nums">{appt.price != null ? `$${appt.price.toFixed(2)}` : '—'}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      onClick={() => handleActionClick('view-details', appt)}
                      className="text-[13px] text-foreground font-semibold uppercase hover:underline cursor-pointer"
                    >
                      View Details
                    </button>
                    <button
                      onClick={() => setActiveActionMenuId(activeActionMenuId === appt.id ? null : appt.id)}
                      className="w-7 h-7 border border-border flex items-center justify-center hover:border-brand-teal/60 hover:bg-brand-teal/5 hover:text-brand-teal transition-colors text-foreground cursor-pointer"
                    >
                      <MoreHorizontal className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {activeActionMenuId === appt.id && (
                    <AppointmentActionMenu
                      appointment={appt}
                      onClose={() => setActiveActionMenuId(null)}
                      onAction={handleActionClick}
                    />
                  )}
                </div>
              ))}
            </div>
          ) : (
            /* Standard Full-Feature Appointments Table matching Screens 1, 2, 3, 4, 5, 8 */
            <div className="relative bg-card border border-border overflow-visible">
              <div className="overflow-x-auto">
                {activeTab === 'Canceled' ? (
                  <table className="w-full text-left text-[13px] border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-background text-[10px] font-semibold uppercase tracking-wider text-foreground">
                        <th className="py-3 px-4">Date &amp; Time</th>
                        <th className="py-3 px-4">Customer / Pet</th>
                        <th className="py-3 px-4">Service</th>
                        <th className="py-3 px-4">Groomer</th>
                        <th className="py-3 px-4">Cancellation Reason</th>
                        <th className="py-3 px-4">Canceled At</th>
                        <th className="py-3 px-4">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/10 text-foreground text-[13px]">
                      {filteredAppointments.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-muted-foreground">
                            <p className="font-semibold uppercase text-sm">No canceled appointments</p>
                            <p className="text-[13px] mt-1">Try clearing filters or search query.</p>
                          </td>
                        </tr>
                      ) : (
                        apptPager.pagedRows.map((appt) => (
                          <tr key={appt.id} className="hover:bg-accent/50 transition-colors">
                            <td className="py-3.5 px-4 whitespace-nowrap font-semibold text-foreground">
                              {formatDateHeader(appt.date, activeTab)}{' '}
                              <span className="text-muted-foreground font-normal tabular-nums text-[11px]">{appt.time || '9:00 AM'}</span>
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="flex items-center gap-2.5">
                                <div className="w-6 h-6 border border-border bg-primary text-primary-foreground font-semibold flex items-center justify-center text-[10px] shrink-0">
                                  {appt.customerInitials || 'PA'}
                                </div>
                                <div className="flex flex-col">
                                  <span className="font-semibold text-foreground leading-tight">{appt.customerName}</span>
                                  <span className="text-[10px] text-muted-foreground leading-tight">{appt.petName}</span>
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap text-foreground font-medium">{appt.serviceName}</td>
                            <td className="py-3.5 px-4 whitespace-nowrap text-foreground">{appt.staffName || 'Unassigned'}</td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <span className={`inline-flex items-center px-1.5 py-0.5 border border-border text-[9px] font-semibold uppercase tracking-wider ${
                                appt.cancellationReason === 'Canceled by Salon'
                                  ? 'bg-warning/10 text-warning'
                                  : appt.cancellationReason === 'No Show' || appt.status === 'No Show'
                                  ? 'bg-muted/40 text-foreground'
                                  : 'bg-destructive/5 text-destructive'
                              }`}>
                                {appt.cancellationReason || (appt.status === 'No Show' ? 'No Show' : 'Canceled by Customer')}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap text-muted-foreground tabular-nums text-[11px]">{appt.canceledAt || '—'}</td>
                            <td className="py-3.5 px-4 text-muted-foreground text-[11px]">{appt.notes || '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                ) : activeTab === 'Waitlist' ? (
                  <table className="w-full text-left text-[13px] border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-background text-[10px] font-semibold uppercase tracking-wider text-foreground">
                        <th className="py-3.5 px-5">Customer / Pet</th>
                        <th className="py-3.5 px-4">Service</th>
                        <th className="py-3.5 px-4">Preferred Date</th>
                        <th className="py-3.5 px-4">Priority</th>
                        <th className="py-3.5 px-4">Notes</th>
                        <th className="py-3.5 px-4">Added On</th>
                        <th className="py-3.5 px-4 text-right">Row Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/10 text-foreground text-[13px]">
                      {waitlistRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-muted-foreground">
                            <p className="font-semibold uppercase text-sm">No pets on waitlist</p>
                            <p className="text-[13px] mt-1">The waitlist queue is empty — add a customer from any appointment&apos;s row menu.</p>
                          </td>
                        </tr>
                      ) : (
                        waitlistPager.pagedRows.map((row) => (
                          <tr key={row.id} className="hover:bg-accent/50 transition-colors">
                            <td className="py-3.5 px-5 whitespace-nowrap">
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 border border-border bg-background overflow-hidden flex items-center justify-center shrink-0 text-foreground font-semibold text-[13px]">
                                  <span>{(row.customer_name || '?').split(' ').map((x) => x[0]).join('').slice(0, 2).toUpperCase()}</span>
                                </div>
                                <div>
                                  <div className="font-semibold text-foreground leading-tight">{row.customer_name || '—'}</div>
                                  <div className="text-[11px] text-muted-foreground leading-tight">{row.pet_name || 'No pet recorded'}{row.pet_breed ? ` • ${row.pet_breed}` : ''}</div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap font-semibold text-foreground">{row.service_name || '—'}</td>
                            <td className="py-3.5 px-4 whitespace-nowrap text-foreground tabular-nums">{row.requested_start_at ? new Date(row.requested_start_at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'No preference recorded'}</td>
                            <td className="py-3.5 px-4 whitespace-nowrap text-foreground tabular-nums">{row.priority} · {row.status}</td>
                            <td className="py-3.5 px-4 text-muted-foreground">{row.notes || '—'}</td>
                            <td className="py-3.5 px-4 whitespace-nowrap text-muted-foreground tabular-nums text-[11px]">{new Date(row.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</td>
                            <td className="py-3.5 px-4 whitespace-nowrap text-right relative">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => convertWaitlistRow(row)}
                                  className="px-2.5 py-1 bg-primary text-primary-foreground hover:bg-primary/90 border border-border font-semibold uppercase text-[10px] transition-colors cursor-pointer"
                                >
                                  Book Slot
                                </button>
                                <button
                                  type="button"
                                  onClick={() => contactWaitlistRow(row)}
                                  className="text-[11px] text-foreground font-semibold uppercase px-2 py-1 border border-border hover:border-brand-teal/60 hover:bg-brand-teal/5 hover:text-brand-teal transition-colors cursor-pointer"
                                >
                                  Contact
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeFromWaitlist(row)}
                                  className="text-[11px] text-destructive font-semibold uppercase px-2 py-1 border border-border hover:bg-destructive hover:text-white transition-colors cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-left text-[13px] border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-background text-[10px] font-semibold uppercase tracking-wider text-foreground">
                        <th className="py-3 px-4">Date &amp; Time</th>
                        <th className="py-3 px-4">Customer / Pet</th>
                        <th className="py-3 px-4">Service</th>
                        <th className="py-3 px-4">Groomer</th>
                        <th className="py-3 px-4">Location</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Outcome</th>
                        <th className="py-3 px-4">Payment</th>
                        <th className="py-3 px-4">Unpaid</th>
                        <th className="py-3 px-4 text-right">Assigned Row Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/10 text-foreground text-[13px]">
                      {filteredAppointments.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-12 text-center text-muted-foreground">
                            <p className="font-semibold uppercase text-sm">No appointments found</p>
                            <p className="text-[13px] mt-1">Try clearing filters or search query.</p>
                          </td>
                        </tr>
                      ) : (
                        apptPager.pagedRows.map((appt) => (
                          <tr key={appt.id} className="hover:bg-accent/50 transition-colors relative">
                            {/* Date & Time */}
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="font-semibold text-foreground">
                                {formatDateHeader(appt.date, activeTab)}
                              </div>
                              <div className="text-[11px] text-muted-foreground tabular-nums mt-0.5">
                                {appt.time} {appt.duration && `(${appt.duration})`}
                              </div>
                            </td>

                            {/* Customer / Pet */}
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="flex items-center gap-2.5">
                                {appt.petAvatar ? (
                                  <img
                                    src={appt.petAvatar}
                                    alt={appt.petName}
                                    className="w-7 h-7 border border-border object-cover shrink-0"
                                  />
                                ) : (
                                  <div className="w-7 h-7 border border-border bg-primary text-primary-foreground font-semibold flex items-center justify-center text-[13px] shrink-0">
                                    {appt.customerInitials || appt.petEmoji}
                                  </div>
                                )}
                                <div>
                                  <div className="font-semibold text-foreground leading-tight">
                                    {appt.customerName || '—'}
                                  </div>
                                  <div className="text-[11px] text-muted-foreground leading-tight">
                                    {appt.petName}
                                  </div>
                                </div>
                              </div>
                            </td>

                            {/* Service */}
                            <td className="py-3 px-4 font-semibold whitespace-nowrap text-foreground">
                              {appt.serviceName}
                            </td>

                            {/* Groomer */}
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                {appt.staffAvatar ? (
                                  <img
                                    src={appt.staffAvatar}
                                    alt={appt.staffName || 'Groomer'}
                                    className="w-6 h-6 border border-border object-cover shrink-0"
                                  />
                                ) : (
                                  <div className="w-5 h-5 border border-border bg-background text-[9px] font-semibold text-foreground flex items-center justify-center shrink-0">
                                    {appt.staffInitials || (appt.staffName ? appt.staffName[0] : 'SM')}
                                  </div>
                                )}
                                <span className="text-foreground font-medium">
                                  {appt.staffName || 'Unassigned'}
                                </span>
                              </div>
                            </td>

                            {/* Location */}
                            <td className="py-3 px-4 text-foreground whitespace-nowrap">
                              {appt.location || '—'}
                            </td>

                            {/* Status Badge */}
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className={`inline-flex items-center px-1.5 py-0.5 border border-border text-[9px] font-semibold uppercase tracking-wider ${getStatusBadgeStyle(appt.status)}`}>
                                {appt.status}
                              </span>
                            </td>

                            {/* Booking Outcome */}
                            <td className="py-3 px-4 whitespace-nowrap">
                              <OutcomeCell appt={appt} onUpdate={updateBookingOutcome} />
                            </td>

                            {/* Payment */}
                            <td className="py-3 px-4 whitespace-nowrap">
                              {appt.paymentStatus === '—' ? (
                                <span className="text-muted-foreground/70 font-medium">—</span>
                              ) : (
                                <>
                                  <div className="text-[10px] text-muted-foreground tabular-nums uppercase leading-none mb-1">
                                    {appt.paymentStatus || 'Deposit Paid'}
                                  </div>
                                  <div className="font-semibold text-foreground tabular-nums text-[13px]">
                                    {appt.depositAmount ? `$${appt.depositAmount.toFixed(2)}` : appt.price ? `$${appt.price.toFixed(2)}` : '—'}
                                  </div>
                                </>
                              )}
                            </td>

                            {/* Unpaid (audit §1.4.4g) — computed from the row's
                                own total − amount_paid, the same definition
                                the needs-attention feed uses; the stored
                                outstanding_amount column is not trusted. */}
                            <td className="py-3 px-4 whitespace-nowrap">
                              {(() => {
                                const unpaid = Math.max(0, (appt.price || 0) - (appt.amountPaid || 0));
                                return unpaid > 0 ? (
                                  <span className="font-semibold text-destructive tabular-nums text-[13px]">${unpaid.toFixed(2)}</span>
                                ) : (
                                  <span className="text-muted-foreground/70 font-medium">—</span>
                                );
                              })()}
                            </td>

                            {/* Actions with assigned row-level buttons */}
                            <td className="py-3 px-4 text-right whitespace-nowrap relative">
                              <div className="flex items-center justify-end gap-1.5">
                                {appt.status === 'Scheduled' && (
                                  <button
                                    type="button"
                                    onClick={() => updateAppointmentStatus(appt.id, 'Confirmed')}
                                    className="px-2 py-1 bg-card hover:border-brand-teal/60 hover:bg-brand-teal/5 hover:text-brand-teal border border-border text-foreground font-semibold uppercase text-[10px] transition-colors cursor-pointer"
                                  >
                                    Confirm
                                  </button>
                                )}
                                {appt.status === 'Confirmed' && (
                                  <button
                                    type="button"
                                    onClick={() => updateAppointmentStatus(appt.id, 'Checked In')}
                                    className="px-2 py-1 bg-card hover:border-brand-teal/60 hover:bg-brand-teal/5 hover:text-brand-teal border border-border text-foreground font-semibold uppercase text-[10px] transition-colors cursor-pointer"
                                  >
                                    Check In
                                  </button>
                                )}
                                {appt.status === 'Checked In' && (
                                  <button
                                    type="button"
                                    onClick={() => updateAppointmentStatus(appt.id, 'In Progress')}
                                    className="px-2 py-1 bg-card hover:border-brand-teal/60 hover:bg-brand-teal/5 hover:text-brand-teal border border-border text-foreground font-semibold uppercase text-[10px] transition-colors cursor-pointer"
                                  >
                                    Start Groom
                                  </button>
                                )}
                                {appt.status === 'In Progress' && (
                                  <button
                                    type="button"
                                    onClick={() => updateAppointmentStatus(appt.id, 'Completed')}
                                    className="px-2 py-1 bg-primary text-primary-foreground hover:bg-primary/90 border border-border font-semibold uppercase text-[10px] transition-colors cursor-pointer"
                                  >
                                    Complete
                                  </button>
                                )}
                                {appt.status === 'Completed' && (
                                  <button
                                    type="button"
                                    onClick={() => handleActionClick('invoice', appt)}
                                    className="px-2 py-1 bg-card hover:border-brand-teal/60 hover:bg-brand-teal/5 hover:text-brand-teal border border-border text-foreground font-semibold uppercase text-[10px] transition-colors cursor-pointer"
                                  >
                                    Invoice
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleActionClick('view-details', appt)}
                                  className="text-[11px] text-foreground font-semibold uppercase px-2 py-1 border border-border hover:border-brand-teal/60 hover:bg-brand-teal/5 hover:text-brand-teal transition-colors cursor-pointer"
                                >
                                  Details
                                </button>

                                <div className="relative">
                                  <button
                                    type="button"
                                    onClick={() => setActiveActionMenuId(activeActionMenuId === appt.id ? null : appt.id)}
                                    className="w-7 h-7 border border-border flex items-center justify-center hover:border-brand-teal/60 hover:bg-brand-teal/5 hover:text-brand-teal transition-colors text-foreground cursor-pointer"
                                  >
                                    <MoreHorizontal className="w-3.5 h-3.5" />
                                  </button>

                                  {/* Dropdown Action Overlay Menu matching Screen 2 */}
                                  {activeActionMenuId === appt.id && (
                                    <AppointmentActionMenu
                                      appointment={appt}
                                      onClose={() => setActiveActionMenuId(null)}
                                      onAction={handleActionClick}
                                    />
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Table Pagination Footer — real paging over the active
                  tab's dataset (appointments, or the waitlist queue). */}
              <TablePagination
                total={listPager.total}
                rangeStart={listPager.rangeStart}
                rangeEnd={listPager.rangeEnd}
                pageSize={listPager.pageSize}
                onPageSizeChange={listPager.setPageSize}
                safePage={listPager.safePage}
                pageCount={listPager.pageCount}
                onPageChange={listPager.setPage}
                unitLabel={activeTab === 'Waitlist' ? 'waitlist entries' : 'appointments'}
              />
            </div>
          )}

          {/* B.1.5.3 Needs Attention — real derived signals, list view only */}
          {effectiveViewMode === 'list' && activeTab !== 'Waitlist' && (
            <NeedsAttentionPanel />
          )}
        </main>
      </div>

      {/* Modals & Dialogs */}
      {showStatusLegend && (
        <StatusLegendModal onClose={() => setShowStatusLegend(false)} />
      )}

      {/* Global Quick Actions Modal */}
      <QuickActionsModal
        isOpen={isGlobalQuickActionsOpen}
        onClose={() => setIsGlobalQuickActionsOpen(false)}
        onSelectAction={handleUnifiedQuickAction}
        appointment={selectedAppointmentForQuickActions || appointmentsList[0] || null}
      />

      {/* Dynamic Action Task Completion Modals for all 16 Context Actions */}
      {activeTaskAction && activeTaskAppointment && (
        <AppointmentTaskModals
          actionType={activeTaskAction}
          appointment={activeTaskAppointment}
          groomerList={groomerList}
          onAssignGroomer={assignGroomer}
          onClose={() => {
            setActiveTaskAction(null);
            setActiveTaskAppointment(null);
          }}
          onUpdateAppointment={(updated) => {
            // Local paint ONLY. Each task modal performs its own real
            // server write before calling onUpdate (cancel, no-show,
            // reschedule, take-payment, notes…) — firing mutations here
            // too double-wrote status history (and re-fired reschedule
            // without a date, which the route rejects).
            setAppointmentsList((prev) =>
              prev.map((a) => (a.id === updated.id ? updated : a))
            );
          }}
          onDeleteAppointment={(id) => {
            setAppointmentsList((prev) => prev.filter((a) => a.id !== id));
          }}
          onDuplicateAppointment={(appt) => {
            duplicateMut.mutate({ appointment_id: appt.id } as never, {
              onSuccess: () => { loadAppointments(); showToast(`Duplicated appointment for ${appt.petName}.`); },
              onError: (err: any) => showToast(err?.message || `Duplicate failed for ${appt.petName} — nothing was created.`),
            });
          }}
          onShowToast={showToast}
          onRequestAction={(actionKey, appt) => {
            // Detail-modal operations: modal-type actions swap the open
            // modal for the same appointment; everything else dispatches
            // through the real row-action handler.
            const modalActions: AppointmentActionType[] = ['send-message', 'add-note', 'take-payment', 'reschedule'];
            if ((modalActions as string[]).includes(actionKey)) {
              setActiveTaskAppointment(appt);
              setActiveTaskAction(actionKey as AppointmentActionType);
            } else {
              setActiveTaskAction(null);
              setActiveTaskAppointment(null);
              handleActionClick(actionKey, appt);
            }
          }}
        />
      )}
    </div>
  );
};
