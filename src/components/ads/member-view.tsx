"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, FormField, StatusBadge, EmptyState } from "@/components/ads/ui";

// Team member detail (AB5) — one roster row from GET /api/ads/team,
// with the role and status controls and removal, through the team API.

interface Member {
  id: string;
  invited_email: string | null;
  user_id: string | null;
  role: string;
  status: string;
  created_at: string;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function MemberView({ memberId, mode }: { memberId: string; mode: "view" | "edit" | "remove" }) {
  const router = useRouter();
  const [member, setMember] = useState<Member | null>(null);
  const [role, setRole] = useState("viewer");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/team");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      const found: Member | undefined = (data.members ?? []).find((m: Member) => m.id === memberId);
      if (!found) {
        setError("This person isn't on the roster.");
        return;
      }
      setMember(found);
      setRole(found.role);
    } catch {
      setError("We couldn't load this team member.");
    }
  }, [memberId]);

  useEffect(() => {
    load();
  }, [load]);

  const patch = async (body: Record<string, unknown>, msg: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/team", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: memberId, ...body }),
      });
      if (!res.ok) throw new Error("patch_failed");
      setNotice(msg);
      load();
    } catch {
      setError("The change couldn't be saved.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/ads/team?id=${memberId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("remove_failed");
      router.push("/ads/account/team");
    } catch {
      setError("The member couldn't be removed.");
      setBusy(false);
    }
  };

  if (error && !member) return <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (!member) return <p className="text-sm text-neutral-400">Loading member…</p>;

  return (
    <div className="max-w-xl">
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="rounded-xl border border-neutral-200 bg-white p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-neutral-900">{member.invited_email ?? member.user_id}</h2>
            <p className="text-sm text-neutral-500">
              On the roster since {new Date(member.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
            </p>
          </div>
          <StatusBadge status={member.status as never} label={member.status} />
        </div>
        {mode === "remove" ? (
          <div>
            <p className="mb-4 text-sm text-neutral-600">
              Removing {member.invited_email ?? "this member"} takes them off the roster. Their past
              work stays attributed; they lose ad-account access.
            </p>
            <div className="flex gap-2">
              <Button onClick={remove} disabled={busy}>
                {busy ? "Removing…" : "Remove from roster"}
              </Button>
              <Button variant="secondary" onClick={() => router.push("/ads/account/team")}>
                Keep member
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <FormField label="Role">
              <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value)} disabled={mode === "view"}>
                {["owner", "admin", "editor", "viewer"].map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </FormField>
            <div className="flex gap-2">
              {mode === "edit" && (
                <Button onClick={() => patch({ role }, "Role saved.")} disabled={busy}>
                  Save role
                </Button>
              )}
              {member.status === "active" ? (
                <Button variant="secondary" onClick={() => patch({ status: "suspended" }, "Member suspended.")} disabled={busy}>
                  Suspend
                </Button>
              ) : member.status === "suspended" ? (
                <Button variant="secondary" onClick={() => patch({ status: "active" }, "Member reactivated.")} disabled={busy}>
                  Reactivate
                </Button>
              ) : null}
              <Button variant="secondary" onClick={() => router.push(`/ads/account/team/${member.id}/remove`)}>
                Remove…
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
