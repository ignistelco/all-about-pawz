-- 20261137 — Onboarding engine: applicant credentials for the applicant API (E2).
-- Depends on 20261136 (onboarding_cases et al., E1) — apply after it.
-- Additive + idempotent: applicant access-token hash/expiry (seller
-- team-invite pattern: SHA-256 hash only, plaintext never stored) and the
-- G2 email/phone OTP hash store (hash only, expiry, attempt counter,
-- verified stamps). Phone OTP carries phone_otp_pending_vendor so an
-- unconfigured SMS vendor is recorded honestly instead of faked.
-- No raw secrets are ever stored here: passwords transit to Supabase
-- Auth admin createUser; SSN/bank/ID values live only with the vendor.

alter table public.onboarding_cases
  add column if not exists applicant_token_hash text,
  add column if not exists applicant_token_expires_at timestamptz,
  add column if not exists email_otp_hash text,
  add column if not exists email_otp_expires_at timestamptz,
  add column if not exists email_otp_attempts integer not null default 0,
  add column if not exists email_verified_at timestamptz,
  add column if not exists phone_otp_hash text,
  add column if not exists phone_otp_expires_at timestamptz,
  add column if not exists phone_otp_attempts integer not null default 0,
  add column if not exists phone_verified_at timestamptz,
  add column if not exists phone_otp_pending_vendor boolean not null default false;

create index if not exists onboarding_cases_applicant_token_hash_idx
  on public.onboarding_cases (applicant_token_hash)
  where applicant_token_hash is not null;
