"use client"

// Team Members — the seller's real team record (seller_users). Access
// on this platform is admin-provisioned by design: staff and seller
// team members are created by the platform team, never self-registered.
// The invite control therefore files a REAL request — a Seller Support
// ticket the platform team works — instead of pretending to create an
// account, and the member list renders the actual seller_users rows.

import { useState } from "react"
import { CheckCircle2, Info, Users } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  field,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface AccountData {
  team: Record<string, unknown>[]
}

export default function UsersPage() {
  const { data, loading, error } = useSellerApi<AccountData>("/api/seller/account")
  const [showForm, setShowForm] = useState(false)
  const [inviteEmail, setInviteEmail] = useState("")
  const [inviteRole, setInviteRole] = useState("fulfillment")
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [sending, setSending] = useState(false)

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    setNotice(null)
    try {
      await sellerPost("/api/seller/support", {
        category: "seller_support",
        subject: `Team invite request — ${inviteEmail}`,
        body: `Please invite ${inviteEmail} to the seller team with the role: ${inviteRole}.`,
      })
      setNotice({
        kind: "ok",
        text: `Invite request sent for ${inviteEmail}. The platform team provisions team access — they'll confirm through Seller Support.`,
      })
      setInviteEmail("")
      setShowForm(false)
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to send request" })
    } finally {
      setSending(false)
    }
  }

  if (loading) return <SellerLoading label="Loading your team…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  return (
    <div>
      <div className="mb-6 flex items-start justify-between">
        <SellerPageHeader
          title="Team Members"
          description="People with access to your seller account."
        />
        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Invite user
        </button>
      </div>

      {notice && (
        <div
          className={`mb-4 flex items-start gap-2 rounded-md border p-3 text-sm ${
            notice.kind === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
          }`}
        >
          {notice.kind === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleInvite} className="mb-6 space-y-4 rounded-xl border bg-card p-6">
          <p className="text-sm text-muted-foreground">
            Team access is provisioned by the platform team. Send a request and they&apos;ll create
            the account and confirm through Seller Support.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="invite-email" className="mb-1 block text-sm font-medium">
                Email to invite
              </label>
              <input
                id="invite-email"
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@yourbusiness.com"
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
              />
            </div>
            <div>
              <label htmlFor="invite-role" className="mb-1 block text-sm font-medium">
                Role
              </label>
              <select
                id="invite-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              >
                <option value="admin">Admin</option>
                <option value="fulfillment">Fulfillment</option>
                <option value="support">Support</option>
                <option value="catalog">Catalog</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {sending ? "Sending…" : "Send invite request"}
            </button>
          </div>
        </form>
      )}

      <SellerTable
        rows={data.team}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={Users}
              title="No team members yet"
              description="You're the only person on this seller account. Invite a teammate above — the platform team provisions their access and they'll appear here."
            />
          </div>
        }
        columns={[
          { header: "Member", cell: (t) => <span className="font-medium">{field(t, "user_id")}</span> },
          { header: "Role", cell: (t) => <span className="capitalize">{field(t, "role")}</span> },
          { header: "Status", cell: (t) => <StatusPill value={t.status} /> },
        ]}
      />
    </div>
  )
}
