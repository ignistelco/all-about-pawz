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

        // Today's appointments
        const apptRes = await fetch('/api/admin/crm/appointments?limit=10');
        const apptData = apptRes.ok ? await apptRes.json() : {};
        const appts = apptData.data || apptData.appointments || [];
        setAppointments(appts.map((a: any) => ({
          id: a.id,
          date: a.start_at ? new Date(a.start_at).toLocaleDateString() : '',
          time: a.start_at ? new Date(a.start_at).toLocaleTimeString() : '',
          customerName: a.customer_name || a.customerName || '',
          status: a.status || 'Scheduled',
        })));

        // Dashboard widgets: staff schedules, alerts, grooming records
        const widgetsRes = await fetch('/api/admin/dashboard/widgets');
        if (widgetsRes.ok) {
          const w = await widgetsRes.json();
          setStaffSchedules(w.staffSchedules || []);
          setAlerts(w.alerts || []);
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
      onToggleAppointmentStatus={(id) => {
        setAppointments((prev) =>
          prev.map((a) => (a.id === id ? { ...a, status: a.status === 'Scheduled' ? 'Confirmed' : 'Scheduled' } : a))
        );
      }}
    />
  );
}
