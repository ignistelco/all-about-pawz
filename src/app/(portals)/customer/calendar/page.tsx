'use client';

import { AppointmentCalendar } from '@/components/pawz/AppointmentCalendar';

// Customer appointment calendar — the merged surface: vet consults,
// grooming appointments, and Learn events on one month grid. The list
// views (appointments, vet appointments, Learn calendar) stay as they
// were; this page is additive.
export default function CustomerCalendarPage() {
  return (
    <AppointmentCalendar
      endpoint="/api/customer/calendar"
      title="My Calendar"
      intro="Your vet consults, grooming appointments, and class events — one calendar. Tap a day to see its appointments."
    />
  );
}
