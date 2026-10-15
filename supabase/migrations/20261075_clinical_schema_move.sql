-- =====================================================================
-- 20261075 — CLINICAL SCHEMA MOVE (RECORD ONLY — DO NOT APPLY FROM FILE)
-- =====================================================================
-- EXECUTED LIVE 2026-10-14 (telemedicine ship turn, main 528fa94) via
-- Supabase Management API. Post-flight proof PASSED: 35/35 tables in
-- clinical, 196 rows (per-table counts identical to the pre-flight
-- census), RLS on all 35, FKs 41/41, policies 44 traveled + 16 added
-- (zero-policy family), zero anon/authenticated grants remain on any
-- clinical table, schema ACL = postgres + service_role only, PostgREST
-- exposes public + graphql_public only (PGRST106 on clinical),
-- match_triage_docs repointed to clinical.vet_knowledge_base,
-- pharmacy_audit_log immutability triggers added, and the master
-- tenant's telemed_video_settings row (Zoom plug, all four credential
-- values set) reads back intact in clinical. Evidence bundle:
-- telemed-ship-evidence/preflight.json + postflight.json.
-- =====================================================================
-- Per Sunny's standing schema ruling: schema changes execute DIRECTLY
-- against live Supabase (Management API) at the ship turn; this file is
-- the bookkeeping record of the move, prepared 2026-10-14 (assembly
-- prep, branch telemed-assembly-prep) for execution at the TELEMEDICINE
-- ship turn, in the SAME deploy event as the companion code repoint
-- commit (see appendix). Plan of record:
-- your_files/aapawz-docs/clinical-schema-isolation-plan.md (approved
-- 2026-10-14 ~13:14-13:32 CDT), grown by the ship-prep census below.
--
-- THE MOVE IN ONE LINE: 35 tables move public -> clinical via
-- ALTER TABLE ... SET SCHEMA. No table is dropped, emptied, renamed,
-- or re-created; no row is touched. Indexes, constraints (FKs in both
-- directions bind by OID), triggers, checks and RLS policies travel
-- with each table. Rollback is the same statements reversed.
--
-- SHIP-PREP CENSUS (firsthand, live, 2026-10-14 ~20:2x CDT):
--   - All 35 tables exist in public; RLS ENABLED on all 35.
--   - Row counts: consultation_sessions 0, prescriptions 0,
--     virtual_vcprs 0, triage_sessions 32, telemed_referrals 0,
--     vet_leads 0, consultation_payments 0, pharmacy_audit_log 0,
--     telemed_audit_log 3 (the permanent HIPAA probe rows),
--     telemed_session_assignments 0, telemed_incidents 0,
--     telemed_quality_flags 0, telemed_insurance_claims 0, vet_shifts 0,
--     veterinarians 0, veterinarian_licenses 0, vet_profiles 0,
--     pharmacy_profiles 0, vet_partner_applications 0,
--     pharmacy_partner_applications 0, vet_referrals 69,
--     state_vcpr_rules 51, vet_knowledge_base 8, triage_rate_limits 32,
--     telemed_vet_payouts 0, telemed_vet_tax_documents 0,
--     consultation_chat_transcripts 0, consultation_video_participants 0,
--     telemed_video_settings 1 (the master tenant's live Zoom plug),
--     telemed_cabinet_challenges 0, telemed_cabinet_credentials 0,
--     telemed_cabinet_devices 0, telemed_cabinet_files 0,
--     telemed_cabinet_grants 0, telemed_cabinet_unlocks 0.
--     TOTAL 196 rows. The post-flight proof re-runs these counts.
--   - Zero-policy tables (RLS on, no policy): SIXTEEN — the plan's five
--     (pharmacy_audit_log, pharmacy_partner_applications,
--     pharmacy_profiles, vet_partner_applications, vet_profiles) +
--     consultation_chat_transcripts, consultation_video_participants,
--     telemed_vet_payouts, telemed_vet_tax_documents,
--     telemed_video_settings + the six telemed_cabinet_* stores.
--     Step 6 gives each the family's uniform service-role policy.
--   - 39 FK constraints have their child table in the moving set; every
--     parent is either in the set or public.tenants (stays). The web
--     survives SET SCHEMA intact (OID-bound).
--   - Schema "clinical" does NOT exist yet (verified).
--   - telemed_video_settings DISPOSITION: IT TRAVELS. It is the
--     telemedicine provider-credential record (Zoom S2S + webhook
--     secret, write-only discipline) — the family's most sensitive
--     single row class-matches pharmacy_profiles' DEA numbers
--     (credentialing), and every reader is telemed-family code.
--
-- GROWTH FROM THE PLAN'S 24 (each addition is a designed clinical
-- store created after the plan was written):
--   + telemed_vet_payouts, telemed_vet_tax_documents      (20261062)
--   + telemed_video_settings                              (20261065)
--   + consultation_chat_transcripts,
--     consultation_video_participants                     (20261068)
--   + telemed_cabinet_challenges, telemed_cabinet_credentials,
--     telemed_cabinet_devices, telemed_cabinet_files,
--     telemed_cabinet_grants, telemed_cabinet_unlocks     (20261069)
-- STAYS in public per the plan: consultations (legacy marketing form).
-- =====================================================================

