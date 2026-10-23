"use client";

// K1 · Impersonation banner — rendered from the root layout on every
// page. It reads the live session's impersonation state from
// /api/impersonation/session: when the session carries the mark, a
// persistent banner names the target, the admin of record, and the
// recorded reason, with the End control that closes the governed
// record and restores the admin's own session. When the record has
// already been ended from the desk, the banner says so and the same
// control performs the exit. No mark → renders nothing.

import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";

interface ImpersonationState {
  session_id: string;
  by_email: string;
  target_type: string;
  target_id: string;
  target_label: string | null;
  reason: string | null;
  record_status: string;
}

export default function ImpersonationBanner() {
  const [state, setState] = useState<ImpersonationState | null>(null);
  const [ending, setEnding] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/impersonation/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { impersonation: null }))
      .then((j) => {
        if (live) setState(j.impersonation ?? null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!state) return null;

  const end = async () => {
    setEnding(true);
    try {
      const r = await fetch("/api/impersonation/session", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      window.location.href = j.redirect || "/admin";
    } catch {
      setEnding(false);
    }
  };

  const endedElsewhere = state.record_status !== "active";

  return (
    <div className="sticky top-0 z-[90] flex flex-wrap items-center gap-x-3 gap-y-1 bg-red-700 px-4 py-2 text-[13px] text-white">
      <ShieldAlert className="h-4 w-4 shrink-0" />
      <span className="font-semibold">
        {endedElsewhere ? "Impersonation record ended — " : "Impersonating "}
        {state.target_label || `${state.target_type} ${state.target_id}`}
      </span>
      <span className="opacity-90">
        Admin of record: {state.by_email}
        {state.reason ? ` · Reason: ${state.reason}` : ""}
      </span>
      <button
        onClick={end}
        disabled={ending}
        className="ml-auto rounded bg-white px-3 py-1 text-[12px] font-semibold text-red-800 disabled:opacity-60"
      >
        {ending ? "Ending…" : endedElsewhere ? "Exit impersonation" : "End impersonation"}
      </button>
    </div>
  );
}
