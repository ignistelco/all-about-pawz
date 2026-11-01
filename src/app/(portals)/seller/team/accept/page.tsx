"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

// Accept a seller team invitation. The token arrives from the emailed
// link; the session email must match the invited email (enforced by the
// API). Success lands the member on their store dashboard, where the
// nav already reflects exactly what their role opens.
function AcceptInner() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token") ?? "";
  const [state, setState] = useState<
    | { kind: "working" }
    | { kind: "done"; roleLabel: string; storeName: string }
    | { kind: "error"; message: string }
  >({ kind: "working" });
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    if (!token) {
      setState({ kind: "error", message: "This page needs the invitation link from your email." });
      return;
    }
    fetch("/api/seller/team/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error ?? "Could not accept the invitation");
        setState({ kind: "done", roleLabel: data.roleLabel ?? data.role, storeName: data.storeName ?? "the store" });
      })
      .catch((e) => setState({ kind: "error", message: e instanceof Error ? e.message : "Could not accept the invitation" }));
  }, [token]);

  return (
    <div className="mx-auto max-w-lg px-4 py-16">
      <div className="rounded-2xl border bg-card p-8 text-center shadow-sm">
        <h1 className="font-serif text-2xl">Team invitation</h1>
        {state.kind === "working" && <p className="mt-4 text-sm text-muted-foreground">Activating your team access…</p>}
        {state.kind === "done" && (
          <>
            <p className="mt-4 text-sm">
              You're in — you've joined <strong>{state.storeName}</strong> as <strong>{state.roleLabel}</strong>.
              Your seller center now shows the sections your role covers.
            </p>
            <button
              onClick={() => router.push("/seller/dashboard")}
              className="mt-6 rounded-lg bg-primary px-5 py-2 text-sm font-medium text-primary-foreground"
            >
              Go to the dashboard
            </button>
          </>
        )}
        {state.kind === "error" && (
          <>
            <p className="mt-4 text-sm text-destructive">{state.message}</p>
            <p className="mt-3 text-sm text-muted-foreground">
              If you're not signed in yet, <Link href="/sign-in" className="underline">sign in</Link> with the
              email the invitation was sent to, then open the email link again.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export default function AcceptTeamInvitePage() {
  return (
    <Suspense>
      <AcceptInner />
    </Suspense>
  );
}
