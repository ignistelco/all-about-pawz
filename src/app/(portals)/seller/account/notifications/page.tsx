'use client'

// Notification Channels & Preferences (§12.5) — working preference
// toggles backed by GET/POST /api/seller/account/notification-
// preferences (store: seller_notification_preferences, migration
// 20261093). Until that migration is applied the API answers 503
// preferences_store_missing and this page degrades honestly: it shows
// the channels report from the seller's real record (the previous
// page's truthful content) and says the toggles are waiting on the
// store — it never renders a toggle that saves nothing.

import { useEffect, useState } from "react"
import Link from "next/link"
import { Bell, Info, Mail, MessageSquareText } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, sellerPost, useSellerApi } from "@/components/pawz/seller/SellerData"
import type { SellerShellData } from "@/lib/sellers/nav"

interface NotificationsData {
  unread: number
  notifications: Record<string, unknown>[]
}

type Prefs = Record<string, boolean>

const CHANNELS: { key: string; label: string; detail: string }[] = [
  { key: "channel_in_portal", label: "In-portal notifications", detail: "Delivered to your notification feed in this portal." },
  { key: "channel_email", label: "Email", detail: "Sent to your notification address below — or your account email when none is set." },
  { key: "channel_sms", label: "SMS", detail: "Sent to the phone number on your seller record, when one is on file." },
]

const EVENTS: { key: string; label: string; detail: string }[] = [
  { key: "event_orders", label: "Orders", detail: "New orders and order status changes." },
  { key: "event_payments", label: "Payments & payouts", detail: "Accruals, statements, and payout events." },
  { key: "event_governance", label: "Governance", detail: "Violations, appeals, and account-standing outcomes." },
  { key: "event_policies", label: "Policies", detail: "New or updated policies that need your acceptance." },
  { key: "event_listings", label: "Listings", detail: "Listing reviews, quality, and suppression events." },
  { key: "event_account", label: "Account", detail: "Team, security, and account-record changes." },
]

function Toggle({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
        checked ? "bg-primary" : "bg-muted-foreground/30"
      }`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
          checked ? "left-[22px]" : "left-0.5"
        }`}
      />
    </button>
  )
}

