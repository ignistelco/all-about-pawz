'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardView } from '@/components/pawz/DashboardView';
import type { DawgNavSection, KPIMetric, AppointmentItem } from '@/lib/types';

export default function DashboardPage() {
  const router = useRouter();
  const [metrics, setMetrics] = useState<KPIMetric[]>([]);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [staffSchedules, setStaffSchedules] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [groomingRecords, setGroomingRecords] = useState<any[]>([]);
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
        ]);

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
      bookingFunnel={[]}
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