-- ---------------------------------------------------------------------
-- STEP 0 — PRE-FLIGHT SNAPSHOT (rollback paper trail; run at execution
-- and save the output with the ship record):
--   SELECT schemaname, tablename, policyname, cmd, roles, qual,
--          with_check FROM pg_policies
--    WHERE schemaname='public' AND tablename IN (<the 35>);
--   SELECT table_name, grantee, privilege_type
--     FROM information_schema.role_table_grants
--    WHERE table_schema='public' AND table_name IN (<the 35>);
--   + the row-count census above, re-run verbatim.
-- ---------------------------------------------------------------------

-- STEP 1 — THE SCHEMA
CREATE SCHEMA clinical;
COMMENT ON SCHEMA clinical IS
  'Clinical data class (telemedicine, tele-triage, credentialing, pharmacy): HIPAA-standard isolation per Sunny ruling 2026-10-14. Not exposed via PostgREST; no anon/authenticated USAGE.';

-- STEP 2 — THE MOVE (35 statements; order is irrelevant, OID-bound)
ALTER TABLE public.consultation_sessions          SET SCHEMA clinical;
ALTER TABLE public.prescriptions                  SET SCHEMA clinical;
ALTER TABLE public.virtual_vcprs                   SET SCHEMA clinical;
ALTER TABLE public.triage_sessions                 SET SCHEMA clinical;
ALTER TABLE public.telemed_referrals               SET SCHEMA clinical;
ALTER TABLE public.vet_leads                       SET SCHEMA clinical;
ALTER TABLE public.consultation_payments           SET SCHEMA clinical;
ALTER TABLE public.pharmacy_audit_log              SET SCHEMA clinical;
ALTER TABLE public.telemed_audit_log               SET SCHEMA clinical;
ALTER TABLE public.telemed_session_assignments     SET SCHEMA clinical;
ALTER TABLE public.telemed_incidents               SET SCHEMA clinical;
ALTER TABLE public.telemed_quality_flags           SET SCHEMA clinical;
ALTER TABLE public.telemed_insurance_claims        SET SCHEMA clinical;
ALTER TABLE public.vet_shifts                      SET SCHEMA clinical;
ALTER TABLE public.veterinarians                   SET SCHEMA clinical;
ALTER TABLE public.veterinarian_licenses           SET SCHEMA clinical;
ALTER TABLE public.vet_profiles                    SET SCHEMA clinical;
ALTER TABLE public.pharmacy_profiles               SET SCHEMA clinical;
ALTER TABLE public.vet_partner_applications        SET SCHEMA clinical;
ALTER TABLE public.pharmacy_partner_applications   SET SCHEMA clinical;
ALTER TABLE public.vet_referrals                   SET SCHEMA clinical;
ALTER TABLE public.state_vcpr_rules                SET SCHEMA clinical;
ALTER TABLE public.vet_knowledge_base              SET SCHEMA clinical;
ALTER TABLE public.triage_rate_limits              SET SCHEMA clinical;
ALTER TABLE public.telemed_vet_payouts             SET SCHEMA clinical;
ALTER TABLE public.telemed_vet_tax_documents       SET SCHEMA clinical;
ALTER TABLE public.consultation_chat_transcripts   SET SCHEMA clinical;
ALTER TABLE public.consultation_video_participants SET SCHEMA clinical;
ALTER TABLE public.telemed_video_settings          SET SCHEMA clinical;
ALTER TABLE public.telemed_cabinet_challenges      SET SCHEMA clinical;
ALTER TABLE public.telemed_cabinet_credentials     SET SCHEMA clinical;
ALTER TABLE public.telemed_cabinet_devices         SET SCHEMA clinical;
ALTER TABLE public.telemed_cabinet_files           SET SCHEMA clinical;
ALTER TABLE public.telemed_cabinet_grants          SET SCHEMA clinical;
ALTER TABLE public.telemed_cabinet_unlocks         SET SCHEMA clinical;

-- STEP 3 — GRANT SURGERY (the move's hardening core; grants travel
-- with the tables, and today's posture is the import default: full
-- DML + TRUNCATE to anon and authenticated on all 35). At execution,
-- generate per-table from the step-0 snapshot; shape per table:
--   REVOKE ALL ON clinical.<t> FROM anon, authenticated, PUBLIC;
--   GRANT SELECT, INSERT, UPDATE, DELETE ON clinical.<t>
--     TO service_role;
-- Schema USAGE: app/server roles only.
REVOKE ALL ON SCHEMA clinical FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA clinical TO postgres, service_role;
-- Born-hardened for the NEXT clinical table:
ALTER DEFAULT PRIVILEGES IN SCHEMA clinical
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;

