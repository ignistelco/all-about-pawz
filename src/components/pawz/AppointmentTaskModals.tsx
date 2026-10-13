'use client';

import React, { useState, useEffect } from 'react';
import { X, Eye, Edit3, Calendar as CalendarIcon, PawPrint, Check, Clock, CheckCircle2, CreditCard, Send, FileText, Printer, Receipt, Copy, XCircle, UserMinus, Trash2, Phone, Mail, User, DollarSign, AlertCircle, ShieldCheck, MessageSquare, Scissors, CheckSquare } from 'lucide-react';
import { AppointmentItem, AppointmentStatus } from '@/lib/types';
import { openPrintDocument, escapeHtmlClient as esc } from '@/lib/printing/client';
import {
  useTakeAppointmentPayment,
  useCancelAppointment,
  useMarkNoShow,
  useRescheduleAppointment,
} from '@/hooks/admin/useActions';

export type AppointmentActionType = 
  | 'view-details'
  | 'edit'
  | 'reschedule'
  | 'add-on'
  | 'check-in'
  | 'mark-in-progress'
  | 'mark-complete'
  | 'take-payment'
  | 'send-message'
  | 'add-note'
  | 'print-sheet'
  | 'print-invoice'
  | 'duplicate'
  | 'cancel'
  | 'no-show'
  | 'delete';

interface AppointmentTaskModalsProps {
  actionType: AppointmentActionType | null;
  appointment: AppointmentItem | null;
  onClose: () => void;
  onUpdateAppointment: (updated: AppointmentItem) => void;
  onDeleteAppointment: (id: string) => void;
  onDuplicateAppointment: (appt: AppointmentItem) => void;
  onShowToast: (msg: string) => void;
  groomerList?: Array<{ id: string; displayName: string }>;
  onAssignGroomer?: (appointmentId: string, groomerId: string | null) => void;
  /** B.1.5.2 operations that live outside this modal (message/note/payment
   *  modals, tel:, customer record, finance invoice, payments page,
   *  inventory restock) — the parent view dispatches them for real. */
  onRequestAction?: (actionKey: string, appointment: AppointmentItem) => void;
}