export default function AccountNotificationsPage() {
  const shell = useSellerApi<SellerShellData>("/api/seller/shell")
  const notif = useSellerApi<NotificationsData>("/api/seller/notifications")
  const [prefs, setPrefs] = useState<Prefs | null>(null)
  const [storeMissing, setStoreMissing] = useState(false)
  const [prefsError, setPrefsError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [notifyEmail, setNotifyEmail] = useState("")
  const [emailDraft, setEmailDraft] = useState("")
  const [savingEmail, setSavingEmail] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch("/api/seller/account/notification-preferences", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) {
          if (d.code === "preferences_store_missing") {
            if (!cancelled) setStoreMissing(true)
            return
          }
          throw new Error(d.error || `Request failed (${r.status})`)
        }
        return d as { preferences: Prefs; notificationEmail?: string | null }
      })
      .then((d) => {
        if (!cancelled && d) {
          setPrefs(d.preferences)
          const em = d.notificationEmail ? String(d.notificationEmail) : ""
          setNotifyEmail(em)
          setEmailDraft(em)
        }
      })
      .catch((e) => {
        if (!cancelled) setPrefsError(e instanceof Error ? e.message : "Failed to load preferences")
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function saveEmail() {
    setSavingEmail(true)
    setNotice(null)
    try {
      const d = (await sellerPost("/api/seller/account/notification-preferences", {
        notificationEmail: emailDraft.trim(),
      })) as { notificationEmail?: string | null }
      const em = d.notificationEmail ? String(d.notificationEmail) : ""
      setNotifyEmail(em)
      setEmailDraft(em)
      setNotice(
        em
          ? `Notification emails now go to ${em}.`
          : "Notification email cleared — emails use your account email again.",
      )
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to save the notification email")
    } finally {
      setSavingEmail(false)
    }
  }

  async function toggle(key: string, value: boolean) {
    if (!prefs) return
    const next = { ...prefs, [key]: value }
    setPrefs(next)
    setSavingKey(key)
    setNotice(null)
    try {
      const d = (await sellerPost("/api/seller/account/notification-preferences", {
        [key]: value,
      })) as { preferences: Prefs }
      setPrefs(d.preferences)
    } catch (err) {
      setPrefs(prefs) // revert — the toggle must never lie about a save
      const code = (err as { code?: string })?.code
      if (code === "preferences_store_missing") setStoreMissing(true)
      else setNotice(err instanceof Error ? err.message : "Failed to save preference")
    } finally {
      setSavingKey(null)
    }
  }

  if (shell.loading) return <SellerLoading label="Loading your notification channels…" />

  const seller = shell.data?.seller

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <SellerPageHeader
        title="Notification Channels"
        description="How All About Pawz reaches you — and which events you hear about."
      />

      {storeMissing ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Preference toggles are built and waiting on their database store
              (migration <code>20261093_seller_notification_preferences</code>), which has not
              been applied yet. Until it is, every channel below stays on its default and
              nothing here pretends to save. The channels report underneath is your real
              current setup.
            </span>
          </div>
          <ChannelsReport email={seller?.email ? String(seller.email) : null} unread={notif.data?.unread ?? 0} />
        </div>
      ) : prefsError ? (
        <div className="rounded-xl border bg-card p-6 text-sm text-destructive">{prefsError}</div>
      ) : !prefs ? (
        <SellerLoading label="Loading your preferences…" />
      ) : (
        <>
          {notice && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              {notice}
            </div>
          )}
          <section className="rounded-xl border bg-card">
            <h2 className="border-b px-5 py-4 font-semibold">Channels</h2>
            <ul className="divide-y">
              {CHANNELS.map((c) => (
                <li key={c.key} className="flex items-center justify-between gap-4 px-5 py-4">
                  <div>
                    <p className="font-medium">{c.label}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{c.detail}</p>
                  </div>
                  <Toggle
                    label={c.label}
                    checked={!!prefs[c.key]}
                    disabled={savingKey === c.key}
                    onChange={(v) => toggle(c.key, v)}
                  />
                </li>
              ))}
            </ul>
            <div className="border-t px-5 py-4">
              <p className="font-medium">Notification email address</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Where notification emails are delivered — order alerts, payouts, and account
                notices. Leave blank to use your account email
                {seller?.email ? <> ({String(seller.email)})</> : null}.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="email"
                  value={emailDraft}
                  onChange={(e) => setEmailDraft(e.target.value)}
                  placeholder={seller?.email ? String(seller.email) : "you@example.com"}
                  className="w-full max-w-sm rounded-md border bg-background px-3 py-2 text-sm"
                  aria-label="Notification email address"
                />
                <button
                  type="button"
                  onClick={saveEmail}
                  disabled={savingEmail || emailDraft.trim() === notifyEmail}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
                >
                  {savingEmail ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          </section>
          <section className="rounded-xl border bg-card">
            <h2 className="border-b px-5 py-4 font-semibold">Events</h2>
            <ul className="divide-y">
              {EVENTS.map((c) => (
                <li key={c.key} className="flex items-center justify-between gap-4 px-5 py-4">
                  <div>
                    <p className="font-medium">{c.label}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{c.detail}</p>
                  </div>
                  <Toggle
                    label={c.label}
                    checked={!!prefs[c.key]}
                    disabled={savingKey === c.key}
                    onChange={(v) => toggle(c.key, v)}
                  />
                </li>
              ))}
            </ul>
          </section>
          <p className="text-sm text-muted-foreground">
            {notif.data ? `${notif.data.unread} unread in your ` : "Your "}
            <Link href="/seller/communication/notifications" className="font-medium text-primary hover:underline">
              notification feed
            </Link>
            . SMS uses the phone in{" "}
            <Link href="/seller/account/contact" className="font-medium text-primary hover:underline">
              Contact
            </Link>
            ; email uses your notification address when one is set, otherwise the account email on your seller record.
          </p>
        </>
      )}
    </div>
  )
}

function ChannelsReport({ email, unread }: { email: string | null; unread: number }) {
  const channels = [
    {
      icon: Bell,
      label: "In-portal notifications",
      detail:
        "Fee changes, policy updates, payout events, and governance outcomes are delivered to your notification feed.",
      state: `${unread} unread`,
      href: "/seller/communication/notifications",
    },
    {
      icon: Mail,
      label: "Email",
      detail: "Sent to the account email on your seller record.",
      state: email ?? "No email on file",
    },
    {
      icon: MessageSquareText,
      label: "SMS",
      detail: "Urgent alerts (for example suspension notices) use the phone number on your record.",
      state: "Managed in Contact",
    },
  ]
  return (
    <div className="rounded-xl border bg-card">
      <ul className="divide-y">
        {channels.map((c) => (
          <li key={c.label} className="flex items-center justify-between gap-4 p-5">
            <div className="flex items-start gap-3">
              <c.icon className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
              <div>
                <p className="font-medium">{c.label}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{c.detail}</p>
              </div>
            </div>
            {c.href ? (
              <Link href={c.href} className="shrink-0 text-sm font-medium text-primary hover:underline">
                {c.state}
              </Link>
            ) : (
              <span className="shrink-0 text-sm text-muted-foreground">{c.state}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