-- STEP 4 — FUNCTION REPOINT
-- match_triage_docs references public.vet_knowledge_base: recreate its
-- body against clinical.vet_knowledge_base at execution (body repoint,
-- never a search_path change — the plan's rule). Verify
-- telemed_audit_log_immutable's body carries no public-qualified
-- reference (the trigger travels with telemed_audit_log).

-- STEP 5 — HARDENING ADDS
-- (a) pharmacy_audit_log gains the immutability triggers its sibling
--     already carries (mirror of telemed_audit_log_immutable +
--     its no_update / no_delete triggers, repointed at this table).
-- (b) The SIXTEEN zero-policy tables gain the family's uniform
--     service-role policy (one CREATE POLICY per table, shape:
--     FOR ALL TO service_role USING (true) WITH CHECK (true)) —
--     the five named in the plan plus transcripts, participants,
--     payouts, tax documents, video settings and the six cabinet
--     stores listed in the census above.

-- ---------------------------------------------------------------------
-- STEP 6 — POST-FLIGHT PROOF (all must pass before the ship closes):
--   1. Census re-run against clinical: the 35 names in
--      information_schema.tables WHERE table_schema='clinical',
--      row counts EQUAL to step 0, RLS enabled on all 35.
--   2. FK re-pull: every constraint from step 0 present and valid.
--   3. Grant read-back: no anon/authenticated/PUBLIC grant remains on
--      any clinical table; clinical absent from the PostgREST
--      exposed-schemas list.
--   4. BACKUP-MANIFEST DIFF: run/await the tenant backup and confirm
--      the manifest carries all 33 tenant-bearing clinical tables
--      under clinical (35 minus state_vcpr_rules and
--      triage_rate_limits, which carry no tenant_id). A manifest
--      missing PHI tables fails the ship.
--   5. PRODUCTION SMOKE (the five live paths from the plan + the
--      events endpoint): vet-lead submit; vet partner application;
--      pharmacy partner application; /api/admin/users/permissions
--      profile read; Pawzsly triage write; POST
--      /api/telemed/video/events CRC probe (www host).
--
-- ROLLBACK: reverse of steps 2-3 from the step-0 snapshot (SET SCHEMA
-- public per table + grant restore). No statement in either direction
-- drops, truncates, or re-creates any table.
-- ---------------------------------------------------------------------

-- =====================================================================
-- APPENDIX — THE COMPANION CODE REPOINT (its own commit, same deploy)
-- =====================================================================
-- Firsthand enumeration over the merged assembly tree (2026-10-14):
-- 39 files carry SQL-context references to the 35 tables; 349 lines
-- are schema-qualified public.<t> (mechanical public. -> clinical.
-- swap) and exactly FIVE lines are unqualified SQL that must gain the
-- clinical. qualification. NO search_path change anywhere.
--
-- The 39 files:
--   src/lib/telemedicine/{audit,billing,cabinet,commercial,consent,
--     customer,fulfillment,growth,health,insurance,notifications,
--     patients,payouts,pharmacy-profile,prescriptions,quality,
--     referrals,regulatory,sell-list,signup-gate,triage,vcprs,
--     video,video-encounter,video-events}.ts   (25)
--   src/lib/telemed/server.ts
--   src/lib/admin/{impersonation,manual-overrides}.ts
--   src/app/api/pawzly/chat/route.ts
--   src/app/api/telemed/{state-rules,track}/route.ts
--   src/app/api/admin/telemed/{credentialing/route.ts,
--     credentialing/vet/[id]/route.ts,partner/route.ts,
--     tax-documents/route.ts}
--   src/app/api/admin/{ai-ops/tasks/route.ts,
--     notifications/vet-broadcast/route.ts,users/permissions/route.ts}
--   src/app/(portals)/telemed/scope-of-practice/page.tsx
--
-- The FIVE unqualified stragglers (all production-live writers):
--   src/app/api/pawzly/chat/route.ts:639  UPDATE triage_sessions ...
--   src/app/api/pawzly/chat/route.ts:645  INSERT INTO triage_sessions ...
--   src/app/api/vet-leads/route.ts:48     insert into vet_leads ...
--   src/app/api/partner-applications/vet/route.ts:59
--   src/app/api/partner-applications/pharmacy/route.ts:45
--
-- THREE non-SQL repoint sites (name-carried, grep-invisible):
--   1. src/app/api/admin/users/permissions/route.ts — tableExists()
--      probes information_schema with table_schema='public'
--      hardcoded (line ~114): post-move it returns false for
--      vet_profiles / pharmacy_profiles and the profile writes are
--      silently skipped. Probe must check clinical for those two.
--   2. src/app/api/admin/audit/route.ts (K4 viewer registry) —
--      exactly two descriptors carry schema:"public" for clinical
--      tables: pharmacy_audit_log (line 243) and telemed_audit_log
--      (line 247). Both flip to "clinical".
--   3. src/lib/telemedicine/health.ts — totalOf()/byStatus() build
--      SQL from bare table-name strings ("consultation_sessions",
--      "triage_sessions", lines ~183/212/214): the helpers must
--      qualify clinical names at the move.
-- =====================================================================
