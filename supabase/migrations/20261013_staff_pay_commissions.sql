-- Staff pay profiles + commission engine (Sunny's design, 2026-10-13)
--
-- The rate lives ON the staff profile (crm_staff): pay_type + hourly_rate /
-- salary_amount already exist; this adds the two missing profile fields:
--   commission_rate — percent of service price (50 = 50%), matching
--                     crm_commission_entries.rate_percent semantics.
--   salary_period   — the period salary_amount is expressed in. NULL means
--                     'annual' (the payroll engine's historical behavior:
--                     salary_amount × period days / 365).
-- Pay types (validated in the API layer, crm_staff.pay_type stays plain text):
--   hourly | salary | commission | salary_plus_commission | hourly_plus_commission
--
-- Commissions accrue into the EXISTING ledger, crm_commission_entries
-- (entry_type 'earned', status 'pending' → 'paid' + payroll_run_id set when a
-- payroll run pays them). No new ledger table.
--
-- payroll_run_items gains commission_amount so a run item can carry the
-- commission portion of gross as its own figure (gross_wages includes it).

ALTER TABLE public.crm_staff
  ADD COLUMN IF NOT EXISTS commission_rate numeric,
  ADD COLUMN IF NOT EXISTS salary_period text;

ALTER TABLE public.payroll_run_items
  ADD COLUMN IF NOT EXISTS commission_amount numeric NOT NULL DEFAULT 0;

-- Dedupe safety for service-level accrual: one 'earned' entry per
-- (tenant, appointment, service, staff). NULL-service lines (whole-appointment
-- fallback) rely on the accrual helper's existence check.
CREATE UNIQUE INDEX IF NOT EXISTS crm_commission_entries_accrual_uniq
  ON public.crm_commission_entries (tenant_id, appointment_id, service_id, staff_id)
  WHERE entry_type = 'earned' AND status <> 'void'
    AND appointment_id IS NOT NULL AND service_id IS NOT NULL;

-- The ledger's payroll_run_id FK pointed at acct_payroll_runs — a legacy
-- accounting table with ZERO rows that no code writes. The live payroll
-- engine writes public.payroll_runs, so a run paying commissions could
-- never stamp the link (the UPDATE would violate the FK and roll the run
-- back). Repoint the FK at the table that actually holds runs; same
-- ON DELETE SET NULL behavior, no data moves (both tables' referencing
-- rows: crm_commission_entries is empty).
ALTER TABLE public.crm_commission_entries
  DROP CONSTRAINT crm_commission_entries_payroll_run_id_fkey,
  ADD CONSTRAINT crm_commission_entries_payroll_run_id_fkey
    FOREIGN KEY (payroll_run_id) REFERENCES public.payroll_runs (id) ON DELETE SET NULL;

-- Same class of defect on the run items themselves: payroll_run_items
-- .employee_id FK'd to payroll_employees (ZERO rows — a parallel registry
-- nothing writes), while the run engine inserts employee_id = crm_staff.id
-- (from payroll_timesheets) and the ACH route joins items back to
-- crm_staff on that id. As shipped, creating a run with ANY item would
-- violate the FK — which is why all 3 existing runs have 0 items.
-- Repoint at crm_staff, keeping ON DELETE CASCADE. payroll_run_items is
-- empty, so no data moves.
ALTER TABLE public.payroll_run_items
  DROP CONSTRAINT payroll_run_items_employee_id_fkey,
  ADD CONSTRAINT payroll_run_items_employee_id_fkey
    FOREIGN KEY (employee_id) REFERENCES public.crm_staff (id) ON DELETE CASCADE;
