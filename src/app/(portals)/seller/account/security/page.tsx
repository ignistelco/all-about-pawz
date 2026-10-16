"use client"

// Security (§12.6) — in-portal security writers against Supabase Auth.
// Sign-in runs supabase.auth.signInWithPassword through the @supabase/ssr
// server client (see /api/auth/login), so a live Supabase session exists
// beside the portal cookie; /api/seller/account/security uses it for:
//   · password change — current password re-auth, then updateUser
//   · 2FA (TOTP) — auth.mfa enroll (QR + secret) → challenge/verify,
//     listFactors for status, unenroll to remove.
// If the Supabase session has expired the API answers
// supabase_session_missing and this page says so and points at the
// seller door — nothing here renders a form that pretends to save.

import { useCallback, useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { CheckCircle2, KeyRound, ShieldCheck, Smartphone } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, sellerPost, useSellerApi } from "@/components/pawz/seller/SellerData"
import { sellerTypeAllowsModule, type SellerShellData } from "@/lib/sellers/nav"

interface Factor {
  id: string
  friendly_name: string | null
  status: string
  created_at: string
}

interface MfaStatus {
  factors: Factor[]
  currentLevel: string | null
  nextLevel: string | null
}

export default function SecurityPage() {
  const shell = useSellerApi<SellerShellData>("/api/seller/shell")

  const [currentPw, setCurrentPw] = useState("")
  const [newPw, setNewPw] = useState("")
  const [pwNotice, setPwNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [pwSaving, setPwSaving] = useState(false)

  const [mfa, setMfa] = useState<MfaStatus | null>(null)
  const [mfaError, setMfaError] = useState<string | null>(null)
  const [enroll, setEnroll] = useState<{ id: string; qr_code: string; secret: string } | null>(null)
  const [code, setCode] = useState("")
  const [mfaBusy, setMfaBusy] = useState(false)
  const [mfaNotice, setMfaNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)

  const loadMfa = useCallback(async () => {
    try {
      const d = (await sellerPost("/api/seller/account/security", { action: "mfa_status" })) as MfaStatus & {
        factors: Factor[]
      }
      setMfa({ factors: d.factors ?? [], currentLevel: d.currentLevel, nextLevel: d.nextLevel })
      setMfaError(null)
    } catch (err) {
      const e = err as Error & { code?: string }
      setMfaError(
        e.code === "supabase_session_missing"
          ? "Your sign-in session has expired for security actions. Sign out and sign in again at the seller door, then return here to manage two-factor authentication."
          : e.message || "Failed to load two-factor status",
      )
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMfa()
  }, [loadMfa])

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    setPwSaving(true)
    setPwNotice(null)
    try {
      await sellerPost("/api/seller/account/security", {
        action: "change_password",
        current_password: currentPw,
        new_password: newPw,
      })
      setPwNotice({
        kind: "ok",
        text: "Password changed. The new password takes effect everywhere immediately; other signed-in sessions may be signed out by Supabase Auth.",
      })
      setCurrentPw("")
      setNewPw("")
    } catch (err) {
      const e2 = err as Error & { code?: string }
      setPwNotice({
        kind: "err",
        text:
          e2.code === "supabase_session_missing"
            ? "Your sign-in session has expired. Sign out and sign in again, then change your password here."
            : e2.message || "Failed to change password",
      })
    } finally {
      setPwSaving(false)
    }
  }

  async function startEnroll() {
    setMfaBusy(true)
    setMfaNotice(null)
    try {
      const d = (await sellerPost("/api/seller/account/security", { action: "mfa_enroll" })) as {
        factor: { id: string; qr_code: string; secret: string }
      }
      setEnroll(d.factor)
    } catch (err) {
      setMfaNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to start enrollment" })
    } finally {
      setMfaBusy(false)
    }
  }

  async function verifyEnroll(e: React.FormEvent) {
    e.preventDefault()
    if (!enroll) return
    setMfaBusy(true)
    setMfaNotice(null)
    try {
      await sellerPost("/api/seller/account/security", {
        action: "mfa_verify",
        factor_id: enroll.id,
        code,
      })
      setEnroll(null)
      setCode("")
      setMfaNotice({ kind: "ok", text: "Two-factor authentication is on for your account." })
      await loadMfa()
    } catch (err) {
      setMfaNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "That code didn't verify — check the authenticator and try again",
      })
    } finally {
      setMfaBusy(false)
    }
  }

  async function removeFactor(id: string) {
    setMfaBusy(true)
    setMfaNotice(null)
    try {
      await sellerPost("/api/seller/account/security", { action: "mfa_unenroll", factor_id: id })
      setMfaNotice({ kind: "ok", text: "Authenticator removed. Two-factor authentication is off." })
      await loadMfa()
    } catch (err) {
      setMfaNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to remove authenticator" })
    } finally {
      setMfaBusy(false)
    }
  }

  if (shell.loading) return <SellerLoading label="Loading your security settings…" />

  const seller = shell.data?.seller
  const verifiedFactors = (mfa?.factors ?? []).filter((f) => f.status === "verified")

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <SellerPageHeader title="Security" description="Keep your seller account protected." />

      <div className="space-y-4 rounded-xl border bg-card p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <ShieldCheck className="h-4 w-4" /> Sign-in
        </h2>
        <div className="grid gap-3 rounded-md bg-muted/50 p-4 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Sign-in email</span>
            <span>{seller?.email ? String(seller.email) : "—"}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Sign-in method</span>
            <span>Email &amp; password at the seller door</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Account status</span>
            <span className="capitalize">{seller?.status ? String(seller.status) : "—"}</span>
          </div>
        </div>

        <form onSubmit={changePassword} className="space-y-3 rounded-md border p-4">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="h-4 w-4" /> Change your password
          </p>
          <p className="text-sm text-muted-foreground">
            Changed here, in the portal: your current password is re-checked with Supabase Auth
            before the new one is set.
          </p>
          {pwNotice && (
            <p
              className={`rounded-md border p-3 text-sm ${
                pwNotice.kind === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                  : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
              }`}
            >
              {pwNotice.text}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="current-password" className="mb-1 block text-sm font-medium">
                Current password
              </label>
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                required
                value={currentPw}
                onChange={(e) => setCurrentPw(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </div>
            <div>
              <label htmlFor="new-password" className="mb-1 block text-sm font-medium">
                New password (8+ characters)
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={pwSaving}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {pwSaving ? "Changing…" : "Change password"}
            </button>
          </div>
        </form>
      </div>

      {/* 2FA — Supabase Auth TOTP factors, managed in-portal. */}
      <div className="space-y-4 rounded-xl border bg-card p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <Smartphone className="h-4 w-4" /> Two-factor authentication
        </h2>
        {mfaError ? (
          <p className="rounded-md bg-muted/50 p-4 text-sm text-muted-foreground">{mfaError}</p>
        ) : !mfa ? (
          <SellerLoading label="Loading two-factor status…" />
        ) : (
          <>
            <div className="flex items-center justify-between rounded-md bg-muted/50 p-4">
              <div>
                <p className="text-sm font-medium">
                  Status: {verifiedFactors.length > 0 ? "on" : "not enabled"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {verifiedFactors.length > 0
                    ? "An authenticator app is enrolled on your account. You'll be asked for a code after your password when Supabase Auth requires step-up."
                    : "Enroll an authenticator app (TOTP) to add a second factor to your sign-in."}
                </p>
              </div>
              {verifiedFactors.length === 0 && !enroll && (
                <button
                  type="button"
                  disabled={mfaBusy}
                  onClick={startEnroll}
                  className="shrink-0 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {mfaBusy ? "Starting…" : "Enroll authenticator"}
                </button>
              )}
            </div>

            {verifiedFactors.map((f) => (
              <div key={f.id} className="flex items-center justify-between rounded-md border p-4 text-sm">
                <span>
                  <span className="font-medium">{f.friendly_name || "Authenticator app"}</span>
                  <span className="block text-xs text-muted-foreground">
                    Enrolled {new Date(f.created_at).toLocaleDateString()}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={mfaBusy}
                  onClick={() => removeFactor(f.id)}
                  className="font-medium text-destructive hover:underline disabled:opacity-50"
                >
                  Remove
                </button>
              </div>
            ))}

            {enroll && (
              <form onSubmit={verifyEnroll} className="space-y-3 rounded-md border p-4">
                <p className="text-sm font-semibold">Scan with your authenticator app</p>
                <div className="flex flex-wrap items-start gap-4">
                  <Image
                    src={enroll.qr_code}
                    alt="TOTP enrollment QR code"
                    width={160}
                    height={160}
                    unoptimized
                    className="rounded-md border bg-white p-2"
                  />
                  <div className="min-w-56 flex-1 space-y-2 text-sm">
                    <p className="text-muted-foreground">
                      Or enter this secret manually:
                    </p>
                    <code className="block break-all rounded-md bg-muted/60 p-2 text-xs">{enroll.secret}</code>
                    <label htmlFor="mfa-code" className="block font-medium">
                      6-digit code from the app
                    </label>
                    <input
                      id="mfa-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      pattern="[0-9]{6}"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      className="w-40 rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEnroll(null)}
                    className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={mfaBusy}
                    className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {mfaBusy ? "Verifying…" : "Verify & turn on"}
                  </button>
                </div>
              </form>
            )}

            {mfaNotice && (
              <p
                className={`flex items-start gap-2 rounded-md border p-3 text-sm ${
                  mfaNotice.kind === "ok"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                    : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
                }`}
              >
                {mfaNotice.kind === "ok" && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
                <span>{mfaNotice.text}</span>
              </p>
            )}
          </>
        )}
      </div>

      {sellerTypeAllowsModule(seller?.seller_type as string | undefined, "api_access") && (
        <div className="rounded-xl border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <KeyRound className="h-4 w-4" /> API access
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Your account type integrates through the API. View your access and how
            credentials are provisioned.
          </p>
          <Link
            href="/seller/settings/api-access"
            className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Open API access
          </Link>
        </div>
      )}
    </div>
  )
}
