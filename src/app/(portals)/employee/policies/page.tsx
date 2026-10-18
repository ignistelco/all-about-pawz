// Employee · Policies (F4 policy list + H3 my acceptances, employee read
// leg). Reading is code (owner ruling 2026-10-18): this server component
// renders the policy list from the compiled document library
// (libraryPolicies()) — no runtime database fetch, no loading state for
// policy bodies. The signed-in employee's acceptance records are personal
// data, not document reading, so the acceptances panel remains a client
// fetch of /api/employee/policies (PolicyAcceptances renders only that
// response's acceptances). Read-only: policy authoring is admin-side.

import { PolicyAccordion } from '@/components/employee/policy-accordion';
import { PolicyAcceptances } from '@/components/employee/policy-acceptances';
import { libraryPolicies } from '@/lib/library/reading';

export default function EmployeePoliciesPage() {
  const policies = libraryPolicies().map((p) => ({
    slug: p.slug,
    title: p.title,
    body: p.body,
  }));

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Policies</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          The published policies for this shop — the same set customers see and the admin maintains.
        </p>
      </div>

      <PolicyAccordion policies={policies} />

      <PolicyAcceptances />
    </div>
  );
}
