"use client"

import { useState } from "react"
import { Info, ShieldCheck, Smartphone } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

export default function SecurityPage() {
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null)

  function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (newPassword !== confirmPassword) {
      setPasswordNotice("New passwords don't match.")
      return
    }
    // No password-change API for sellers yet — keep it honest.
    setPasswordNotice("Password changes aren't wired to an API yet. Nothing was changed.")
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <SellerPageHeader
        title="Security"
        description="Keep your seller account protected."
      />

      {/* Password */}
      <form
        onSubmit={handlePasswordSubmit}
        className="space-y-4 rounded-xl border bg-card p-6"
      >
        <h2 className="flex items-center gap-2 font-semibold">
          <ShieldCheck className="h-4 w-4" /> Change password
        </h2>
        {passwordNotice && (
          <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{passwordNotice}</span>
          </div>
        )}
        <div>
          <label htmlFor="current-password" className="mb-1 block text-sm font-medium">
            Current password
          </label>
          <input
            id="current-password"
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            autoComplete="current-password"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
          />
        </div>
        <div>
          <label htmlFor="new-password" className="mb-1 block text-sm font-medium">
            New password
          </label>
          <input
            id="new-password"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
          />
        </div>
        <div>
          <label htmlFor="confirm-password" className="mb-1 block text-sm font-medium">
            Confirm new password
          </label>
          <input
            id="confirm-password"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            autoComplete="new-password"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Update password
          </button>
        </div>
      </form>

      {/* 2FA */}
      <div className="rounded-xl border bg-card p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <Smartphone className="h-4 w-4" /> Two-factor authentication
        </h2>
        <div className="mt-4 flex items-center justify-between rounded-md bg-muted/50 p-4">
          <div>
            <p className="text-sm font-medium">Status: not enabled</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Two-factor authentication isn't available for seller accounts yet. When it launches, you'll enroll an authenticator app here.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
            Coming soon
          </span>
        </div>
      </div>
    </div>
  )
}
