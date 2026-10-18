'use client';

// Employee · Policies — the policy list accordion. The policies arrive as
// server-rendered props from the compiled document library
// (src/lib/library/reading); this island owns only the open/closed state
// and never fetches document content.

import { useState } from 'react';
import { ChevronDown, FileText, ScrollText } from 'lucide-react';
import { DocumentBody } from '@/components/documents/document-body';
import { cn } from '@/lib/utils';

export interface EmployeePolicyItem {
  slug: string;
  title: string;
  body: string;
}

export function PolicyAccordion({ policies }: { policies: EmployeePolicyItem[] }) {
  const [openSlug, setOpenSlug] = useState<string | null>(null);

  if (policies.length === 0) {
    return (
      <div className="bg-card border border-border rounded-xl shadow-card p-8 text-center">
        <ScrollText className="size-8 mx-auto text-muted-foreground/50" />
        <p className="text-[14px] font-medium text-foreground mt-3">No published policies</p>
        <p className="text-[13px] text-muted-foreground mt-1">
          When management publishes a policy, it appears here.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden divide-y divide-border">
      {policies.map((p) => {
        const open = openSlug === p.slug;
        return (
          <div key={p.slug}>
            <button
              onClick={() => setOpenSlug(open ? null : p.slug)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/30 transition-colors cursor-pointer"
            >
              <div className="size-9 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                <FileText className="size-4" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-medium text-foreground truncate">{p.title}</p>
              </div>
              <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
            </button>
            {open && (
              <div className="px-4 pb-4 pl-16">
                <DocumentBody body={p.body} tone="portal" />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
