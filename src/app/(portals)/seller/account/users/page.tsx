"use client"

// Team Members — the seller's real team record (seller_users), with a
// real seller-side writer (§12.4): POST /api/seller/account/users
// creates a pending seller_users row (status 'invited', role chosen
// here); PATCH changes role/status and DELETE removes (soft) from the
// same API. An invite does NOT create an auth credential — seller
// sign-ins are platform-provisioned, and the platform links the
// person's sign-in to this row; Seller Support (kept, for other uses)
// is no longer the invite path.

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
  sellerSend,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface AccountData {
  team: Record<string, unknown>[]
}

const ROLES = ["admin", "fulfillment", "support", "catalog", "owner"]

export default function UsersPage() {
  const { data, loading, error, reload } = useSellerApi<AccountData>("/api/seller/account")
  const [showForm, setShowForm] = useState(false)
  const [inviteEmail, setInviteEmail] = useState("")
  const [inviteName, setInviteName] = useState("")
  const [inviteRole, setInviteRole] = useState("fulfillment")
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [sending, setSending] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    setNotice(null)
    try {
      await sellerPost("/api/seller/account/users", {
        email: inviteEmail,
        name: inviteName || undefined,
        role: inviteRole,
      })
      setNotice({
        kind: "ok",
        text: `Invite recorded for ${inviteEmail} (${inviteRole}) — they now appear below as a pending team member. Their sign-in is linked by the platform when their account is provisioned.`,
      })
      setInviteEmail("")
      setInviteName("")
      setShowForm(false)
      reload()
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to invite user" })
    } finally {
      setSending(false)
    }
  }

  async function changeRole(id: string, role: string) {
    setBusyId(id)
    setNotice(null)
    try {
      await sellerSend("PATCH", "/api/seller/account/users", { id, role })
      reload()
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to change role" })
    } finally {
      setBusyId(null)
    }
  }

  async function removeMember(id: string, label: string) {
    setBusyId(id)
    setNotice(null)
    try {
      await sellerSend("DELETE", "/api/seller/account/users", { id })
      setNotice({ kind: "ok", text: `${label} removed from the team.` })
      reload()
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to remove member" })
    } finally {
      setBusyId(null)
    }
  }

  if (loading) return <SellerLoading label="Loading your team…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const team = data.team.filter((t) => field(t, "status") !== "removed")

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
            Inviting creates a pending team record for this seller account right away. The
            person&apos;s sign-in is provisioned by the platform and linked to this record —
            no support ticket is filed.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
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
              <label htmlFor="invite-name" className="mb-1 block text-sm font-medium">
                Name (optional)
              </label>
              <input
                id="invite-name"
                type="text"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Teammate name"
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
                {ROLES.map((r) => (
                  <option key={r} value={r} className="capitalize">
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {sending ? "Inviting…" : "Invite user"}
            </button>
          </div>
        </form>
      )}

      <SellerTable
        rows={team}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={Users}
              title="No team members yet"
              description="You're the only person on this seller account. Invite a teammate above — the pending record appears here immediately."
            />
          </div>
        }
        columns={[
          {
            header: "Member",
            cell: (t) => (
              <span>
                <span className="font-medium">{field(t, "name", "email", "user_id")}</span>
                {field(t, "email") !== "—" && field(t, "name") !== "—" && (
                  <span className="block text-xs text-muted-foreground">{field(t, "email")}</span>
                )}
              </span>
            ),
          },
          {
            header: "Role",
            cell: (t) => (
              <select
                aria-label="Role"
                value={field(t, "role") === "—" ? "fulfillment" : field(t, "role")}
                disabled={busyId === String(t.id)}
                onChange={(e) => changeRole(String(t.id), e.target.value)}
                className="rounded-md border bg-background px-2 py-1 text-sm capitalize outline-none focus:border-primary disabled:opacity-50"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            ),
          },
          { header: "Status", cell: (t) => <StatusPill value={t.status} /> },
          {
            header: "",
            cell: (t) => (
              <button
                type="button"
                disabled={busyId === String(t.id)}
                onClick={() => removeMember(String(t.id), field(t, "name", "email", "user_id"))}
                className="text-sm font-medium text-destructive hover:underline disabled:opacity-50"
              >
                Remove
              </button>
            ),
          },
        ]}
      />
    </div>
  )
}
