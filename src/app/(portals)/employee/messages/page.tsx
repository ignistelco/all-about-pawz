'use client';

import { SupportIntake } from '@/components/pawz/SupportIntake';

// Employee support — files into the same Support Desk queue the admin
// works (requester_type 'employee'). The desk's replies land back here.
export default function EmployeeSupportPage() {
  return (
    <SupportIntake
      endpoint="/api/employee/support"
      title="Support"
      intro="Questions about your schedule, pay, the register, or anything else — file a ticket and the support team will work it from the Support Desk."
      defaultCategory="general"
      unlinkedMessage="Your sign-in isn't linked to a staff profile yet, so support can't attach tickets to you. Ask a manager to link your profile, then this page opens."
    />
  );
}
