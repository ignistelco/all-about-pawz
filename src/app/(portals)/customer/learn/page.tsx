'use client';

// Learn Courses — the customer account is also the learner account, so
// there is no separate Learning role. Enrollment opens when the LMS ships.
import { EnrollingSoon } from '@/components/learn/enrolling-soon';

export default function LearnCoursesPage() {
  return <EnrollingSoon inPortal />;
}
