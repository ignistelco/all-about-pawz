'use client';

import { AppointmentCalendar } from '@/components/pawz/AppointmentCalendar';

// Vet appointment calendar — your booked consults against your
// declared availability windows on one month grid. The workbench
// tables stay; this page is additive.
export default function VetCalendarPage() {
  return (
    <AppointmentCalendar
      endpoint="/api/telemed/calendar"
      title="My Calendar"
      intro="Your booked consults against your declared availability windows. Tap a day to see its consults and windows."
    />
  );
}