export const AppointmentTaskModals: React.FC<AppointmentTaskModalsProps> = ({
  actionType,
  appointment,
  onClose,
  onUpdateAppointment,
  onDeleteAppointment,
  onDuplicateAppointment,
  onShowToast,
  groomerList,
  onAssignGroomer,
  onRequestAction,
}) => {
  if (!actionType || !appointment) return null;

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-card/60 backdrop-blur-xs overflow-y-auto animate-in fade-in"
      onClick={onClose}
    >
      <div 
        className="w-full max-w-xl bg-card rounded-3xl border border-border shadow-2xl overflow-hidden my-4 transition-all"
        onClick={(e) => e.stopPropagation()}
      >
        {actionType === 'view-details' && (
          <ViewDetailsModalContent
            appointment={appointment}
            onClose={onClose}
            onUpdate={onUpdateAppointment}
            onShowToast={onShowToast}
            onRequestAction={onRequestAction}
          />
        )}

        {actionType === 'edit' && (
          <EditAppointmentModalContent
            appointment={appointment}
            onClose={onClose}
            onUpdate={onUpdateAppointment}
            onShowToast={onShowToast}
            groomerList={groomerList}
            onAssignGroomer={onAssignGroomer}
          />
        )}

        {actionType === 'reschedule' && (
          <RescheduleModalContent
            appointment={appointment}
            onClose={onClose}
            onUpdate={onUpdateAppointment}
            onShowToast={onShowToast}
            groomerList={groomerList}
            onAssignGroomer={onAssignGroomer}
          />
        )}

        {actionType === 'add-on' && (
          <AddonServiceModalContent 
            appointment={appointment} 
            onClose={onClose}
            onUpdate={onUpdateAppointment}
            onShowToast={onShowToast}
          />
        )}

        {actionType === 'take-payment' && (
          <TakePaymentModalContent 
            appointment={appointment} 
            onClose={onClose}
            onUpdate={onUpdateAppointment}
            onShowToast={onShowToast}
          />
        )}

        {actionType === 'send-message' && (
          <SendMessageModalContent 
            appointment={appointment} 
            onClose={onClose}
            onUpdate={onUpdateAppointment}
            onShowToast={onShowToast}
          />
        )}

        {actionType === 'add-note' && (
          <AddNoteModalContent 
            appointment={appointment} 
            onClose={onClose}
            onUpdate={onUpdateAppointment}
            onShowToast={onShowToast}
          />
        )}

        {actionType === 'print-sheet' && (
          <PrintCheckoutSheetModalContent 
            appointment={appointment} 
            onClose={onClose}
          />
        )}

        {actionType === 'print-invoice' && (
          <PrintInvoiceModalContent 
            appointment={appointment} 
            onClose={onClose}
          />
        )}

        {actionType === 'cancel' && (
          <CancelAppointmentModalContent 
            appointment={appointment} 
            onClose={onClose}
            onUpdate={onUpdateAppointment}
            onShowToast={onShowToast}
          />
        )}

        {actionType === 'no-show' && (
          <NoShowModalContent 
            appointment={appointment} 
            onClose={onClose}
            onUpdate={onUpdateAppointment}
            onShowToast={onShowToast}
          />
        )}

        {actionType === 'delete' && (
          <DeleteConfirmationModalContent 
            appointment={appointment} 
            onClose={onClose}
            onDelete={onDeleteAppointment}
            onShowToast={onShowToast}
          />
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------
   1. VIEW DETAILS MODAL CONTENT
-------------------------------------------------------------- */
const ViewDetailsModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
  onUpdate: (appt: AppointmentItem) => void;
  onShowToast: (msg: string) => void;
  onRequestAction?: (actionKey: string, appointment: AppointmentItem) => void;
}> = ({ appointment, onClose, onUpdate, onShowToast, onRequestAction }) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'notes' | 'history' | 'payments'>('overview');
  const extras = appointment as any;
  const rawStatus: string | undefined = extras.rawStatus;

  // One real action call to the appointments actions route. Local state
  // changes only after the server confirms — a failed write says so
  // instead of faking success.
  const postAction = async (action: string, payload: Record<string, unknown> = {}): Promise<any | null> => {
    try {
      const res = await fetch('/api/admin/crm/appointments/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload: { appointment_id: appointment.id, ...payload } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        onShowToast(data?.error || `"${action}" could not be saved — nothing changed.`);
        return null;
      }
      return data;
    } catch (e: any) {
      onShowToast(e?.message || `"${action}" could not be saved — nothing changed.`);
      return null;
    }
  };

  const handleQuickStatusChange = async (newStatus: AppointmentStatus) => {
    const verb: Record<string, string> = {
      'Checked In': 'check_in',
      'In Progress': 'in_service',
      'Completed': 'complete',
      'Confirmed': 'confirm',
      'No Show': 'no_show',
    }[newStatus];
    if (!verb) return;
    const data = await postAction(`apt_${verb}`);
    if (!data) return;
    onUpdate({ ...appointment, status: newStatus });
    onShowToast(`Status updated to "${newStatus}" for ${appointment.petName}`);
  };

  const handleHold = async () => {
    const data = await postAction('apt_hold');
    if (!data) return;
    onShowToast(`Appointment for ${appointment.petName} placed on hold (recorded on the server).`);
  };

  // ── B.1.4.5 Status Flow (18 leaves) ─────────────────────────────────
  // Mapping to DB reality (crm_appointments CHECK + columns):
  //  - 9 leaves are real statuses: precheck, deposit_paid, scheduled,
  //    assigned, waiting_checkin, checked_in, cancelled, rescheduled,
  //    in_service (Grooming Started).
  //  - Service Type Confirmed / Payment Method Confirmed are the
  //    service_type_confirmed / payment_method_confirmed BOOLEAN columns.
  //  - Pick Up Notification Sent / Processed Payment Sent / Checkout +
  //    Thank You Note are the *_sent_at TIMESTAMP columns.
  //  - Wash Complete / Trimming In Progress / Nails Manicure Completed /
  //    Groomer Notes Completed have NO status of their own — they record
  //    as in_service transitions whose history reason names the step.
  //  - Rescheduled needs a new time, so it routes to the reschedule
  //    modal instead of firing blindly.
  type FlowStep = {
    label: string;
    done: boolean;
    run?: () => Promise<void>;
    hint?: string;
  };
  const statusStep = (label: string, action: string, dbStatus: string, uiStatus?: AppointmentStatus): FlowStep => ({
    label,
    done: rawStatus === dbStatus,
    run: async () => {
      const data = await postAction(action);
      if (!data) return;
      onUpdate({ ...appointment, ...(uiStatus ? { status: uiStatus } : {}), rawStatus: dbStatus } as AppointmentItem);
      onShowToast(`"${label}" recorded for ${appointment.petName}`);
    },
  });
  const subStep = (label: string): FlowStep => ({
    label,
    done: false,
    hint: 'Recorded as In Service with this step named in the status history',
    run: async () => {
      const data = await postAction('apt_in_service', { reason: label });
      if (!data) return;
      onUpdate({ ...appointment, status: 'In Progress', rawStatus: 'in_service' } as AppointmentItem);
      onShowToast(`"${label}" recorded for ${appointment.petName} (In Service)`);
    },
  });
  const milestoneStep = (label: string, action: string, done: boolean, field: string): FlowStep => ({
    label,
    done,
    run: async () => {
      const data = await postAction(action);
      if (!data) return;
      onUpdate({ ...appointment, [field]: field.endsWith('Confirmed') ? true : new Date().toISOString() } as AppointmentItem);
      onShowToast(`"${label}" recorded for ${appointment.petName}`);
    },
  });
  const flowSteps: FlowStep[] = [
    statusStep('Precheck Completed', 'apt_precheck', 'precheck', 'Scheduled'),
    statusStep('Deposit Paid', 'apt_deposit_paid', 'deposit_paid', 'Scheduled'),
    statusStep('Scheduled', 'apt_scheduled', 'scheduled', 'Scheduled'),
    {
      label: 'Assigned to Groomer',
      done: rawStatus === 'assigned',
      run: async () => {
        if (!(appointment as any).assignedGroomerId) {
          onShowToast('Assign a groomer first (Edit Appointment) — an "assigned" state with no groomer would be fiction.');
          return;
        }
        const data = await postAction('apt_assigned');
        if (!data) return;
        onUpdate({ ...appointment, rawStatus: 'assigned' } as AppointmentItem);
        onShowToast(`"Assigned to Groomer" recorded for ${appointment.petName}`);
      },
    },
    statusStep('Waiting To be Checked In', 'apt_waiting_checkin', 'waiting_checkin', 'Scheduled'),
    milestoneStep('Service Type Confirmed', 'apt_confirm_service_type', !!extras.serviceTypeConfirmed, 'serviceTypeConfirmed'),
    milestoneStep('Payment Method Confirmed', 'apt_confirm_payment_method', !!extras.paymentMethodConfirmed, 'paymentMethodConfirmed'),
    statusStep('Checked In', 'apt_check_in', 'checked_in', 'Checked In'),
    statusStep('Cancelled', 'apt_cancel', 'cancelled', 'Canceled'),
    {
      label: 'Rescheduled',
      done: rawStatus === 'rescheduled',
      hint: 'Pick the new time in the reschedule flow',
      run: async () => {
        if (onRequestAction) onRequestAction('reschedule', appointment);
        else onShowToast('Use Reschedule from the row menu to pick the new time.');
      },
    },
    statusStep('Grooming Started', 'apt_in_service', 'in_service', 'In Progress'),
    subStep('Wash Complete'),
    subStep('Trimming In Progress'),
    subStep('Nails Manicure Completed'),
    subStep('Groomer Notes Completed'),
    milestoneStep('Pick Up Notification Sent', 'apt_pickup_notification', !!extras.pickupNotificationSentAt, 'pickupNotificationSentAt'),
    milestoneStep('Processed Payment Sent', 'apt_payment_processed', !!extras.processedPaymentSentAt, 'processedPaymentSentAt'),
    milestoneStep('Checkout + Thank You Note', 'apt_thank_you', !!extras.thankYouSentAt, 'thankYouSentAt'),
  ];

  // ── Service Timeline (real status history) ──────────────────────────
  const [historyRows, setHistoryRows] = useState<any[] | null>(null);
  useEffect(() => {
    if (activeTab !== 'history' || historyRows !== null) return;
    fetch(`/api/admin/crm/appointments/${appointment.id}/history`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setHistoryRows(Array.isArray(d?.data) ? d.data : []))
      .catch(() => setHistoryRows([]));
  }, [activeTab, appointment.id, historyRows]);

  // ── Payment History (real money records for this customer) ─────────
  const [paymentRows, setPaymentRows] = useState<any[] | null>(null);
  useEffect(() => {
    if (activeTab !== 'payments' || paymentRows !== null) return;
    if (!appointment.customerId) { setPaymentRows([]); return; }
    fetch(`/api/admin/crm/customers/${appointment.customerId}/payments`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setPaymentRows(Array.isArray(d?.data) ? d.data : []))
      .catch(() => setPaymentRows([]));
  }, [activeTab, appointment.customerId, paymentRows]);

  const opBtn = "px-2.5 py-1.5 rounded-lg font-semibold text-[11px] transition cursor-pointer bg-card border border-border text-foreground hover:bg-muted/40";
  const request = (key: string) => {
    if (onRequestAction) onRequestAction(key, appointment);
    else onShowToast(`"${key}" is available from the appointment row menu.`);
  };

  return (
    <div>
      {/* Header */}
      <div className="p-5 border-b border-border flex items-center justify-between bg-muted/40/50">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl text-primary flex items-center justify-center text-2xl font-semibold shadow-2xs">
            {appointment.petEmoji || '🐕'}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-foreground">{appointment.petName}</h2>
              <span className="text-[13px] px-2.5 py-0.5 rounded-full font-semibold bg-primary/5 text-primary border border-primary/20">
                {appointment.breed}
              </span>
            </div>
            <p className="text-[13px] text-muted-foreground mt-0.5">
              Owner: <span className="font-semibold text-foreground">{appointment.customerName || 'Pet Parent'}</span> • ID: <span className="tabular-nums">{appointment.id}</span>
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-full hover:bg-muted/60 text-muted-foreground/70 hover:text-foreground transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border px-5 text-[13px] font-semibold text-muted-foreground">
        <button
          onClick={() => setActiveTab('overview')}
          className={`py-2.5 px-3  cursor-pointer ${
            activeTab === 'overview' ? 'border-primary text-primary' : 'border-transparent hover:text-foreground'
          }`}
        >
          Appointment Overview
        </button>
        <button
          onClick={() => setActiveTab('notes')}
          className={`py-2.5 px-3  cursor-pointer ${
            activeTab === 'notes' ? 'border-primary text-primary' : 'border-transparent hover:text-foreground'
          }`}
        >
          Grooming Notes &amp; Flags
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`py-2.5 px-3  cursor-pointer ${
            activeTab === 'history' ? 'border-primary text-primary' : 'border-transparent hover:text-foreground'
          }`}
        >
          Service Timeline
        </button>
        <button
          onClick={() => setActiveTab('payments')}
          className={`py-2.5 px-3  cursor-pointer ${
            activeTab === 'payments' ? 'border-primary text-primary' : 'border-transparent hover:text-foreground'
          }`}
        >
          Payment History
        </button>
      </div>

      {/* Body */}
      <div className="p-6 space-y-4 text-[13px] max-h-[65vh] overflow-y-auto custom-scrollbar">
        {activeTab === 'overview' && (
          <div className="space-y-4">
            {/* Status & Quick Action Pipeline — B.1.5.1 (all six) */}
            <div className="p-3.5 bg-muted/40 border border-border/80 rounded-2xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground font-medium">Current Status:</span>
                <span className="px-2.5 py-1 rounded-full text-[13px] font-semibold text-primary">
                  {appointment.status}{rawStatus ? ` (${rawStatus})` : ''}
                </span>
              </div>
              <div className="flex items-center gap-1.5 pt-1 overflow-x-auto">
                <button type="button" onClick={() => handleQuickStatusChange('Confirmed')} className={opBtn}>Confirm</button>
                <button type="button" onClick={() => handleQuickStatusChange('Checked In')} className={opBtn}>✓ Check In</button>
                <button type="button" onClick={() => handleQuickStatusChange('In Progress')} className={opBtn}>⏱ In Service</button>
                <button type="button" onClick={handleHold} className={opBtn}>Hold</button>
                <button type="button" onClick={() => handleQuickStatusChange('Completed')} className={opBtn}>🎉 Complete</button>
                <button type="button" onClick={() => handleQuickStatusChange('No Show')} className={opBtn}>No Show</button>
              </div>
            </div>

            {/* Operations / Communication / Billing — B.1.5.2 (all nine) */}
            <div className="p-3.5 bg-muted/40 border border-border/80 rounded-2xl space-y-2">
              <span className="text-muted-foreground font-medium block">Operations, Communication &amp; Billing:</span>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <button type="button" onClick={() => request('send-message')} className={opBtn}>Send Message</button>
                <button type="button" onClick={() => request('call-customer')} className={opBtn}>Call Customer</button>
                <button type="button" onClick={() => request('add-note')} className={opBtn}>Add Note</button>
                <button type="button" onClick={() => request('view-customer')} className={opBtn}>View Customer</button>
                <button type="button" onClick={() => request('take-payment')} className={opBtn}>Take Payment</button>
                <button type="button" onClick={() => request('create-invoice')} className={opBtn}>Create Invoice</button>
                <button type="button" onClick={() => request('issue-refund')} className={opBtn}>Issue Refund</button>
                <button type="button" onClick={() => setActiveTab('payments')} className={opBtn}>Payment History</button>
                <button type="button" onClick={() => request('add-inventory')} className={opBtn}>Add Inventory</button>
              </div>
              <p className="text-[11px] text-muted-foreground">Refunds are issued from the payment record — Issue Refund opens Payments, where the refund posts against the actual payment (SA-29).</p>
            </div>

            {/* Grid Information */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-card border border-border rounded-2xl space-y-1">
                <span className="text-[11px] text-muted-foreground/70 font-medium">Scheduled Time</span>
                <p className="font-semibold text-foreground text-sm">{appointment.time}</p>
                <p className="text-[11px] text-muted-foreground">{appointment.date || '—'}{appointment.duration ? ` (${appointment.duration})` : ''}</p>
              </div>

              <div className="p-3 bg-card border border-border rounded-2xl space-y-1">
                <span className="text-[11px] text-muted-foreground/70 font-medium">Assigned Groomer</span>
                <p className="font-semibold text-foreground text-sm">{appointment.staffName || 'Unassigned'}</p>
                <p className="text-[11px] text-muted-foreground">{appointment.location || '—'}</p>
              </div>

              <div className="p-3 bg-card border border-border rounded-2xl space-y-1">
                <span className="text-[11px] text-muted-foreground/70 font-medium">Primary Service</span>
                <p className="font-semibold text-foreground text-sm">{appointment.serviceName}</p>
                <p className="text-[11px] text-muted-foreground">{appointment.serviceCategory || '—'}</p>
              </div>

              <div className="p-3 bg-card border border-border rounded-2xl space-y-1">
                <span className="text-[11px] text-muted-foreground/70 font-medium">Price &amp; Payment</span>
                <p className="font-semibold text-success text-sm">{appointment.price != null ? `$${appointment.price.toFixed(2)}` : '—'}</p>
                <p className="text-[11px] text-muted-foreground">Paid: ${(appointment.amountPaid ?? appointment.depositAmount ?? 0).toFixed(2)}{appointment.paymentStatus ? ` (${appointment.paymentStatus})` : ''}</p>
              </div>
            </div>

            {/* Contact Information */}
            <div className="p-3.5 bg-muted/40 border border-border rounded-2xl flex items-center justify-between">
              <div>
                <span className="text-[11px] text-muted-foreground/70 block font-medium">Customer Contact</span>
                <span className="font-semibold text-foreground">{appointment.customerName || 'Pet Parent'}</span>
                <span className="text-muted-foreground text-[13px] ml-2">📱 {appointment.customerPhone || 'No phone on file'}</span>
              </div>
            </div>

            {/* Status Flow — B.1.4.5 (18 leaves, mapped to DB reality) */}
            <div className="p-3.5 bg-muted/40 border border-border/80 rounded-2xl space-y-2">
              <span className="text-muted-foreground font-medium block">Status Flow:</span>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {flowSteps.map((step) => (
                  <button
                    key={step.label}
                    type="button"
                    title={step.hint || step.label}
                    onClick={() => { void step.run?.(); }}
                    className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] transition cursor-pointer ${
                      step.done
                        ? 'bg-success/15 text-success border border-success/30'
                        : 'bg-card border border-border text-foreground hover:bg-muted/40'
                    }`}
                  >
                    {step.done ? '✓ ' : ''}{step.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Wash / Trimming / Nails / Groomer Notes steps record as In Service with the step named in the status history — the schedule has no separate status for them.
              </p>
            </div>
          </div>
        )}

        {activeTab === 'notes' && (
          <div className="space-y-3">
            <div className="p-3.5 bg-warning/10/70 border border-warning/20 rounded-2xl">
              <span className="font-semibold text-warning block text-[13px]">Styling &amp; Handling Notes:</span>
              <p className="text-[13px] text-warning mt-1">
                {appointment.notes || 'No notes on this appointment yet — use Add Note to record handling or styling details.'}
              </p>
            </div>
          </div>
        )}

        {activeTab === 'history' && (
          <div className="space-y-2 text-[13px]">
            {historyRows === null ? (
              <p className="text-muted-foreground">Loading status history…</p>
            ) : historyRows.length === 0 ? (
              <p className="text-muted-foreground">No status transitions have been recorded for this appointment yet — every change made from here or the row menu will appear in this timeline.</p>
            ) : (
              historyRows.map((h: any) => (
                <div key={h.id} className="p-3 bg-card border border-border rounded-2xl flex items-center justify-between gap-3">
                  <div>
                    <span className="font-semibold text-foreground">{h.from_status || '—'} → {h.to_status}</span>
                    {h.reason ? <span className="text-muted-foreground"> · {h.reason}</span> : null}
                    <div className="text-[11px] text-muted-foreground">{h.changed_by_name || 'Staff'}{h.changed_at ? ` · ${new Date(h.changed_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'payments' && (
          <div className="space-y-2 text-[13px]">
            {paymentRows === null ? (
              <p className="text-muted-foreground">Loading payment history…</p>
            ) : paymentRows.length === 0 ? (
              <p className="text-muted-foreground">No payments, invoices, or receipts are recorded for this customer yet — Take Payment records the first one here.</p>
            ) : (
              paymentRows.map((pmt: any) => (
                <div key={pmt.id} className="p-3 bg-card border border-border rounded-2xl flex items-center justify-between gap-3">
                  <div>
                    <span className="font-semibold text-foreground">{pmt.description || pmt.type}</span>
                    <div className="text-[11px] text-muted-foreground">
                      {pmt.type}{pmt.method ? ` · ${pmt.method}` : ''}{pmt.reference ? ` · ${pmt.reference}` : ''}
                      {pmt.timestamp ? ` · ${new Date(pmt.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold text-foreground tabular-nums">${Number(pmt.amount || 0).toFixed(2)}</div>
                    <div className="text-[11px] text-muted-foreground">{pmt.status}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="p-4 border-t border-border flex items-center justify-between bg-muted/40/50">
        <span className="text-[13px] text-muted-foreground/70 tabular-nums">Ref: {appointment.id}</span>
        <button
          onClick={onClose}
          className="px-5 py-2 bg-primary hover:bg-primary/90 text-white text-[13px] font-semibold rounded-xl transition cursor-pointer shadow-2xs"
        >
          Close File
        </button>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------
   2. EDIT APPOINTMENT MODAL CONTENT
-------------------------------------------------------------- */
const EditAppointmentModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
  onUpdate: (appt: AppointmentItem) => void;
  onShowToast: (msg: string) => void;
  groomerList?: Array<{ id: string; displayName: string }>;
  onAssignGroomer?: (appointmentId: string, groomerId: string | null) => void;
}> = ({ appointment, onClose, onUpdate, onShowToast, groomerList, onAssignGroomer }) => {
  const [petName, setPetName] = useState(appointment.petName || '');
  const [breed, setBreed] = useState(appointment.breed || '');
  const [customerName, setCustomerName] = useState(appointment.customerName || '');
  const [customerPhone, setCustomerPhone] = useState(appointment.customerPhone || '');
  const [assignedGroomerId, setAssignedGroomerId] = useState<string | null>(
    (appointment as any).assignedGroomerId || null
  );
  const [time, setTime] = useState(appointment.time || '9:00 AM');
  const [duration, setDuration] = useState(appointment.duration || '2.5 hrs');
  const [price, setPrice] = useState(appointment.price != null ? appointment.price.toString() : '');
  const [notes, setNotes] = useState(appointment.notes || '');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Real services for the service picker (crm_services via the admin API).
  // The primary service is the first service name on the appointment.
  const [services, setServices] = useState<Array<{ id: string; name: string; defaultPrice: number }>>([]);
  const [serviceId, setServiceId] = useState<string>('');
  useEffect(() => {
    let mounted = true;
    fetch('/api/admin/crm/services?limit=200')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!mounted) return;
        const rows = Array.isArray(d?.services) ? d.services : [];
        setServices(rows.map((x: any) => ({ id: String(x.id), name: String(x.name), defaultPrice: Number(x.defaultPrice) || 0 })));
        const primary = (appointment.serviceName || '').split(',')[0]?.trim();
        const match = rows.find((x: any) => String(x.name) === primary);
        if (match) setServiceId(String(match.id));
      })
      .catch(() => {});
    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every field on this form persists to its real home — the old save
  // only painted local state (except groomer) while toasting "Updated".
  //   pet name/breed  -> PATCH crm_pets/[petId]
  //   customer/phone  -> PATCH crm_customers/[customerId]
  //   service         -> apt_set_service (real service lines + totals)
  //   price           -> PATCH crm_appointments total
  //   time            -> PATCH crm_appointments starts_at (same day)
  //   notes           -> PATCH crm_appointments internal_notes
  //   groomer         -> onAssignGroomer (PATCH assigned_groomer_id)
  // Any failure is reported and the modal stays open — no fake success.
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setErrorText(null);
    const failures: string[] = [];
    const patchJson = async (url: string, body: Record<string, unknown>, label: string) => {
      try {
        const res = await fetch(url, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d?.error) failures.push(`${label}: ${d?.error || res.status}`);
      } catch (err: any) {
        failures.push(`${label}: ${err?.message || 'request failed'}`);
      }
    };

    const groomer = (groomerList || []).find((g) => g.id === assignedGroomerId);
    const parsedPrice = parseFloat(price);
    const priceChanged = Number.isFinite(parsedPrice) && parsedPrice !== appointment.price;
    const selectedService = services.find((x) => x.id === serviceId);
    const primaryServiceName = (appointment.serviceName || '').split(',')[0]?.trim();
    const serviceChanged = !!selectedService && selectedService.name !== primaryServiceName;

    // Appointment-row fields in one PATCH.
    const apptPatch: Record<string, unknown> = {};
    if (priceChanged && !serviceChanged) apptPatch.total = parsedPrice;
    if (notes !== (appointment.notes || '')) apptPatch.internal_notes = notes;
    if (time !== appointment.time && appointment.startsAt) {
      const m = time.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
      if (!m) {
        failures.push('time: use a time like 9:30 AM');
      } else {
        let hh = parseInt(m[1], 10) % 12;
        if (/pm/i.test(m[3])) hh += 12;
        const d = new Date(appointment.startsAt);
        d.setHours(hh, parseInt(m[2], 10), 0, 0);
        apptPatch.starts_at = d.toISOString();
      }
    }
    if (Object.keys(apptPatch).length > 0) {
      await patchJson(`/api/admin/crm/appointments/${appointment.id}`, apptPatch, 'appointment');
    }
    if ((petName !== appointment.petName || breed !== appointment.breed)) {
      if (appointment.petId) {
        await patchJson(`/api/admin/crm/pets/${appointment.petId}`, { name: petName, breed }, 'pet');
      } else {
        failures.push('pet: this appointment has no linked pet record to update');
      }
    }
    if (customerName !== (appointment.customerName || '') || customerPhone !== (appointment.customerPhone || '')) {
      if (appointment.customerId) {
        const parts = customerName.trim().split(/\s+/);
        await patchJson(`/api/admin/crm/customers/${appointment.customerId}`, {
          first_name: parts[0] || '',
          last_name: parts.slice(1).join(' '),
          phone: customerPhone,
        }, 'customer');
      } else {
        failures.push('customer: this appointment has no linked customer record to update');
      }
    }
    let finalPrice = Number.isFinite(parsedPrice) ? parsedPrice : appointment.price;
    let finalServiceName = appointment.serviceName;
    if (serviceChanged && selectedService) {
      try {
        const res = await fetch('/api/admin/crm/appointments/actions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'apt_set_service', payload: { appointment_id: appointment.id, service_id: selectedService.id } }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d?.ok) failures.push(`service: ${d?.error || res.status}`);
        else { finalPrice = Number(d.total); finalServiceName = selectedService.name; }
      } catch (err: any) {
        failures.push(`service: ${err?.message || 'request failed'}`);
      }
    }

    if (failures.length > 0) {
      setIsSaving(false);
      setErrorText(`Some changes could not be saved — ${failures.join('; ')}`);
      return;
    }

    const updated: AppointmentItem = {
      ...appointment,
      petName,
      breed,
      customerName,
      customerPhone,
      serviceName: finalServiceName,
      staffName: groomer?.displayName || appointment.staffName || '',
      time,
      duration,
      price: finalPrice,
      notes,
    };
    (updated as any).assignedGroomerId = assignedGroomerId;
    onUpdate(updated);
    // Persist the groomer assignment to the CRM appointment row.
    if (onAssignGroomer && assignedGroomerId !== (appointment as any).assignedGroomerId) {
      onAssignGroomer(appointment.id, assignedGroomerId);
    }
    onShowToast(`Updated appointment details for ${petName}`);
    onClose();
  };

  return (
    <form onSubmit={handleSubmit}>
      <div className="p-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-primary/5 text-primary">
            <Edit3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Edit Appointment</h2>
            <p className="text-[13px] text-muted-foreground">Update pet, schedule, service, and pricing details</p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="p-1.5 rounded-full hover:bg-muted/40 text-muted-foreground/70">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-4 text-[13px] max-h-[65vh] overflow-y-auto custom-scrollbar">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-foreground font-semibold mb-1">Pet Name</label>
            <input
              type="text"
              required
              value={petName}
              onChange={(e) => setPetName(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-foreground font-semibold mb-1">Breed</label>
            <input
              type="text"
              required
              value={breed}
              onChange={(e) => setBreed(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-foreground font-semibold mb-1">Customer / Owner</label>
            <input
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-foreground font-semibold mb-1">Contact Phone</label>
            <input
              type="text"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-foreground font-semibold mb-1">Service</label>
            <select
              value={serviceId}
              onChange={(e) => setServiceId(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary bg-card"
            >
              {serviceId === '' && (
                <option value="">{(appointment.serviceName || '—').split(',')[0]} (current)</option>
              )}
              {services.map((svc) => (
                <option key={svc.id} value={svc.id}>{svc.name}{svc.defaultPrice ? ` — $${svc.defaultPrice.toFixed(2)}` : ''}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-foreground font-semibold mb-1">Groomer</label>
            <select
              value={assignedGroomerId || ''}
              onChange={(e) => setAssignedGroomerId(e.target.value || null)}
              className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary bg-card"
            >
              <option value="">Unassigned</option>
              {(groomerList || []).map((g) => (
                <option key={g.id} value={g.id}>{g.displayName}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-foreground font-semibold mb-1">Time Slot</label>
            <input
              type="text"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-foreground font-semibold mb-1">Duration</label>
            <input
              type="text"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-foreground font-semibold mb-1">Price ($)</label>
            <input
              type="number"
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary font-semibold text-foreground"
            />
          </div>
        </div>

        <div>
          <label className="block text-foreground font-semibold mb-1">Grooming Notes &amp; Requests</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
        {errorText && (
          <div className="p-3 rounded-xl bg-destructive/5 border border-destructive/20 text-destructive text-[12px] font-medium">
            {errorText}
          </div>
        )}
      </div>

      <div className="p-4 border-t border-border flex items-center justify-end gap-2 bg-muted/40/50">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-muted-foreground hover:bg-muted/40 rounded-xl font-medium"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSaving}
          className="px-5 py-2 bg-primary hover:bg-primary/90 text-white font-semibold rounded-xl shadow-2xs cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isSaving ? 'Saving…' : 'Save Changes'}
        </button>
      </div>
    </form>
  );
};

/* -------------------------------------------------------------
   3. RESCHEDULE MODAL CONTENT
-------------------------------------------------------------- */
const RescheduleModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
  onUpdate: (appt: AppointmentItem) => void;
  onShowToast: (msg: string) => void;
  groomerList?: Array<{ id: string; displayName: string }>;
  onAssignGroomer?: (appointmentId: string, groomerId: string | null) => void;
  /** B.1.5.2 operations that live outside this modal (message/note/payment
   *  modals, tel:, customer record, finance invoice, payments page,
   *  inventory restock) — the parent view dispatches them for real. */
  onRequestAction?: (actionKey: string, appointment: AppointmentItem) => void;
}> = ({ appointment, onClose, onUpdate, onShowToast, groomerList, onAssignGroomer }) => {
  // Dates come from the appointment's real starts_at (ISO) when present.
  const initialDate = appointment.startsAt
    ? appointment.startsAt.slice(0, 10)
    : (appointment.date && /^\d{4}-\d{2}-\d{2}$/.test(appointment.date) ? appointment.date : '');
  const initialTime = appointment.startsAt
    ? new Date(appointment.startsAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : (appointment.time || '10:30 AM');
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [selectedTime, setSelectedTime] = useState(initialTime);
  const [selectedGroomerId, setSelectedGroomerId] = useState<string>(
    (appointment as any).assignedGroomerId || ''
  );
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const rescheduleMut = useRescheduleAppointment();

  const timeSlots = [
    '8:30 AM', '9:00 AM', '10:00 AM', '10:30 AM',
    '11:30 AM', '1:00 PM', '2:00 PM', '2:30 PM', '3:30 PM', '4:00 PM'
  ];

  // Build an ISO timestamp from the yyyy-mm-dd date + 'h:mm AM/PM' slot.
  const toIso = (dateStr: string, timeStr: string): string | null => {
    const m = timeStr.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!dateStr || !m) return null;
    let hh = parseInt(m[1], 10) % 12;
    if (/pm/i.test(m[3])) hh += 12;
    const d = new Date(`${dateStr}T${String(hh).padStart(2, '0')}:${m[2]}:00`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  };

  const handleReschedule = () => {
    const iso = toIso(selectedDate, selectedTime);
    if (!iso) {
      setErrorText('Pick a valid date and time slot first.');
      return;
    }
    setIsSaving(true);
    setErrorText(null);
    // REAL: POST apt_reschedule → crm_appointments.starts_at/ends_at +
    // status history + a real confirmation email when the customer has
    // one on file. Local state only changes after the server confirms.
    rescheduleMut.mutate(
      { appointment_id: appointment.id, new_starts_at: iso } as never,
      {
        onSuccess: () => {
          const groomer = (groomerList || []).find((g) => g.id === selectedGroomerId);
          if (onAssignGroomer && selectedGroomerId !== ((appointment as any).assignedGroomerId || '')) {
            onAssignGroomer(appointment.id, selectedGroomerId || null);
          }
          const updated: AppointmentItem = {
            ...appointment,
            startsAt: iso,
            date: selectedDate,
            time: selectedTime,
            staffName: groomer?.displayName || appointment.staffName,
            status: 'Scheduled',
          };
          (updated as any).assignedGroomerId = selectedGroomerId || null;
          onUpdate(updated);
          setIsSaving(false);
          onShowToast(`Rescheduled ${appointment.petName} to ${selectedDate} at ${selectedTime} — a confirmation email is sent when the customer has one on file.`);
          onClose();
        },
        onError: (err: any) => {
          setIsSaving(false);
          setErrorText(err?.message || 'The reschedule could not be saved — the appointment was not moved.');
        },
      },
    );
  };

  return (
    <div>
      <div className="p-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-primary/5 text-primary">
            <CalendarIcon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Reschedule Appointment</h2>
            <p className="text-[13px] text-muted-foreground">Pick a new date, time slot, and groomer for {appointment.petName}</p>
          </div>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted/40 text-muted-foreground/70">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-4 text-[13px] max-h-[65vh] overflow-y-auto custom-scrollbar">
        <div className="p-3 bg-muted/40 border border-border rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-muted-foreground/70 block font-medium">Currently Scheduled:</span>
            <span className="font-semibold text-foreground">{appointment.date || '—'} at {appointment.time || '—'}</span>
          </div>
          <span className="text-[13px] px-2 py-0.5 bg-muted text-foreground font-semibold rounded-lg">
            {appointment.staffName || 'Unassigned'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-foreground font-semibold mb-1">New Date</label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-foreground font-semibold mb-1">Assigned Groomer</label>
            <select
              value={selectedGroomerId}
              onChange={(e) => setSelectedGroomerId(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary bg-card"
            >
              <option value="">Unassigned</option>
              {(groomerList || []).map((g) => (
                <option key={g.id} value={g.id}>{g.displayName}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-foreground font-semibold mb-1.5">Available Time Slots</label>
          <div className="grid grid-cols-5 gap-2">
            {timeSlots.map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => setSelectedTime(slot)}
                className={`py-2 px-1 text-center rounded-xl font-semibold transition cursor-pointer text-[13px] ${
                  selectedTime === slot
                    ? 'bg-primary text-white shadow-2xs'
                    : 'bg-muted/40 hover:bg-muted/40 text-foreground border border-border'
                }`}
              >
                {slot}
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 bg-primary/5/50 border border-primary/20 rounded-xl">
          <span className="font-semibold text-foreground">✉️ Confirmation email</span>
          <p className="text-[11px] text-muted-foreground">A reschedule confirmation email is sent automatically when {appointment.customerName || 'the customer'} has an email on file. (Text messaging isn&apos;t connected yet.)</p>
        </div>
        {errorText && (
          <div className="p-3 rounded-xl bg-destructive/5 border border-destructive/20 text-destructive text-[12px] font-medium">
            {errorText}
          </div>
        )}
      </div>

      <div className="p-4 border-t border-border flex items-center justify-end gap-2 bg-muted/40/50">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-muted-foreground hover:bg-muted/40 rounded-xl font-medium"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleReschedule}
          disabled={isSaving}
          className="px-5 py-2 bg-primary hover:bg-primary/90 text-white font-semibold rounded-xl shadow-2xs cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isSaving ? 'Saving…' : 'Confirm Reschedule'}
        </button>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------
   4. ADD-ON / SERVICE UPDATE MODAL CONTENT
-------------------------------------------------------------- */
const AddonServiceModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
  onUpdate: (appt: AppointmentItem) => void;
  onShowToast: (msg: string) => void;
}> = ({ appointment, onClose, onUpdate, onShowToast }) => {
  // REAL add-on catalog: crm_services rows flagged is_add_on, priced from
  // default_price. The old modal listed seven invented spa add-ons with
  // invented prices on a hardcoded $85 base and saved nothing.
  const [addons, setAddons] = useState<Array<{ id: string; name: string; price: number }>>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const basePrice = appointment.price ?? 0;

  useEffect(() => {
    let mounted = true;
    fetch('/api/admin/crm/services?limit=200')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!mounted) return;
        const rows = Array.isArray(d?.services) ? d.services : [];
        const onlyAddons = rows.filter((x: any) => x.isAddOn);
        setAddons(onlyAddons.map((x: any) => ({ id: String(x.id), name: String(x.name), price: Number(x.defaultPrice) || 0 })));
      })
      .catch(() => { if (mounted) setLoadFailed(true); });
    return () => { mounted = false; };
  }, []);

  const toggleAddon = (id: string) => {
    setSelectedAddons((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const addonsTotal = selectedAddons.reduce((sum, id) => {
    const addon = addons.find((a) => a.id === id);
    return sum + (addon ? addon.price : 0);
  }, 0);

  const finalTotal = basePrice + addonsTotal;

  // Each selected add-on becomes a real crm_appointment_services line via
  // apt_add_service (server snapshots the price and raises the total).
  const handleSave = async () => {
    if (isSaving || selectedAddons.length === 0) return;
    setIsSaving(true);
    setErrorText(null);
    let lastTotal = finalTotal;
    let lastNames = appointment.serviceName;
    for (const id of selectedAddons) {
      try {
        const res = await fetch('/api/admin/crm/appointments/actions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'apt_add_service', payload: { appointment_id: appointment.id, service_id: id } }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d?.ok) {
          setIsSaving(false);
          setErrorText(d?.error || 'An add-on could not be saved — check the appointment before retrying.');
          return;
        }
        lastTotal = Number(d.total);
        const addon = addons.find((a) => a.id === id);
        if (addon) lastNames = lastNames ? `${lastNames}, ${addon.name}` : addon.name;
      } catch (e: any) {
        setIsSaving(false);
        setErrorText(e?.message || 'An add-on could not be saved — check the appointment before retrying.');
        return;
      }
    }
    onUpdate({ ...appointment, price: lastTotal, serviceName: lastNames });
    onShowToast(`Add-ons saved for ${appointment.petName} — new total $${lastTotal.toFixed(2)}`);
    onClose();
  };

  return (
    <div>
      <div className="p-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-primary/5 text-primary">
            <PawPrint className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Add-on / Service Upgrades</h2>
            <p className="text-[13px] text-muted-foreground">Select add-on services for {appointment.petName} — saved as real service lines</p>
          </div>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted/40 text-muted-foreground/70">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-4 text-[13px] max-h-[60vh] overflow-y-auto custom-scrollbar">
        <div className="p-3 bg-muted/40 border border-border rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-muted-foreground/70 block font-medium">Base Grooming Package:</span>
            <span className="font-semibold text-foreground">{appointment.serviceName}</span>
          </div>
          <span className="font-semibold text-foreground text-sm">${basePrice.toFixed(2)}</span>
        </div>

        <div className="space-y-2">
          <span className="font-semibold text-foreground block text-[13px]">Select Add-ons:</span>
          {loadFailed ? (
            <p className="text-destructive">The add-on catalog could not be loaded — nothing can be added right now.</p>
          ) : addons.length === 0 ? (
            <p className="text-muted-foreground">No add-on services are configured in the service catalog yet. Add one under Services with the add-on flag and it will appear here.</p>
          ) : (
            addons.map((addon) => {
              const isChecked = selectedAddons.includes(addon.id);
              return (
                <div
                  key={addon.id}
                  onClick={() => toggleAddon(addon.id)}
                  className={`p-3 rounded-2xl border transition cursor-pointer flex items-center justify-between ${
                    isChecked
                      ? 'bg-primary/5/70 border-primary/20 text-primary'
                      : 'bg-card border-border hover:bg-muted/40 text-foreground'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div>
                      <span className="font-semibold block text-[13px]">{addon.name}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-[13px] text-foreground">+${addon.price.toFixed(2)}</span>
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => {}}
                      className="w-4 h-4 accent-purple-600 pointer-events-none"
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
        {errorText && (
          <div className="p-3 rounded-xl bg-destructive/5 border border-destructive/20 text-destructive text-[12px] font-medium">
            {errorText}
          </div>
        )}
      </div>

      <div className="p-4 border-t border-border flex items-center justify-between bg-muted/40/50">
        <div>
          <span className="text-[11px] text-muted-foreground/70 block">Total Appointment Value:</span>
          <span className="text-base font-extrabold text-primary">${finalTotal.toFixed(2)}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-muted-foreground hover:bg-muted/40 rounded-xl font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || selectedAddons.length === 0}
            className="px-5 py-2 bg-primary hover:bg-primary text-white font-semibold rounded-xl shadow-2xs cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSaving ? 'Saving…' : 'Apply Services'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------
   5. TAKE PAYMENT MODAL CONTENT
-------------------------------------------------------------- */
const TakePaymentModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
  onUpdate: (appt: AppointmentItem) => void;
  onShowToast: (msg: string) => void;
}> = ({ appointment, onClose, onUpdate, onShowToast }) => {
  // Real figures only — no invented price/deposit defaults. When the
  // appointment has no total on file the modal says so and refuses.
  const servicePrice = appointment.price ?? null;
  const amountPaid = appointment.amountPaid ?? appointment.depositAmount ?? 0;
  const [tipPercentage, setTipPercentage] = useState<number>(20);
  const [customTip, setCustomTip] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'cash' | 'contactless' | 'giftcard'>('card');
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const takePayment = useTakeAppointmentPayment();

  const subtotalBalance = servicePrice != null ? Math.max(0, servicePrice - amountPaid) : 0;
  const tipAmount = customTip !== ''
    ? (parseFloat(customTip) || 0)
    : ((servicePrice ?? 0) * tipPercentage) / 100;
  const finalAmountDue = subtotalBalance + tipAmount;

  const handleCharge = () => {
    if (servicePrice == null || finalAmountDue <= 0) return;
    setIsProcessing(true);
    setErrorText(null);
    // Real API call — records the counter payment in commerce_payments and
    // updates the appointment's amount_paid / outstanding on the server.
    takePayment.mutate(
      {
        appointment_id: appointment.id,
        amount_cents: Math.round(finalAmountDue * 100),
        payment_method: paymentMethod,
        tip_cents: Math.round(tipAmount * 100),
      } as never,
      {
        onSuccess: (data: any) => {
          const outstanding = typeof data?.outstanding === 'number' ? data.outstanding : 0;
          onUpdate({
            ...appointment,
            amountPaid: typeof data?.amountPaid === 'number' ? data.amountPaid : amountPaid + finalAmountDue,
            outstandingAmount: outstanding,
            paymentStatus: outstanding <= 0 ? 'Paid in Full' : 'Deposit Paid',
          });
          setIsProcessing(false);
          onShowToast(`Recorded $${finalAmountDue.toFixed(2)} payment for ${appointment.petName}${data?.paymentNumber ? ` (${data.paymentNumber})` : ''}.`);
          onClose();
        },
        onError: (err: any) => {
          // HONEST: nothing was recorded. No local "Paid in Full" fake.
          setIsProcessing(false);
          setErrorText(err?.message || 'The payment could not be recorded — nothing was saved. Try again.');
        },
      },
    );
  };

  return (
    <div>
      <div className="p-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-success/10 text-success">
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Checkout &amp; Take Payment</h2>
            <p className="text-[13px] text-muted-foreground">Process balance for {appointment.petName} ({appointment.customerName || 'Client'})</p>
          </div>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted/40 text-muted-foreground/70">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-4 text-[13px] max-h-[65vh] overflow-y-auto custom-scrollbar">
        {/* Invoice Summary Box */}
        <div className="p-4 bg-muted/40 border border-border rounded-2xl space-y-2">
          <div className="flex justify-between text-muted-foreground">
            <span>{appointment.serviceName} Base Price</span>
            <span className="font-semibold text-foreground">{servicePrice != null ? `$${servicePrice.toFixed(2)}` : '—'}</span>
          </div>
          <div className="flex justify-between text-success">
            <span>Already Paid</span>
            <span className="font-semibold">-${amountPaid.toFixed(2)}</span>
          </div>
          <div className="border-t border-border pt-2 flex justify-between font-semibold text-foreground">
            <span>Balance Remaining</span>
            <span>{servicePrice != null ? `$${subtotalBalance.toFixed(2)}` : '—'}</span>
          </div>
        </div>
        {servicePrice == null && (
          <div className="p-3 rounded-xl bg-destructive/5 border border-destructive/20 text-destructive text-[12px] font-medium">
            This appointment has no total on file — set a price on the appointment before recording a payment.
          </div>
        )}
        {errorText && (
          <div className="p-3 rounded-xl bg-destructive/5 border border-destructive/20 text-destructive text-[12px] font-medium">
            {errorText}
          </div>
        )}

        {/* Tip Selector */}
        <div>
          <label className="block text-foreground font-semibold mb-2">Add Groomer Tip</label>
          <div className="grid grid-cols-4 gap-2">
            {[15, 20, 25, 0].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => {
                  setTipPercentage(pct);
                  setCustomTip('');
                }}
                className={`py-2 text-center rounded-xl font-semibold transition cursor-pointer text-[13px] ${
                  customTip === '' && tipPercentage === pct
                    ? 'bg-success text-white shadow-2xs'
                    : 'bg-muted/40 hover:bg-muted/40 text-foreground border border-border'
                }`}
              >
                {pct === 0 ? 'No Tip' : `${pct}% ($${(((servicePrice ?? 0) * pct) / 100).toFixed(2)})`}
              </button>
            ))}
          </div>
        </div>

        {/* Payment Method */}
        <div>
          <label className="block text-foreground font-semibold mb-2">Payment Method</label>
          <p className="text-[11px] text-muted-foreground/80 mb-2">Records a payment taken at the counter. To charge a card now, use the register (POS).</p>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setPaymentMethod('card')}
              className={`p-2.5 rounded-xl border font-semibold flex flex-col items-center gap-1 transition cursor-pointer ${
                paymentMethod === 'card'
                  ? 'border-success/30 bg-success/10 text-success'
                  : 'border-border bg-card hover:bg-muted/40 text-foreground'
              }`}
            >
              <CreditCard className="w-4 h-4" />
              <span>Card (recorded)</span>
            </button>
            <button
              type="button"
              onClick={() => setPaymentMethod('contactless')}
              className={`p-2.5 rounded-xl border font-semibold flex flex-col items-center gap-1 transition cursor-pointer ${
                paymentMethod === 'contactless'
                  ? 'border-success/30 bg-success/10 text-success'
                  : 'border-border bg-card hover:bg-muted/40 text-foreground'
              }`}
            >
              <PawPrint className="w-4 h-4" />
              <span>Apple / Google Pay (recorded)</span>
            </button>
            <button
              type="button"
              onClick={() => setPaymentMethod('cash')}
              className={`p-2.5 rounded-xl border font-semibold flex flex-col items-center gap-1 transition cursor-pointer ${
                paymentMethod === 'cash'
                  ? 'border-success/30 bg-success/10 text-success'
                  : 'border-border bg-card hover:bg-muted/40 text-foreground'
              }`}
            >
              <DollarSign className="w-4 h-4" />
              <span>Cash</span>
            </button>
          </div>
        </div>
      </div>

      <div className="p-4 border-t border-border flex items-center justify-between bg-muted/40/50">
        <div>
          <span className="text-[11px] text-muted-foreground/70 block">Total Due:</span>
          <span className="text-xl font-extrabold text-success">${finalAmountDue.toFixed(2)}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-muted-foreground hover:bg-muted/40 rounded-xl font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isProcessing || servicePrice == null || finalAmountDue <= 0}
            onClick={handleCharge}
            className="px-6 py-2.5 bg-success hover:bg-success text-white font-semibold rounded-xl shadow-2xs cursor-pointer transition flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isProcessing ? 'Recording...' : `Record $${finalAmountDue.toFixed(2)}`}
          </button>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------
   6. SEND MESSAGE MODAL CONTENT
-------------------------------------------------------------- */
const SendMessageModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
  onUpdate: (appt: AppointmentItem) => void;
  onShowToast: (msg: string) => void;
}> = ({ appointment, onClose, onUpdate, onShowToast }) => {
  // Email is the only connected channel — it sends for real through
  // POST /api/admin/crm/actions (crm_send_message → Resend) and lands in
  // the customer's message history. SMS has NO provider in this platform:
  // the tab stays visible (designed surface) but is gated honestly.
  const [channel, setChannel] = useState<'sms' | 'email'>('email');
  const [template, setTemplate] = useState('ready-pickup');
  const [isSending, setIsSending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [messageText, setMessageText] = useState(
    `Hi ${appointment.customerName || 'Pet Parent'}! 🐾 ${appointment.petName} is completely finished and looking fabulous! Ready for pickup at All About Pawz salon.`
  );

  const handleTemplateSelect = (type: string) => {
    setTemplate(type);
    if (type === 'ready-pickup') {
      setMessageText(`Hi ${appointment.customerName || 'Pet Parent'}! 🐾 ${appointment.petName} is finished and looking fabulous! Ready for pickup at All About Pawz salon.`);
    } else if (type === 'reminder') {
      setMessageText(`Reminder: ${appointment.petName}'s grooming appointment is scheduled for ${appointment.date || 'its booked date'} at ${appointment.time || ''}. Reply to this email or call us to reschedule.`);
    } else if (type === 'progress') {
      setMessageText(`Quick update: ${appointment.petName} is in the bath with ${appointment.staffName || 'your groomer'} and doing great! We'll message again when drying and scissor work is complete.`);
    }
  };

  const handleSend = async () => {
    if (channel === 'sms') {
      setErrorText("Text messaging isn't connected yet — no SMS provider is configured. Switch to Email to send for real.");
      return;
    }
    const customerId = appointment.customerId;
    if (!customerId) {
      setErrorText("This appointment isn't linked to a customer record, so there's no one to send to.");
      return;
    }
    if (!messageText.trim()) {
      setErrorText('Write a message first.');
      return;
    }
    setIsSending(true);
    setErrorText(null);
    try {
      const res = await fetch('/api/admin/crm/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'crm_send_message',
          payload: {
            customer_id: customerId,
            channel: 'email',
            subject: `Message about ${appointment.petName}'s visit`,
            body: messageText,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorText(data?.error || 'The message could not be sent — nothing was delivered.');
        setIsSending(false);
        return;
      }
      onShowToast(`Email sent to ${appointment.customerName || 'customer'}${appointment.customerEmail ? ` (${appointment.customerEmail})` : ''}`);
      onClose();
    } catch (e: any) {
      setErrorText(e?.message || 'The message could not be sent — nothing was delivered.');
      setIsSending(false);
    }
  };

  return (
    <div>
      <div className="p-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-primary/5 text-primary">
            <Send className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Send Customer Message</h2>
            <p className="text-[13px] text-muted-foreground">Email {appointment.customerName || 'Client'} — messages are logged on the customer&apos;s record</p>
          </div>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted/40 text-muted-foreground/70">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-4 text-[13px]">
        <div className="flex rounded-xl bg-muted/40 p-1 font-semibold text-muted-foreground">
          <button
            type="button"
            onClick={() => setChannel('sms')}
            className={`flex-1 py-1.5 rounded-lg transition cursor-pointer text-center ${
              channel === 'sms' ? 'bg-card text-primary shadow-2xs font-semibold' : 'hover:text-foreground'
            }`}
          >
            📱 SMS Text Message ({appointment.customerPhone || 'No phone on file'})
          </button>
          <button
            type="button"
            onClick={() => setChannel('email')}
            className={`flex-1 py-1.5 rounded-lg transition cursor-pointer text-center ${
              channel === 'email' ? 'bg-card text-primary shadow-2xs font-semibold' : 'hover:text-foreground'
            }`}
          >
            ✉️ Email Notification
          </button>
        </div>

        <div>
          <label className="block text-foreground font-semibold mb-1.5">Quick Message Templates</label>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => handleTemplateSelect('ready-pickup')}
              className={`p-2 rounded-xl border text-left font-semibold transition cursor-pointer ${
                template === 'ready-pickup' ? 'border-primary bg-primary/5 text-primary' : 'border-border hover:bg-muted/40'
              }`}
            >
              🎉 Ready for Pickup
            </button>
            <button
              type="button"
              onClick={() => handleTemplateSelect('reminder')}
              className={`p-2 rounded-xl border text-left font-semibold transition cursor-pointer ${
                template === 'reminder' ? 'border-primary bg-primary/5 text-primary' : 'border-border hover:bg-muted/40'
              }`}
            >
              ⏰ Appointment Reminder
            </button>
            <button
              type="button"
              onClick={() => handleTemplateSelect('progress')}
              className={`p-2 rounded-xl border text-left font-semibold transition cursor-pointer ${
                template === 'progress' ? 'border-primary bg-primary/5 text-primary' : 'border-border hover:bg-muted/40'
              }`}
            >
              🛁 Bathing in Progress
            </button>
          </div>
        </div>

        <div>
          <label className="block text-foreground font-semibold mb-1">Message Content</label>
          <textarea
            rows={4}
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary text-foreground"
          />
          <div className="flex justify-between text-[11px] text-muted-foreground/70 mt-1">
            <span>{channel === 'email' ? `Sends to ${appointment.customerEmail || 'the email on the customer record'}` : 'Text messaging is not connected yet'}</span>
            <span>{messageText.length} characters</span>
          </div>
        </div>
        {channel === 'sms' && (
          <div className="p-3 rounded-xl bg-warning/10 border border-warning/30 text-warning text-[12px] font-medium">
            Text messaging isn&apos;t connected yet — this platform has no SMS provider. Switch to Email above to send for real; the email is delivered and logged on the customer&apos;s record.
          </div>
        )}
        {errorText && (
          <div className="p-3 rounded-xl bg-destructive/5 border border-destructive/20 text-destructive text-[12px] font-medium">
            {errorText}
          </div>
        )}
      </div>

      <div className="p-4 border-t border-border flex items-center justify-end gap-2 bg-muted/40/50">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-muted-foreground hover:bg-muted/40 rounded-xl font-medium"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSend}
          disabled={isSending}
          className="px-5 py-2 bg-primary hover:bg-primary/90 text-white font-semibold rounded-xl shadow-2xs cursor-pointer transition flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{isSending ? 'Sending…' : channel === 'sms' ? 'Send Message' : 'Send Email'}</span>
        </button>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------
   7. ADD NOTE MODAL CONTENT
-------------------------------------------------------------- */
const AddNoteModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
  onUpdate: (appt: AppointmentItem) => void;
  onShowToast: (msg: string) => void;
}> = ({ appointment, onClose, onUpdate, onShowToast }) => {
  const [noteText, setNoteText] = useState('');
  const [noteType, setNoteType] = useState<'internal' | 'behavioral' | 'medical'>('internal');
  const [isSaving, setIsSaving] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const tags = [
    'Matting behind ears',
    'Nervous with high-velocity dryer',
    'Use hypoallergenic shampoo only',
    'Loves belly rubs & lick mats',
    'Needs 2-person hold for nails',
  ];

  const handleAddTag = (tag: string) => {
    setNoteText((prev) => (prev ? `${prev}, ${tag}` : tag));
  };

  // REAL persistence: POST crm_add_note → a crm_notes row keyed to the
  // customer + this appointment (the same table the profile notes use).
  // Tree note types (B.1.18): internal stays 'internal'; behavioral and
  // medical are pet-handling notes in the DB CHECK set ('pet_handling'),
  // pinned so they surface at check-in.
  const handleSaveNote = async () => {
    if (!noteText.trim() || isSaving) return;
    const customerId = appointment.customerId;
    if (!customerId) {
      setErrorText("This appointment isn't linked to a customer record, so the note has nowhere to land.");
      return;
    }
    setIsSaving(true);
    setErrorText(null);
    try {
      const res = await fetch('/api/admin/crm/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'crm_add_note',
          payload: {
            customer_id: customerId,
            appointment_id: appointment.id,
            note_type: noteType === 'internal' ? 'internal' : 'pet_handling',
            body: noteText.trim(),
            is_pinned: noteType !== 'internal',
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorText(data?.error || 'The note could not be saved — nothing was written.');
        setIsSaving(false);
        return;
      }
      const combinedNotes = appointment.notes ? `${appointment.notes} | [${noteType.toUpperCase()}]: ${noteText.trim()}` : `[${noteType.toUpperCase()}]: ${noteText.trim()}`;
      onUpdate({ ...appointment, notes: combinedNotes });
      onShowToast(`Note saved to ${appointment.petName}'s file`);
      onClose();
    } catch (e: any) {
      setErrorText(e?.message || 'The note could not be saved — nothing was written.');
      setIsSaving(false);
    }
  };

  return (
    <div>
      <div className="p-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-primary/5 text-primary">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Add File Note</h2>
            <p className="text-[13px] text-muted-foreground">Record staff observations, handling flags, or styling details</p>
          </div>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted/40 text-muted-foreground/70">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-4 text-[13px]">
        <div>
          <label className="block text-foreground font-semibold mb-1.5">Note Classification</label>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setNoteType('internal')}
              className={`p-2 rounded-xl border text-center font-semibold transition cursor-pointer ${
                noteType === 'internal' ? 'border-primary bg-primary/5 text-primary' : 'border-border hover:bg-muted/40'
              }`}
            >
              📝 Staff / Internal
            </button>
            <button
              type="button"
              onClick={() => setNoteType('behavioral')}
              className={`p-2 rounded-xl border text-center font-semibold transition cursor-pointer ${
                noteType === 'behavioral' ? 'border-warning/30 bg-warning/10 text-warning' : 'border-border hover:bg-muted/40'
              }`}
            >
              ⚠️ Behavioral Flag
            </button>
            <button
              type="button"
              onClick={() => setNoteType('medical')}
              className={`p-2 rounded-xl border text-center font-semibold transition cursor-pointer ${
                noteType === 'medical' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-border hover:bg-muted/40'
              }`}
            >
              🩺 Medical / Skin
            </button>
          </div>
        </div>

        <div>
          <label className="block text-foreground font-semibold mb-1">Quick Select Tags</label>
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => handleAddTag(tag)}
                className="px-2.5 py-1 bg-muted/40 hover:bg-muted text-foreground rounded-lg text-[11px] font-medium transition cursor-pointer"
              >
                + {tag}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-foreground font-semibold mb-1">Note Details</label>
          <textarea
            rows={3}
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Type notes regarding coat, blade length, pet temperament, or owner instructions..."
            className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary text-foreground"
          />
        </div>
        {errorText && (
          <div className="p-3 rounded-xl bg-destructive/5 border border-destructive/20 text-destructive text-[12px] font-medium">
            {errorText}
          </div>
        )}
      </div>

      <div className="p-4 border-t border-border flex items-center justify-end gap-2 bg-muted/40/50">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-muted-foreground hover:bg-muted/40 rounded-xl font-medium"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSaveNote}
          disabled={isSaving}
          className="px-5 py-2 bg-primary hover:bg-primary/90 text-white font-semibold rounded-xl shadow-2xs cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isSaving ? 'Saving…' : 'Save Note to File'}
        </button>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------
   8. PRINT CHECKOUT SHEET MODAL CONTENT
-------------------------------------------------------------- */
const PrintCheckoutSheetModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
}> = ({ appointment, onClose }) => {
  // Print a standalone checkout-sheet document on this device's printer
  // (print dialog) — not the admin screen behind the modal.
  const handlePrint = async () => {
    const tasks = ['Pre-Bath Brush Out', 'Warm Hydro-Bath & Shampoo', 'Tearless Facial Scrub', 'High-Velocity Blow Dry', 'Full Coat Scissor / Clip', 'Sanitary & Paw Pad Trim', 'Ear Cleaning & Plucking', 'Dremel Nail Grind'];
    const cell = 'border:1px solid #d1d5db;border-radius:8px;padding:8px;font-size:13px;';
    const label = 'display:block;font-size:10px;color:#6b7280;text-transform:uppercase;font-weight:600;';
    const ok = await openPrintDocument({
      docType: 'document',
      title: `Checkout Sheet ${appointment.appointmentNumber || appointment.id.slice(0, 8)}`,
      bodyHtml: `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:12px;">
          <div><h1 style="font-size:17px;margin:0;text-transform:uppercase;">All About Pawz Salon</h1>
          <p style="margin:2px 0 0;color:#666;font-size:11px;">Kennel &amp; Service Routing Sheet</p></div>
          <div style="text-align:right;"><span style="font-size:13px;font-weight:600;">${esc(appointment.appointmentNumber || appointment.id.slice(0, 8))}</span>
          <p style="margin:2px 0 0;color:#666;font-size:11px;">${esc(appointment.date || '—')} • ${esc(appointment.time || '—')}</p></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;background:#f9fafb;padding:12px;border-radius:10px;margin-top:14px;">
          <div><span style="${label}">Pet Name &amp; Breed</span><span style="font-weight:600;font-size:14px;">${esc(appointment.petName)} (${esc(appointment.breed)})</span></div>
          <div><span style="${label}">Owner &amp; Phone</span><span style="font-weight:600;font-size:13px;">${esc(appointment.customerName || 'Customer')} • ${esc(appointment.customerPhone || 'No phone on file')}</span></div>
          <div><span style="${label}">Assigned Groomer</span><span style="font-weight:600;font-size:13px;">${esc(appointment.staffName || 'Unassigned')}</span></div>
          <div><span style="${label}">Service Package</span><span style="font-weight:600;font-size:13px;">${esc(appointment.serviceName)}${appointment.price != null ? ` ($${appointment.price.toFixed(2)})` : ''}</span></div>
        </div>
        <p style="font-weight:600;font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:#666;margin:18px 0 8px;">Service Stage Checklist</p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          ${tasks.map((t) => `<div style="${cell}"><span style="display:inline-block;width:13px;height:13px;border:1.5px solid #9ca3af;border-radius:3px;margin-right:8px;vertical-align:-2px;"></span>${esc(t)}</div>`).join('')}
        </div>
        <div style="border-top:1px solid #e5e7eb;margin-top:18px;padding-top:12px;display:flex;justify-content:space-between;font-size:11px;color:#666;">
          <span>Groomer Initial: __________</span><span>Pickup Checked: __________</span>
        </div>`,
    });
    if (!ok) alert('Pop-ups are blocked — allow pop-ups for this site to print the checkout sheet.');
  };

  return (
    <div>
      <div className="p-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-muted/40 text-foreground">
            <Printer className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Grooming Intake &amp; Checkout Sheet</h2>
            <p className="text-[13px] text-muted-foreground">Printable salon service checklist &amp; kennel card</p>
          </div>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted/40 text-muted-foreground/70">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-4 text-[13px] max-h-[65vh] overflow-y-auto custom-scrollbar">
        {/* Printable Card Area */}
        <div className="p-5 bg-card border-2 border-border rounded-2xl space-y-4 font-sans text-foreground">
          <div className="flex justify-between items-start border-b border-border pb-3">
            <div>
              <h3 className="font-extrabold text-base uppercase tracking-tight">All About Pawz Salon</h3>
              <p className="text-[11px] text-muted-foreground">Kennel &amp; Service Routing Sheet</p>
            </div>
            <div className="text-right">
              <span className="tabular-nums text-[13px] font-semibold text-foreground">{appointment.appointmentNumber || appointment.id.slice(0, 8)}</span>
              <p className="text-[11px] text-muted-foreground">{appointment.date || '—'} • {appointment.time || '—'}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 bg-muted/40 p-3 rounded-xl">
            <div>
              <span className="text-[10px] text-muted-foreground/70 uppercase font-semibold block">Pet Name &amp; Breed</span>
              <span className="font-semibold text-sm text-foreground">{appointment.petName} ({appointment.breed})</span>
            </div>
            <div>
              <span className="text-[10px] text-muted-foreground/70 uppercase font-semibold block">Owner &amp; Phone</span>
              <span className="font-semibold text-[13px] text-foreground">{appointment.customerName || 'Customer'} • {appointment.customerPhone || 'No phone on file'}</span>
            </div>
            <div>
              <span className="text-[10px] text-muted-foreground/70 uppercase font-semibold block">Assigned Groomer</span>
              <span className="font-semibold text-[13px] text-foreground">{appointment.staffName || 'Unassigned'}</span>
            </div>
            <div>
              <span className="text-[10px] text-muted-foreground/70 uppercase font-semibold block">Service Package</span>
              <span className="font-semibold text-[13px] text-foreground">{appointment.serviceName}{appointment.price != null ? ` ($${appointment.price.toFixed(2)})` : ''}</span>
            </div>
          </div>

          <div className="space-y-2">
            <span className="font-semibold text-[13px] uppercase tracking-wider text-muted-foreground block">Service Stage Checklist</span>
            <div className="grid grid-cols-2 gap-2 text-[13px]">
              {['Pre-Bath Brush Out', 'Warm Hydro-Bath & Shampoo', 'Tearless Facial Scrub', 'High-Velocity Blow Dry', 'Full Coat Scissor / Clip', 'Sanitary & Paw Pad Trim', 'Ear Cleaning & Plucking', 'Dremel Nail Grind'].map((task) => (
                <label key={task} className="flex items-center gap-2 p-2 border border-border rounded-lg">
                  <div className="w-3.5 h-3.5 border border-border rounded-sm" />
                  <span>{task}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="border-t border-border pt-3 flex justify-between text-[11px] text-muted-foreground">
            <div>Groomer Initial: __________</div>
            <div>Pickup Checked: __________</div>
          </div>
        </div>
      </div>

      <div className="p-4 border-t border-border flex items-center justify-end gap-2 bg-muted/40/50">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-muted-foreground hover:bg-muted/40 rounded-xl font-medium"
        >
          Close
        </button>
        <button
          type="button"
          onClick={handlePrint}
          className="px-5 py-2 bg-card hover:bg-muted text-white font-semibold rounded-xl shadow-2xs cursor-pointer transition flex items-center gap-1.5"
        >
          <Printer className="w-4 h-4" />
          <span>Print Sheet Now</span>
        </button>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------
   9. PRINT INVOICE MODAL CONTENT
-------------------------------------------------------------- */
const PrintInvoiceModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
}> = ({ appointment, onClose }) => {
  // Print a standalone invoice document on this device's printer (print
  // dialog) — not the admin screen behind the modal.
  const handlePrint = async () => {
    const td = 'padding:7px 4px;border-bottom:1px solid #e5e7eb;font-size:13px;';
    const ok = await openPrintDocument({
      docType: 'document',
      title: `Invoice ${appointment.appointmentNumber || appointment.id.slice(0, 8)}`,
      bodyHtml: `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:12px;">
          <div><h1 style="font-size:17px;margin:0;">ALL ABOUT PAWZ</h1>
          <p style="margin:2px 0 0;color:#666;font-size:11px;">699 Waring Rd, Memphis, TN 38122</p>
          <p style="margin:0;color:#666;font-size:11px;">901-722-1114</p></div>
          <div style="text-align:right;"><span style="font-weight:600;">APPOINTMENT ${esc(appointment.appointmentNumber || `#${appointment.id.slice(0, 8).toUpperCase()}`)}</span>
          <p style="margin:2px 0 0;color:#666;font-size:11px;">Date: ${esc(appointment.date || '—')}</p>
          <p style="margin:4px 0 0;font-size:11px;font-weight:600;">${esc(appointment.paymentStatus || 'Deposit Paid')}</p></div>
        </div>
        <table style="width:100%;border-collapse:collapse;margin-top:14px;">
          <thead><tr style="color:#6b7280;font-size:10px;text-transform:uppercase;">
            <th style="text-align:left;padding:4px;">Description</th><th style="text-align:right;padding:4px;">Qty</th><th style="text-align:right;padding:4px;">Amount</th>
          </tr></thead>
          <tbody>
            <tr><td style="${td}font-weight:500;">${esc(appointment.serviceName)} (${esc(appointment.petName)} - ${esc(appointment.breed)})</td><td style="${td}text-align:right;">1</td><td style="${td}text-align:right;">${basePrice != null ? `$${basePrice.toFixed(2)}` : '—'}</td></tr>
            <tr><td style="${td}font-weight:500;">Amount Paid</td><td style="${td}text-align:right;">1</td><td style="${td}text-align:right;">-$${amountPaid.toFixed(2)}</td></tr>
          </tbody>
        </table>
        <div style="border-top:1px solid #e5e7eb;margin-top:12px;padding-top:10px;font-size:13px;">
          <div style="display:flex;justify-content:space-between;color:#555;"><span>Appointment Total:</span><span>${basePrice != null ? `$${basePrice.toFixed(2)}` : '—'}</span></div>
          ${tax != null ? `<div style="display:flex;justify-content:space-between;color:#555;"><span>Tax (as recorded):</span><span>$${tax.toFixed(2)}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;color:#555;"><span>Amount Paid:</span><span>-$${amountPaid.toFixed(2)}</span></div>
          <div style="display:flex;justify-content:space-between;font-weight:800;font-size:14px;border-top:1px solid #e5e7eb;margin-top:6px;padding-top:6px;"><span>Total Remaining:</span><span>${outstanding != null ? `$${outstanding.toFixed(2)}` : '—'}</span></div>
        </div>`,
    });
    if (!ok) alert('Pop-ups are blocked — allow pop-ups for this site to print the invoice.');
  };

  // Real figures only — the shop's real identity and the appointment's
  // own numbers. No invented address, tax ID, or 8.25% tax: tax comes
  // from crm_appointments.tax_total, and anything missing shows '—'.
  const basePrice = appointment.price ?? null;
  const amountPaid = appointment.amountPaid ?? appointment.depositAmount ?? 0;
  const tax = appointment.taxTotal ?? null;
  const outstanding = appointment.outstandingAmount ?? (basePrice != null ? Math.max(0, basePrice - amountPaid) : null);

  return (
    <div>
      <div className="p-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-muted/40 text-foreground">
            <Receipt className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Invoice &amp; Receipt</h2>
            <p className="text-[13px] text-muted-foreground">Itemized bill for {appointment.customerName || 'Client'}</p>
          </div>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted/40 text-muted-foreground/70">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-4 text-[13px] max-h-[65vh] overflow-y-auto custom-scrollbar">
        <div className="p-5 bg-card border border-border rounded-2xl space-y-4">
          <div className="flex justify-between items-start border-b border-border pb-3">
            <div>
              <h3 className="font-extrabold text-base text-primary">ALL ABOUT PAWZ</h3>
              <p className="text-[11px] text-muted-foreground">699 Waring Rd, Memphis, TN 38122</p>
              <p className="text-[11px] text-muted-foreground">901-722-1114</p>
            </div>
            <div className="text-right">
              <span className="font-semibold text-foreground">APPOINTMENT {appointment.appointmentNumber || `#${appointment.id.slice(0, 8).toUpperCase()}`}</span>
              <p className="text-[11px] text-muted-foreground">Date: {appointment.date || '—'}</p>
              <span className="inline-block mt-1 px-2 py-0.5 bg-success/10 text-success font-semibold rounded text-[10px]">
                {appointment.paymentStatus || 'Deposit Paid'}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-border text-muted-foreground/70 text-[10px] uppercase">
                  <th className="py-1">Description</th>
                  <th className="py-1 text-right">Qty</th>
                  <th className="py-1 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-foreground">
                <tr>
                  <td className="py-2 font-medium">{appointment.serviceName} ({appointment.petName} - {appointment.breed})</td>
                  <td className="py-2 text-right">1</td>
                  <td className="py-2 text-right tabular-nums">{basePrice != null ? `$${basePrice.toFixed(2)}` : '—'}</td>
                </tr>
                <tr>
                  <td className="py-2 font-medium">Amount Paid</td>
                  <td className="py-2 text-right">1</td>
                  <td className="py-2 text-right tabular-nums text-success">-${amountPaid.toFixed(2)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="border-t border-border pt-3 space-y-1 text-right">
            <div className="flex justify-between text-muted-foreground">
              <span>Appointment Total:</span>
              <span className="tabular-nums">{basePrice != null ? `$${basePrice.toFixed(2)}` : '—'}</span>
            </div>
            {tax != null && (
              <div className="flex justify-between text-muted-foreground">
                <span>Tax (as recorded):</span>
                <span className="tabular-nums">${tax.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-muted-foreground">
              <span>Amount Paid:</span>
              <span className="tabular-nums">-${amountPaid.toFixed(2)}</span>
            </div>
            <div className="flex justify-between font-extrabold text-sm text-foreground pt-1 border-t border-border">
              <span>Total Remaining:</span>
              <span className="tabular-nums text-success">{outstanding != null ? `$${outstanding.toFixed(2)}` : '—'}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="p-4 border-t border-border flex items-center justify-end gap-2 bg-muted/40/50">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-muted-foreground hover:bg-muted/40 rounded-xl font-medium"
        >
          Close
        </button>
        <button
          type="button"
          onClick={handlePrint}
          className="px-5 py-2 bg-primary hover:bg-primary/90 text-white font-semibold rounded-xl shadow-2xs cursor-pointer transition flex items-center gap-1.5"
        >
          <Printer className="w-4 h-4" />
          <span>Print / Save PDF</span>
        </button>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------
   10. CANCEL APPOINTMENT MODAL CONTENT
-------------------------------------------------------------- */
const CancelAppointmentModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
  onUpdate: (appt: AppointmentItem) => void;
  onShowToast: (msg: string) => void;
}> = ({ appointment, onClose, onUpdate, onShowToast }) => {
  const [reason, setReason] = useState('Customer Request');
  const [refundDeposit, setRefundDeposit] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const cancelMut = useCancelAppointment();

  const handleConfirmCancel = () => {
    setErrorText(null);
    // Real API call. The refund request is recorded in the cancellation
    // reason (the server stores it on the appointment + customer note);
    // the refund itself is issued from Payments — no automatic credit.
    const storedReason = refundDeposit ? `${reason} · Deposit refund requested` : reason;
    cancelMut.mutate(
      { appointment_id: appointment.id, reason: storedReason } as never,
      {
        onSuccess: () => {
          onUpdate({
            ...appointment,
            status: 'Canceled',
            notes: `${appointment.notes || ''} [Canceled: ${storedReason}]`,
          });
          onShowToast(`Appointment for ${appointment.petName} was canceled (${reason})${refundDeposit ? ' — deposit refund requested, issue it from Payments' : ''}`);
          onClose();
        },
        onError: (err: any) => {
          // HONEST: the cancellation did not save — no local fake cancel.
          setErrorText(err?.message || 'The cancellation could not be saved — the appointment is still active.');
        },
      },
    );
  };

  return (
    <div>
      <div className="p-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-destructive/5 text-destructive">
            <XCircle className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Cancel Appointment</h2>
            <p className="text-[13px] text-muted-foreground">Record cancellation for {appointment.petName}</p>
          </div>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted/40 text-muted-foreground/70">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-4 text-[13px]">
        <div>
          <label className="block text-foreground font-semibold mb-1">Cancellation Reason</label>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full px-3 py-2 border border-border rounded-xl focus:outline-none bg-card text-foreground"
          >
            <option>Customer Request / Change of Plans</option>
            <option>Pet Illness / Veterinary Quarantine</option>
            <option>Inclement Weather / Emergency</option>
            <option>Salon Staffing / Rescheduled by Salon</option>
            <option>Other</option>
          </select>
        </div>

        <label className="flex items-center gap-2 p-3 border border-border rounded-xl hover:bg-muted/40 cursor-pointer">
          <input
            type="checkbox"
            checked={refundDeposit}
            onChange={(e) => setRefundDeposit(e.target.checked)}
            className="w-4 h-4 accent-rose-600"
          />
          <div>
            <span className="font-semibold text-foreground">Request a deposit refund{appointment.depositAmount ? ` ($${appointment.depositAmount.toFixed(2)} on file)` : ''}</span>
            <p className="text-[11px] text-muted-foreground">Recorded with the cancellation. The refund itself is issued from Payments — this does not credit the card automatically.</p>
          </div>
        </label>
        {errorText && (
          <div className="p-3 rounded-xl bg-destructive/5 border border-destructive/20 text-destructive text-[12px] font-medium">
            {errorText}
          </div>
        )}
      </div>

      <div className="p-4 border-t border-border flex items-center justify-end gap-2 bg-muted/40/50">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-muted-foreground hover:bg-muted/40 rounded-xl font-medium"
        >
          Keep Appointment
        </button>
        <button
          type="button"
          onClick={handleConfirmCancel}
          className="px-5 py-2 bg-destructive hover:bg-destructive text-white font-semibold rounded-xl shadow-2xs cursor-pointer transition"
        >
          Confirm Cancellation
        </button>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------
   11. NO SHOW MODAL CONTENT
-------------------------------------------------------------- */
const NoShowModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
  onUpdate: (appt: AppointmentItem) => void;
  onShowToast: (msg: string) => void;
}> = ({ appointment, onClose, onUpdate, onShowToast }) => {
  const [chargeFee, setChargeFee] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const noShowMut = useMarkNoShow();

  const handleConfirmNoShow = () => {
    setErrorText(null);
    // Real API call. The forfeit request rides in the recorded reason;
    // deposit handling itself happens in Payments/Deposits.
    noShowMut.mutate(
      { appointment_id: appointment.id, reason: chargeFee ? 'No-show — deposit forfeit requested' : 'No-show' } as never,
      {
        onSuccess: () => {
          onUpdate({ ...appointment, status: 'No Show' });
          onShowToast(`Marked ${appointment.petName} as No Show${chargeFee ? ' (deposit forfeit requested)' : ''}`);
          onClose();
        },
        onError: (err: any) => {
          // HONEST: the no-show did not save — no local fake status.
          setErrorText(err?.message || 'The no-show could not be saved — the appointment is unchanged.');
        },
      },
    );
  };

  return (
    <div>
      <div className="p-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-warning/10 text-warning">
            <UserMinus className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Mark as No Show</h2>
            <p className="text-[13px] text-muted-foreground">Client did not arrive for scheduled slot</p>
          </div>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted/40 text-muted-foreground/70">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-4 text-[13px]">
        <div className="p-3 bg-warning/10 border border-warning/20 rounded-xl text-warning">
          <p className="font-semibold">No-Show Policy Enforcement</p>
          <p className="text-[11px] mt-0.5">
            Marking an appointment as No Show updates customer attendance records and releases the grooming station.
          </p>
        </div>

        <label className="flex items-center gap-2 p-3 border border-border rounded-xl hover:bg-muted/40 cursor-pointer">
          <input
            type="checkbox"
            checked={chargeFee}
            onChange={(e) => setChargeFee(e.target.checked)}
            className="w-4 h-4 accent-amber-600"
          />
          <div>
            <span className="font-semibold text-foreground">Request deposit forfeit{appointment.depositAmount ? ` ($${appointment.depositAmount.toFixed(2)} on file)` : ''}</span>
            <p className="text-[11px] text-muted-foreground">Recorded with the no-show. Deposit handling is done in Payments/Deposits — nothing is charged here.</p>
          </div>
        </label>
        {errorText && (
          <div className="p-3 rounded-xl bg-destructive/5 border border-destructive/20 text-destructive text-[12px] font-medium">
            {errorText}
          </div>
        )}
      </div>

      <div className="p-4 border-t border-border flex items-center justify-end gap-2 bg-muted/40/50">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-muted-foreground hover:bg-muted/40 rounded-xl font-medium"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleConfirmNoShow}
          className="px-5 py-2 bg-warning hover:bg-warning text-white font-semibold rounded-xl shadow-2xs cursor-pointer transition"
        >
          Confirm No Show
        </button>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------
   12. DELETE CONFIRMATION MODAL CONTENT
-------------------------------------------------------------- */
const DeleteConfirmationModalContent: React.FC<{
  appointment: AppointmentItem;
  onClose: () => void;
  onDelete: (id: string) => void;
  onShowToast: (msg: string) => void;
}> = ({ appointment, onClose, onDelete, onShowToast }) => {
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  // REAL delete: DELETE /api/admin/crm/appointments/[id] removes the row
  // server-side first; the local list updates only on success. (The old
  // handler only filtered local state and claimed a permanent delete.)
  const handleDelete = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    setErrorText(null);
    try {
      const res = await fetch(`/api/admin/crm/appointments/${appointment.id}`, { method: 'DELETE' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d?.error) {
        setIsDeleting(false);
        setErrorText(d?.error || 'The appointment could not be deleted — it is still on the schedule.');
        return;
      }
      onDelete(appointment.id);
      onShowToast(`Deleted appointment for ${appointment.petName}`);
      onClose();
    } catch (e: any) {
      setIsDeleting(false);
      setErrorText(e?.message || 'The appointment could not be deleted — it is still on the schedule.');
    }
  };

  return (
    <div>
      <div className="p-5 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-destructive/5 text-destructive">
            <Trash2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Delete Appointment</h2>
            <p className="text-[13px] text-muted-foreground">Permanent removal confirmation</p>
          </div>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted/40 text-muted-foreground/70">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-3 text-[13px]">
        <p className="text-foreground text-sm">
          Are you sure you want to permanently delete the appointment for <strong className="text-foreground">{appointment.petName}</strong> scheduled on {appointment.date || '—'} at {appointment.time || '—'}?
        </p>
        <p className="text-destructive font-semibold text-[13px]">
          ⚠️ This action is irreversible and will remove all associated station bookings.
        </p>
      </div>

      {errorText && (
        <div className="px-6 pb-2">
          <div className="p-3 rounded-xl bg-destructive/5 border border-destructive/20 text-destructive text-[12px] font-medium">{errorText}</div>
        </div>
      )}
      <div className="p-4 border-t border-border flex items-center justify-end gap-2 bg-muted/40/50">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-muted-foreground hover:bg-muted/40 rounded-xl font-medium"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleDelete}
          disabled={isDeleting}
          className="px-5 py-2 bg-destructive hover:bg-destructive text-white font-semibold rounded-xl shadow-2xs cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isDeleting ? 'Deleting…' : 'Delete Appointment'}
        </button>
      </div>
    </div>
  );
};
