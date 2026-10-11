import { EnrollingSoon } from '@/components/learn/enrolling-soon';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Learning Center — Enrolling Soon | All About Pawz',
  robots: { index: false },
};

export default function SignInPage() {
  return <EnrollingSoon />;
}
