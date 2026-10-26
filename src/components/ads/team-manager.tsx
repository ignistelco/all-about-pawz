"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, Button, FormField, StatusBadge } from "@/components/ads/ui";

// Team Member Management (AB5) + Role-Based Permissions (AB6) — the
// real roster over ad_team_members and the account's role definitions
// over ad_account_roles. Before this surface every team page rendered
// the fabricated "Item 1/2/3" template.

interface Member {
  id: string;
  invited_email: string | null;
  user_id: string | null;
  role: string;
  status: string;
  created_at: string;
}
interface RoleDef {
  role: string;
  permissions: string[];
  stored: boolean;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

const ALL_PERMISSIONS = [
  "campaigns:read", "campaigns:write",
  "creatives:write", "audiences:write",
  "billing:read", "billing:write",
  "analytics:read", "leads:read", "leads:write",
  "account:write", "team:write",
];

export function TeamManager() {
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [inviting, setInviting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/team");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      setMembers((data.members ?? []).filter((m: Member) => m.status !== "removed"));
    } catch {
      setError("We couldn't load your team.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const invite = async () => {
    setInviting(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/team", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, role }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "invite_failed");
      setNotice(`Invitation added for ${email}. They join the roster with the ${role} role.`);
      setEmail("");
      load();
    } catch (e) {
      setError(
        e instanceof Error && e.message === "already_on_roster"
          ? "That person is already on the roster."
          : "The invitation couldn't be sent. Check the email address.",
      );
    } finally {
      setInviting(false);
    }
  };

  const changeRole = async (id: string, next: string) => {
    await fetch("/api/ads/team", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, role: next }),
    }).catch(() => undefined);
    load();
  };

  const setStatus = async (id: string, status: string) => {
    await fetch("/api/ads/team", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, status }),
    }).catch(() => undefined);
    load();
  };

  const remove = async (id: string) => {
    await fetch(`/api/ads/team?id=${id}`, { method: "DELETE" }).catch(() => undefined);
    load();
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="mb-6 grid gap-4 rounded-xl border border-neutral-200 bg-white p-5 md:grid-cols-[1fr_200px_auto] md:items-end">
        <FormField label="Invite by email">
          <input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@business.com" />
        </FormField>
        <FormField label="Role">
          <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value)}>
            {["owner", "admin", "editor", "viewer"].map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </FormField>
        <Button onClick={invite} disabled={inviting || !email}>
          {inviting ? "Adding…" : "Add to roster"}
        </Button>
      </div>
      {members.length === 0 ? (
        <EmptyState
          title="Just you so far"
          description="Invite teammates above. Roles decide what each person can do — see Role-Based Permissions for what each role allows."
        />
      ) : (
        <DataTable
          columns={[
            { key: "invited_email", label: "Member", render: (v: string | null, row: Member) => <span className="font-medium text-neutral-900">{v ?? row.user_id ?? "—"}</span> },
            {
              key: "role",
              label: "Role",
              render: (v: string, row: Member) => (
                <select
                  className="rounded-lg border border-neutral-200 px-2 py-1 text-sm"
                  value={v}
                  onChange={(e) => changeRole(row.id, e.target.value)}
                >
                  {["owner", "admin", "editor", "viewer"].map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              ),
            },
            { key: "status", label: "Status", render: (v: string) => <StatusBadge status={v as never} label={v} /> },
            {
              key: "actions",
              label: "",
              render: (_: unknown, row: Member) => (
                <span className="flex gap-2">
                  {row.status === "active" ? (
                    <button className="text-xs font-medium text-neutral-500 hover:underline" onClick={() => setStatus(row.id, "suspended")}>Suspend</button>
                  ) : row.status === "suspended" ? (
                    <button className="text-xs font-medium text-emerald-600 hover:underline" onClick={() => setStatus(row.id, "active")}>Reactivate</button>
                  ) : null}
                  <button className="text-xs font-medium text-red-500 hover:underline" onClick={() => remove(row.id)}>Remove</button>
                </span>
              ),
            },
          ]}
          data={members}
        />
      )}
    </div>
  );
}

export function RolesEditor() {
  const [roles, setRoles] = useState<RoleDef[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/team/roles");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      setRoles(data.roles ?? []);
    } catch {
      setError("We couldn't load the role definitions.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (role: RoleDef, perm: string) => {
    const next = role.permissions.includes(perm)
      ? role.permissions.filter((p) => p !== perm)
      : [...role.permissions, perm];
    setRoles(roles.map((r) => (r.role === role.role ? { ...r, permissions: next } : r)));
    try {
      const res = await fetch("/api/ads/team/roles", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: role.role, permissions: next }),
      });
      if (!res.ok) throw new Error("save_failed");
      setNotice(`${role.role} permissions saved.`);
    } catch {
      setError("The permission change couldn't be saved.");
      load();
    }
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <p className="mb-4 text-sm text-neutral-500">
        Roles without a saved definition use the platform defaults. Editing a role stores the
        account's own definition, which then wins.
      </p>
      <div className="space-y-4">
        {roles.map((role) => (
          <div key={role.role} className="rounded-xl border border-neutral-200 bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold capitalize text-neutral-900">{role.role}</h3>
              <span className="text-xs text-neutral-400">{role.stored ? "Custom definition" : "Platform default"}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {ALL_PERMISSIONS.map((perm) => {
                const on = role.permissions.includes(perm);
                return (
                  <button
                    key={perm}
                    onClick={() => toggle(role, perm)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      on ? "bg-brand-teal/10 text-brand-teal" : "bg-neutral-100 text-neutral-500 hover:bg-neutral-200"
                    }`}
                  >
                    {perm}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
