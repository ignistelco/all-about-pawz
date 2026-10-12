'use client';

import { useState } from 'react';
import { Plus, Percent, BookOpenText, AlertCircle } from 'lucide-react';

export default function FeesPage() {
  const [notice, setNotice] = useState<string | null>(null);

  const addSchedule = () => {
    setNotice('Fee schedule creation is not yet available — the fee-management backend has not been configured.');
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Percent className="size-6" /> Fee Structure
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Marketplace fee schedules: referral fees, closing fees, and per-category rates.
          </p>
        </div>
        <button
          onClick={addSchedule}
          className="px-4 py-2 bg-ink text-white rounded-lg text-[13px] font-semibold flex items-center gap-2 cursor-pointer"
        >
          <Plus className="size-4" /> Add Fee Schedule
        </button>
      </div>

      {notice && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-3 text-[13px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <AlertCircle className="size-4 mt-0.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="bg-card border border-border rounded-xl p-12 text-center">
        <Percent className="size-10 mx-auto text-muted-foreground/40" />
        <p className="text-[14px] font-medium text-foreground mt-3">No fee schedules configured</p>
        <p className="text-[13px] text-muted-foreground mt-1">
          There are no fee schedules on record. Add one once the fee-management backend is configured.
        </p>
      </div>

      <div className="bg-card border border-border rounded-xl p-6">
        <h2 className="text-[15px] font-semibold text-foreground flex items-center gap-2">
          <BookOpenText className="size-5" /> Intended fee model
          <span className="text-[11px] font-medium text-muted-foreground bg-muted rounded-full px-2 py-0.5">
            Documentation — not live data
          </span>
        </h2>
        <p className="text-[13px] text-muted-foreground mt-2">
          The following describes the planned marketplace fee model for All About Pawz. None of these
          values are in effect — they are reference notes for when the fee backend is built.
        </p>
        <dl className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
          <div className="border border-border rounded-lg p-4">
            <dt className="font-semibold text-foreground">Referral fee</dt>
            <dd className="text-muted-foreground mt-1">
              A percentage of each order's item subtotal, paid by the seller to the marketplace.
              Planned to vary by product category (e.g. consumables vs. hard goods).
            </dd>
          </div>
          <div className="border border-border rounded-lg p-4">
            <dt className="font-semibold text-foreground">Closing fee</dt>
            <dd className="text-muted-foreground mt-1">
              A flat per-order fee charged on every completed marketplace order, in addition to
              the referral percentage.
            </dd>
          </div>
          <div className="border border-border rounded-lg p-4">
            <dt className="font-semibold text-foreground">Category rates</dt>
            <dd className="text-muted-foreground mt-1">
              Category-specific overrides of the default referral fee, so high-margin categories
              can carry different rates than regulated or low-margin ones.
            </dd>
          </div>
          <div className="border border-border rounded-lg p-4">
            <dt className="font-semibold text-foreground">Schedule versioning</dt>
            <dd className="text-muted-foreground mt-1">
              Fee schedules are meant to be versioned with effective dates, so changes apply
              to future orders without rewriting history on past ones.
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
