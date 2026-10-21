import React from "react"
import Link from "next/link"
import { BriefcaseBusiness, Hourglass, ChevronRight } from "lucide-react"

// ---------------------------------------------------------------------------
// Portal session user + role switcher — the ORIGINAL repo's auth logic
// (site-chrome.tsx) restored 2026-10-22 per owner directive: "Go read the
// logic of how the auth works. Everybody is a customer... and be able to
// role-switch to their fucking portal."
//
// ONE PERSON, ONE PERSONAL PORTAL. The session cookie is the source of truth
// (/api/auth/portal-session, no-store). Every user is a customer; their work
// context (seller / vet / pharmacy / admin / employee) is an ADDITIONAL
// deliberate trip offered in the SAME account drawer — never a hijack.
//
// workConsoleFor() is verbatim the original's role resolution; the slots are
// restyled to the marketplace chrome (white / ink #171916 / teal / mono) —
// logic identical, skin current.
// ---------------------------------------------------------------------------

export type PortalSessionUser = {
  name: string
  email?: string
  role: string
  scope: string
  membershipRole?: string
  stationName?: string
  /** The in-flight partner application riding this session (portal-session
   *  resolves it live from the case state). Rendered until approval
   *  replaces it with the earned work context. */
  application?: { caseId: string; typeLabel: string; statusText: string; href: string } | null
}

/** Map a raw /api/auth/portal-session `user` object to PortalSessionUser. */
export function portalSessionUserFrom(d: {
  user?: Record<string, unknown> | null
} | null): PortalSessionUser | null {
  const u = d?.user as Partial<PortalSessionUser> | null | undefined
  if (!u || !u.name) return null
  return {
    name: String(u.name),
    email: u.email ? String(u.email) : undefined,
    role: String(u.role ?? "customer"),
    scope: String(u.scope ?? "customer"),
    membershipRole: u.membershipRole ? String(u.membershipRole) : undefined,
    stationName: u.stationName ? String(u.stationName) : undefined,
    application: (u.application as PortalSessionUser["application"]) ?? null,
  }
}

/** Their WORK console (deliberate, separate from their personal portal).
 *  Role-aware (original repo logic, verbatim): admin → admin console,
 *  seller → seller portal, vet → vet portal, pharmacy → telemedicine,
 *  staff/franchise → employee portal. Never one static "staff" door. */
export function workConsoleFor(u: PortalSessionUser): { href: string; label: string } | null {
  const mr = String(u.membershipRole || "").toLowerCase()
  if (mr === "seller") return { href: "/seller/dashboard", label: "Open seller portal" }
  if (mr === "vet") return { href: "/vet/dashboard", label: "Open vet portal" }
  if (mr === "pharmacy") return { href: "/telemed/cabinet", label: "Open telemedicine portal" }
  if (u.scope === "admin") return { href: "/admin/dashboard", label: "Open admin console" }
  if (u.scope === "employee" || ["franchise_owner", "franchise_employee", "groomer_partner", "reception"].includes(mr))
    return { href: "/employee/dashboard", label: "Open employee portal" }
  return null
}

/** The "At work" / in-flight-application slot for the account drawer.
 *  Same markup contract as the original's switcher slot, marketplace skin:
 *  mono category label, bordered link row, explanatory micro copy. */
export function WorkConsoleSlot({
  user,
  onNavigate,
}: {
  user: PortalSessionUser
  onNavigate?: () => void
}) {
  const workConsole = workConsoleFor(user)
  if (workConsole) {
    return (
      <div className="mt-6 pt-6 border-t border-[var(--line)]">
        <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-[#888e86] font-bold mb-2">
          At work
        </div>
        <Link
          href={workConsole.href}
          onClick={onNavigate}
          className="flex items-center gap-3.5 py-3 px-3 border border-[var(--line)] bg-white hover:border-[var(--teal)] hover:text-[var(--teal)] transition-colors text-left"
        >
          <BriefcaseBusiness className="w-4 h-4 stroke-[1.8] text-[var(--muted)]" />
          <span className="flex-1 font-medium text-[13px]">{workConsole.label}</span>
          <ChevronRight className="w-4 h-4 stroke-[2]" />
        </Link>
        <p className="mt-1.5 px-1 text-[10px] leading-snug text-[var(--muted)]">
          Your work tools — separate from your pets and appointments.
        </p>
      </div>
    )
  }
  if (user.application) {
    return (
      <div className="mt-6 pt-6 border-t border-[var(--line)]">
        <div className="font-mono text-[10px] tracking-[0.12em] uppercase text-[#888e86] font-bold mb-2">
          Your application
        </div>
        <Link
          href={user.application.href}
          onClick={onNavigate}
          className="flex items-center gap-3.5 py-3 px-3 border border-[var(--line)] bg-white hover:border-[var(--teal)] hover:text-[var(--teal)] transition-colors text-left"
        >
          <Hourglass className="w-4 h-4 stroke-[1.8] text-[var(--muted)]" />
          <span className="flex-1 font-medium text-[13px]">{user.application.statusText}</span>
          <ChevronRight className="w-4 h-4 stroke-[2]" />
        </Link>
        <p className="mt-1.5 px-1 text-[10px] leading-snug text-[var(--muted)]">
          Your {user.application.typeLabel} application — tap to pick up right where you left off.
        </p>
      </div>
    )
  }
  return null
}
