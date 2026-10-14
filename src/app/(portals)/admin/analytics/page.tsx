'use client';
import { AnalyticsView } from '@/components/pawz/AnalyticsView';
import { PlatformAnalyticsView } from '@/components/pawz/PlatformAnalyticsView';

// /admin/analytics — Admin tree §I ANALYTICS ADMIN (I1 Platform Metrics ·
// I2 Seller Analytics · I3 Customer Analytics · I4 explorer at
// /admin/analytics/explorer) stacked above the Master Tree B.9 salon
// report runner (AnalyticsView — the base that was already live, kept
// untouched below). AnalyticsView renders its own padded container, so
// this page no longer wraps it in one.
export default function AnalyticsPage() {
  return (
    <>
      <div className="flex flex-col w-full bg-background text-foreground p-4 pb-0">
        <PlatformAnalyticsView />
      </div>
      <AnalyticsView />
    </>
  );
}
