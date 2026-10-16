"use client"

// Team Members — the seller's real team record (seller_users), with a
// real seller-side writer (§12.4): POST /api/seller/account/users
// creates a pending seller_users row (status 'invited', role chosen
// here) AND emails the person an acceptance link (hashed token, 7-day
// expiry — migration 20261130). Accepting (signed in with the invited
// email) flips the row to 'active' and sellerContext starts resolving
// that session into this store with the role's sections
// (src/lib/sellers/team.ts is the role → section contract). PATCH
// changes role/status; DELETE removes (soft); resend re-issues the
// invitation email with a fresh token.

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

import { TEAM_ROLES, TEAM_ROLE_LABELS, TEAM_ROLE_DESCRIPTIONS, type TeamRole } from "@/lib/sellers/team"

const ROLES = TEAM_ROLES
const roleLabel = (r: string) => (r in TEAM_ROLE_LABELS ? TEAM_ROLE_LABELS[r as TeamRole] : r)
const roleDescription = (r: string) => (r in TEAM_ROLE_DESCRIPTIONS ? TEAM_ROLE_DESCRIPTIONS[r as TeamRole] : "")

export default function UsersPage() {
  const { data, loading, error, reload } = useSellerApi<AccountData>("/api/seller/account")
  const [showForm, setShowForm] = useState(false)
  const [inviteEmail, setInviteEmail] = useState("")
  const [inviteName, setInviteName] = useState("")
  const [inviteRole, setInviteRole] = useState("sales")
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [sending, setSending] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState("")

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
        text: `Invitation emailed to ${inviteEmail} (${roleLabel(inviteRole)}). They appear below as pending — the link in the email expires in 7 days, and accepting it (signed in with that email) activates their access.`,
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

  async function resendInvite(id: string, email: string) {
    setBusyId(id)
    setNotice(null)
    try {
      await sellerPost("/api/seller/account/users/resend", { id })
      setNotice({ kind: "ok", text: `Invitation re-sent to ${email} with a fresh 7-day link.` })
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to resend invite" })
    } finally {
      setBusyId(null)
    }
  }

  async function saveName(id: string) {
    setBusyId(id)
    setNotice(null)
    try {
      await sellerSend("PATCH", "/api/seller/account/users", { id, name: editName.trim() })
      setNotice({ kind: "ok", text: "Team member updated." })
      setEditingId(null)
      reload()
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to update user" })
    } finally {
      setBusyId(null)
    }
  }

  async function removeMember(id: string, label: string) {
    if (!window.confirm(`Remove ${label} from your team? Their access ends immediately.`)) return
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
            We&apos;ll email them an invitation link. When they accept it — signed in with
            that email — they join your store with the role below, and their seller center
            opens exactly the sections that role covers.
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
                  <option key={r} value={r}>
                    {roleLabel(r)}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">{roleDescription(inviteRole)}</p>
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
            cell: (t) =>
              editingId === String(t.id) ? (
                <span className="flex items-center gap-2">
                  <input
                    aria-label="Member name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="rounded-md border bg-background px-2 py-1 text-sm outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    disabled={busyId === String(t.id)}
                    onClick={() => saveName(String(t.id))}
                    className="text-sm font-medium text-primary hover:underline disabled:opacity-50"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="text-sm font-medium text-muted-foreground hover:underline"
                  >
                    Cancel
                  </button>
                </span>
              ) : (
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
                value={field(t, "role") === "—" ? "sales" : field(t, "role")}
                disabled={busyId === String(t.id)}
                onChange={(e) => changeRole(String(t.id), e.target.value)}
                className="rounded-md border bg-background px-2 py-1 text-sm capitalize outline-none focus:border-primary disabled:opacity-50"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r)}
                  </option>
                ))}
              </select>
            ),
          },
          { header: "Status", cell: (t) => <StatusPill value={t.status} /> },
          {
            header: "",
            cell: (t) => (
              <span className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={busyId === String(t.id)}
                  onClick={() => {
                    setEditingId(String(t.id))
                    setEditName(field(t, "name") === "—" ? "" : field(t, "name"))
                  }}
                  className="text-sm font-medium text-primary hover:underline disabled:opacity-50"
                >
                  Edit name
                </button>
                {field(t, "status") === "invited" && (
                  <button
                    type="button"
                    disabled={busyId === String(t.id)}
                    onClick={() => resendInvite(String(t.id), field(t, "email"))}
                    className="text-sm font-medium text-primary hover:underline disabled:opacity-50"
                  >
                    Resend invite
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyId === String(t.id)}
                  onClick={() => removeMember(String(t.id), field(t, "name", "email", "user_id"))}
                  className="text-sm font-medium text-destructive hover:underline disabled:opacity-50"
                >
                  Remove
                </button>
              </span>
            ),
          },
        ]}
      />
    </div>
  )
}
