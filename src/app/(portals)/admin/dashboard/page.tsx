'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardView } from '@/components/pawz/DashboardView';
import type { DawgNavSection, KPIMetric, AppointmentItem, FunnelStage } from '@/lib/types';

export default function DashboardPage() {
  const router = useRouter();
  const [metrics, setMetrics] = useState<KPIMetric[]>([]);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [staffSchedules, setStaffSchedules] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [groomingRecords, setGroomingRecords] = useState<any[]>([]);
  const [bookingFunnel, setBookingFunnel] = useState<FunnelStage[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        // KPIs
        const kpiRes = await fetch('/api/admin/dashboard/kpis');
        const kpiData = kpiRes.ok ? await kpiRes.json() : {};
        const k = kpiData.data || {};
        setMetrics([
          { id: 'appt', label: "Today's Appointments", value: String(k.todayAppointments || 0), change: '', period: 'today', isPositive: true, iconName: 'calendar', colorTheme: 'purple' },
          { id: 'rev', label: "Today's Revenue", value: `$${Number(k.todayRevenue || 0).toFixed(2)}`, change: '', period: 'today', isPositive: true, iconName: 'currency-dollar', colorTheme: 'emerald' },
          { id: 'cust', label: 'New Customers (30d)', value: String(k.newCustomers30d || 0), change: '', period: '30 days', isPositive: true, iconName: 'user-plus', colorTheme: 'blue' },
          { id: 'inv', label: 'Low Inventory', value: String(k.lowInventoryCount || 0), change: '', period: '', isPositive: false, iconName: 'arrows-clockwise', colorTheme: 'amber' },
          // Rates are null when the 30-day denominator is 0 — the tile
          // then says "No data yet" instead of showing a fabricated 0%.
          { id: 'noshow', label: 'No-Show Rate (30d)', value: k.noShowRate30d != null ? `${k.noShowRate30d}%` : 'No data yet', change: '', period: k.noShowRate30d != null ? `${k.noShowCounts?.noShow ?? 0} of ${k.noShowCounts?.total ?? 0} appointments` : 'no rated appointments in 30 days', isPositive: false, iconName: 'user-plus', colorTheme: 'amber' },
          { id: 'rebook', label: 'Rebook Rate (30d)', value: k.rebookRate30d != null ? `${k.rebookRate30d}%` : 'No data yet', change: '', period: k.rebookRate30d != null ? `${k.rebookCounts?.rebookCustomers ?? 0} of ${k.rebookCounts?.totalCustomers ?? 0} customers rebooked` : 'no completed/confirmed customers in 30 days', isPositive: true, iconName: 'arrows-clockwise', colorTheme: 'blue' },
          // §1.1.8 / §1.1.9 — these two counts used to be computed only by
          // the orphaned /api/admin/dashboard route (no live consumer);
          // they now ride the kpis payload the dashboard actually fetches.
          { id: 'vax', label: 'Vaccinations Expiring (30d)', value: String(k.vaccinationsExpiring || 0), change: '', period: 'expiring within 30 days', isPositive: false, iconName: 'paw-print', colorTheme: 'amber' },
          { id: 'docs', label: 'Unsigned Documents', value: String(k.unsignedDocuments || 0), change: '', period: 'awaiting signature', isPositive: false, iconName: 'arrows-clockwise', colorTheme: 'rose' },
        ]);

        // Bookings funnel — real stages from the analytics action
        // (crm_funnel_events). Empty/zero stages stay empty: the card
        // renders its honest empty state instead of invented counts.
        try {
          const funnelNow = new Date();
          const funnelFrom = new Date(funnelNow.getTime() - 29 * 24 * 3600 * 1000);
          const funnelRes = await fetch('/api/admin/analytics/actions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'analytics_view_bookings_funnel',
              start_date: funnelFrom.toISOString().slice(0, 10),
              end_date: funnelNow.toISOString().slice(0, 10),
            }),
          });
          const funnelData = funnelRes.ok ? await funnelRes.json() : {};
          const stages = funnelData?.bookingsFunnel?.stages || [];
          const firstCount = stages.length > 0 ? Number(stages[0].count || 0) : 0;
          setBookingFunnel(stages.map((s: any) => ({
            stage: String(s.stage || '').replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase()),
            count: Number(s.count || 0),
            subtext: '',
            conversionPercent: firstCount > 0 ? `${((Number(s.count || 0) / firstCount) * 100).toFixed(1)}%` : '0.0%',
            bgClass: '',
            textClass: '',
          })));
        } catch { /* funnel stays empty — honest empty state */ }

        // Today's appointments — enriched list filtered to TODAY only.
        // (Previously this fetched the first 10 appointments of any date
        // and read a.start_at, a field that does not exist — the list
        // showed undated rows that were not today's at all.)
        const apptRes = await fetch('/api/admin/crm/appointments?enrich=1');
        const apptData = apptRes.ok ? await apptRes.json() : {};
        const allAppts = apptData.data || apptData.appointments || [];
        const todayKey = new Date().toDateString();
        const statusLabel = (s: string) => String(s || 'scheduled').replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase());
        setAppointments(
          allAppts
            .filter((a: any) => a.starts_at && new Date(a.starts_at).toDateString() === todayKey)
            .map((a: any) => ({
              id: a.id,
              date: new Date(a.starts_at).toLocaleDateString(),
              time: new Date(a.starts_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
              customerName: a.customer_name || '',
              customerId: a.customer_id || undefined,
              petName: a.pet_names || '—',
              breed: a.pet_breed || '',
              petEmoji: '🐾',
              serviceName: a.service_names || '',
              staffName: a.groomer_name || undefined,
              status: statusLabel(a.status),
              price: a.total != null ? Number(a.total) : undefined,
            })),
        );

        // Dashboard widgets: staff schedules, alerts, grooming records.
        // The widgets route returns its own shape (todayAppointments /
        // message+count / completed-appointment records) — adapt it to
        // the view's types here. Staff slot-level data has no real
        // source, so slots stay empty rather than invented.
        const widgetsRes = await fetch('/api/admin/dashboard/widgets');
        if (widgetsRes.ok) {
          const w = await widgetsRes.json();
          setStaffSchedules((w.staffSchedules || []).map((s: any) => ({
            id: s.id,
            name: s.name,
            role: s.role,
            initials: String(s.name || '?').split(/\s+/).map((p: string) => p[0]).slice(0, 2).join('').toUpperCase() || '?',
            slots: [],
            appointmentsCount: s.todayAppointments ?? 0,
            commissionRate: s.commissionRate ?? undefined,
          })));
          setAlerts((w.alerts || []).map((a: any) => ({
            id: a.id,
            type: a.type === 'inventory' ? 'inventory' : 'document',
            title: a.message,
            description: a.detail || '',
            count: a.count ?? 0,
            iconName: a.type === 'inventory' ? 'package' : 'file-text',
            bgIconColor: '',
            badgeBg: '',
            badgeText: '',
          })));
          setGroomingRecords(w.groomingRecords || []);
        }
      } catch {}
      setLoading(false);
    })();
  }, []);

  const navigate = (section: DawgNavSection) => {
    router.push(`/admin/${section === 'dashboard' ? 'dashboard' : section}`);
  };

  if (loading) return <div className="p-8">Loading dashboard...</div>;

  return (
    <DashboardView
      metrics={metrics}
      appointments={appointments}
      staffSchedules={staffSchedules}
      bookingFunnel={bookingFunnel}
      groomingRecords={groomingRecords}
      alerts={alerts}
      onNavigateSection={navigate}
      onOpenQuickAction={() => {}}
      // No onToggleAppointmentStatus: the previous handler flipped the
      // status in local state only (Scheduled↔Confirmed) without any API
      // write — a click that lied. Status changes happen on the
      // Appointments surface against the real actions route.
    />
  );
}
