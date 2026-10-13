'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// The groomer appointments view lives at /employee/schedule (assigned
// appointments with check-in / lifecycle actions). This route redirects there
// so both nav entries land on the real schedule.
export default function GroomerAppointmentsPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/employee/schedule');
  }, [router]);
  return <div className="p-8"><p className="text-muted-foreground">Loading your appointments…</p></div>;
}
