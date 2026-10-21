"use client";

// Affiliate Portal dashboard — shell and design converted from
// affilate_dashboard.html (classes/CSS carried over, scoped in
// affiliate-dashboard.css), wired to the real affiliate tables via
// /api/affiliates/dashboard and /api/affiliates/links. Every number on
// this page is a live read; sections with no data yet render the
// mockup's empty states, never sample figures.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import "./affiliate-dashboard.css";

type Profile = {
  id: string;
  display_name: string | null;
  email: string;
  status: string;
  tier: string;
  niche: string | null;
  audience_size: string | null;
  bio: string | null;
  created_at: string;
};
type AffLink = {
  id: string;
  code: string;
  destination: string;
  label: string | null;
  clicks: number;
  created_at: string;
};
type LedgerRow = {
  id: string;
  amount_cents: number;
  status: string;
  description: string | null;
  created_at: string;
};
type HookSub = {
  id: string;
  url: string;
  events: string[];
  active: boolean;
  created_at: string;
};
type HookDelivery = {
  id: string;
  event: string;
  status: string;
  response_code: number | null;
  error: string | null;
  created_at: string;
};
// Mirrors AFFILIATE_EVENTS in src/lib/affiliate-hooks.ts (the lib is
// server-only, so the list is repeated here for the checkboxes).
const HOOK_EVENTS = [
  "application.submitted",
  "application.approved",
  "link.created",
  "conversion.created",
  "commission.approved",
  "payout.paid",
  "ping",
];
type Payout = {
  id: string;
  amount_cents: number;
  status: string;
  method: string | null;
  created_at: string;
};
type Product = { id: string; name: string; brand: string | null; price: number | null };
type DashData = {
  profile: Profile | null;
  links?: AffLink[];
  totals?: { earned_cents: number; pending_cents: number; clicks: number; conversions: number };
  ledger?: LedgerRow[];
  payouts?: Payout[];
  products?: Product[];
};

const NAV = [
  { id: "overview", label: "Overview" },
  { id: "application", label: "Application" },
  { id: "profile", label: "Profile" },
  { id: "links", label: "Tracking Links" },
  { id: "hooks", label: "Webhooks" },
  { id: "catalog", label: "Product Catalog" },
  { id: "invites", label: "Shop Invites" },
  { id: "social", label: "Social Promotion" },
  { id: "channels", label: "Channels" },
  { id: "treasury", label: "Treasury" },
  { id: "agreements", label: "Agreements" },
  { id: "docs", label: "Docs Vault" },
  { id: "reporting", label: "Reporting" },
] as const;

const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

export default function AffiliateDashboardPage() {
  const [view, setView] = useState<string>("overview");
  const [data, setData] = useState<DashData | null>(null);
  const [dest, setDest] = useState("");
  const [label, setLabel] = useState("");
  const [creating, setCreating] = useState(false);
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/affiliates/dashboard");
    if (res.ok) setData(await res.json());
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
  }, [load]);

  const profile = data?.profile ?? null;
  const approved = profile?.status === "active" || profile?.status === "approved";
  const totals = data?.totals ?? { earned_cents: 0, pending_cents: 0, clicks: 0, conversions: 0 };
  const links = data?.links ?? [];
  const topLinks = [...links].sort((a, b) => b.clicks - a.clicks).slice(0, 5);

  // ---- Webhooks view state ----
  const [hookSubs, setHookSubs] = useState<HookSub[]>([]);
  const [hookDeliveries, setHookDeliveries] = useState<HookDelivery[]>([]);
  const [hookUrl, setHookUrl] = useState("");
  const [hookEvents, setHookEvents] = useState<string[]>([...HOOK_EVENTS]);
  const [creatingHook, setCreatingHook] = useState(false);
  const [lastSecret, setLastSecret] = useState<string | null>(null);
  const [hookMsg, setHookMsg] = useState<string | null>(null);

  const loadHooks = useCallback(async () => {
    const res = await fetch("/api/affiliates/hooks");
    if (res.ok) {
      const j = await res.json();
      setHookSubs(j.subscriptions ?? []);
      setHookDeliveries(j.deliveries ?? []);
    }
  }, []);

  useEffect(() => {
    if (view === "hooks") void loadHooks();
  }, [view, loadHooks]);

  async function createHook() {
    setCreatingHook(true);
    setHookMsg(null);
    try {
      const res = await fetch("/api/affiliates/hooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: hookUrl, events: hookEvents }),
      });
      if (res.ok) {
        const j = await res.json();
        setLastSecret(j.subscription?.secret ?? null);
        setHookUrl("");
        await loadHooks();
      } else {
        setHookMsg("Could not create that subscription — check the URL and try again.");
      }
    } finally {
      setCreatingHook(false);
    }
  }

  async function testPing() {
    setHookMsg(null);
    const res = await fetch("/api/affiliates/hooks/test", { method: "POST" });
    if (res.ok) {
      const j = await res.json();
      const results = (j.results ?? []) as { ok: boolean }[];
      const okCount = results.filter((r) => r.ok).length;
      setHookMsg(
        results.length
          ? `Ping sent: ${okCount} of ${results.length} subscriptions answered OK.`
          : "No active subscriptions to ping yet.",
      );
      await loadHooks();
    } else {
      setHookMsg("Test ping failed — try again in a moment.");
    }
  }

  async function removeHook(id: string) {
    await fetch(`/api/affiliates/hooks?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await loadHooks();
  }

  async function createLink(destination?: string, linkLabel?: string) {
    setCreating(true);
    try {
      const res = await fetch("/api/affiliates/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destination: destination ?? dest,
          label: linkLabel ?? label,
        }),
      });
      if (res.ok) {
        setDest("");
        setLabel("");
        await load();
      }
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="affd-scope">
      <div className="layout">
        <aside className="sidebar">
          <div className="brand">
            <span className="mark">p</span>
            <span>all about pawz.</span>
          </div>
          <div className="side-label">Affiliate Portal</div>
          {NAV.map((n) => (
            <button
              key={n.id}
              className={`navitem ${view === n.id ? "active" : ""}`}
              onClick={() => setView(n.id)}
            >
              {n.label}
            </button>
          ))}
          <div className="sidebar-foot">
            <div className="profile-mini">
              <div className="avatar">{(profile?.display_name ?? "A").slice(0, 1)}</div>
              <div>
                <strong>{profile?.display_name ?? "Affiliate"}</strong>
                <small>{profile ? profile.status : "No application"}</small>
              </div>
            </div>
            <Link className="cap-link" href="/affiliate">
              Program home
            </Link>
          </div>
        </aside>

        <main className="main">
          <div className="topbar">
            <div className="crumb">Affiliates / {NAV.find((n) => n.id === view)?.label}</div>
            <div className="top-actions">
              <span className={`pill ${approved ? "positive" : "pending"}`}>
                {profile ? profile.status : "not applied"}
              </span>
            </div>
          </div>

          <div className="content">
            {!data && <p className="muted">Loading your dashboard…</p>}

            {data && !profile && (
              <div className="card">
                <div className="eyebrow">Application</div>
                <h2>Apply to become an affiliate</h2>
                <p className="muted">
                  Signing in doesn&apos;t make you an affiliate — this application
                  does. Tell us about your audience; applications are reviewed by
                  our team, and this dashboard unlocks when yours is approved.
                </p>
                <ApplyForm onApplied={() => void load()} />
              </div>
            )}

            {data && profile && view === "overview" && (
              <>
                <div className="pagehead">
                  <div>
                    <div className="eyebrow">Affiliate Portal</div>
                    <h1>{profile.display_name ?? "Welcome"}</h1>
                    <p className="muted">
                      {approved
                        ? "Your program is live. Share your links and watch the impact grow."
                        : "Your application is with our team. Everything unlocks the moment it's approved."}
                    </p>
                  </div>
                </div>
                <div className="stats">
                  <div className="card stat-top">
                    <span className="small muted">Link clicks</span>
                    <div className="stat-value">{totals.clicks}</div>
                  </div>
                  <div className="card stat-top">
                    <span className="small muted">Attributed orders</span>
                    <div className="stat-value">{totals.conversions}</div>
                  </div>
                  <div className="card stat-top">
                    <span className="small muted">Earned commissions</span>
                    <div className="stat-value">{money(totals.earned_cents)}</div>
                  </div>
                  <div className="card stat-top">
                    <span className="small muted">Pending commissions</span>
                    <div className="stat-value">{money(totals.pending_cents)}</div>
                  </div>
                </div>
                <div className="grid2">
                  <div className="card">
                    <div className="card-head">
                      <h2>Top-performing links</h2>
                    </div>
                    {topLinks.length === 0 && (
                      <p className="emptyline">No links yet — generate your first tracking link.</p>
                    )}
                    {topLinks.map((l) => (
                      <div className="listrow" key={l.id}>
                        <span className="rowtext">{l.label ?? l.destination}</span>
                        <span className="rightval">{l.clicks} clicks</span>
                      </div>
                    ))}
                  </div>
                  <div className="card">
                    <div className="card-head">
                      <h2>Onboarding progress</h2>
                    </div>
                    <div className="listrow">
                      <span className="rowtext">Application submitted</span>
                      <span className="rightval positive">Done</span>
                    </div>
                    <div className="listrow">
                      <span className="rowtext">Team review</span>
                      <span className="rightval">{approved ? "Approved" : "In review"}</span>
                    </div>
                    <div className="listrow">
                      <span className="rowtext">First tracking link</span>
                      <span className="rightval">{links.length ? "Done" : "Not yet"}</span>
                    </div>
                    <div className="listrow">
                      <span className="rowtext">Payout method</span>
                      <span className="rightval">Set in Treasury</span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {data && profile && view === "application" && (
              <div className="card">
                <div className="card-head">
                  <h2>Application checklist</h2>
                  <span className={`pill ${approved ? "positive" : "pending"}`}>{profile.status}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Applied</span>
                  <span className="rightval">{new Date(profile.created_at).toLocaleDateString()}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Creator type / platform</span>
                  <span className="rightval">{profile.niche ?? "—"}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Audience size</span>
                  <span className="rightval">{profile.audience_size ?? "—"}</span>
                </div>
                <p className="muted">
                  Applications are reviewed in the admin CRM queue. When the team
                  approves yours, this status flips to active and link generation unlocks.
                </p>
              </div>
            )}

            {data && profile && view === "profile" && (
              <div className="card">
                <div className="card-head">
                  <h2>Personal profile</h2>
                </div>
                <div className="listrow">
                  <span className="rowtext">Name</span>
                  <span className="rightval">{profile.display_name ?? "—"}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Email</span>
                  <span className="rightval">{profile.email}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Tier</span>
                  <span className="rightval">{profile.tier}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">About</span>
                  <span className="rightval">{profile.bio ?? "—"}</span>
                </div>
              </div>
            )}

            {data && profile && view === "links" && (
              <>
                <div className="card">
                  <div className="card-head">
                    <h2>Link generator</h2>
                  </div>
                  {approved ? (
                    <div className="formgrid">
                      <div className="field">
                        <label>Destination (path or URL)</label>
                        <input
                          value={dest}
                          onChange={(e) => setDest(e.target.value)}
                          placeholder="/shop"
                        />
                      </div>
                      <div className="field">
                        <label>Label</label>
                        <input
                          value={label}
                          onChange={(e) => setLabel(e.target.value)}
                          placeholder="Instagram bio"
                        />
                      </div>
                      <div className="actions">
                        <button
                          className="btn primary"
                          disabled={creating || !dest}
                          onClick={() => void createLink()}
                        >
                          Generate link
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="emptyline">
                      Link generation unlocks when your application is approved.
                    </p>
                  )}
                </div>
                <div className="card">
                  <div className="card-head">
                    <h2>Link performance</h2>
                  </div>
                  {links.length === 0 && <p className="emptyline">No links yet.</p>}
                  {links.map((l) => (
                    <div className="listrow" key={l.id}>
                      <span className="rowtext">
                        {origin}/r/{l.code} → {l.destination}
                      </span>
                      <span className="rightval">{l.clicks} clicks</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {data && profile && view === "hooks" && (
              <>
                <div className="card">
                  <div className="card-head">
                    <h2>Add a webhook</h2>
                  </div>
                  <div className="formgrid">
                    <div className="field full">
                      <label>Endpoint URL</label>
                      <input
                        value={hookUrl}
                        onChange={(e) => setHookUrl(e.target.value)}
                        placeholder="https://your-site.com/hooks/aapawz"
                      />
                    </div>
                    <div className="field full">
                      <label>Events</label>
                      {HOOK_EVENTS.map((ev) => (
                        <label key={ev} className="rowtext" style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                          <input
                            type="checkbox"
                            checked={hookEvents.includes(ev)}
                            onChange={(e) =>
                              setHookEvents((prev) =>
                                e.target.checked
                                  ? [...prev, ev]
                                  : prev.filter((x) => x !== ev),
                              )
                            }
                          />
                          {ev}
                        </label>
                      ))}
                    </div>
                    <div className="actions">
                      <button
                        className="btn primary"
                        disabled={creatingHook || !hookUrl || hookEvents.length === 0}
                        onClick={() => void createHook()}
                      >
                        Create webhook
                      </button>
                      <button className="btn" onClick={() => void testPing()}>
                        Send test ping
                      </button>
                    </div>
                  </div>
                  {lastSecret && (
                    <p className="notice show">
                      Subscription created. Your signing secret (shown once — store
                      it now): <strong>{lastSecret}</strong>
                    </p>
                  )}
                  {hookMsg && <p className="muted">{hookMsg}</p>}
                  <p className="muted">
                    Events are POSTed as JSON with an <code>x-aap-signature</code>{" "}
                    header: hex HMAC-SHA256 of the raw body using your secret.
                  </p>
                </div>
                <div className="card">
                  <div className="card-head">
                    <h2>Your subscriptions</h2>
                  </div>
                  {hookSubs.length === 0 && (
                    <p className="emptyline">No webhooks yet — add your first endpoint above.</p>
                  )}
                  {hookSubs.map((s) => (
                    <div className="listrow" key={s.id}>
                      <span className="rowtext">
                        {s.url}
                        <small style={{ display: "block" }}>
                          {s.events.join(", ") || "no events"} ·{" "}
                          {s.active ? "active" : "paused"} ·{" "}
                          {new Date(s.created_at).toLocaleDateString()}
                        </small>
                      </span>
                      <button className="btn" onClick={() => void removeHook(s.id)}>
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
                <div className="card">
                  <div className="card-head">
                    <h2>Recent deliveries</h2>
                  </div>
                  {hookDeliveries.length === 0 && (
                    <p className="emptyline">No deliveries yet — send a test ping to see one here.</p>
                  )}
                  {hookDeliveries.map((d) => (
                    <div className="listrow" key={d.id}>
                      <span className="rowtext">
                        {d.event} · {d.status}
                        {d.error ? ` · ${d.error}` : ""}
                      </span>
                      <span className="rightval">
                        {d.response_code ?? "—"} ·{" "}
                        {new Date(d.created_at).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {data && profile && view === "catalog" && (
              <div className="card">
                <div className="card-head">
                  <h2>Discover products</h2>
                </div>
                {(data.products ?? []).length === 0 && (
                  <p className="emptyline">No products available right now.</p>
                )}
                {(data.products ?? []).map((p) => (
                  <div className="listrow" key={p.id}>
                    <span className="rowtext">
                      {p.name}
                      {p.brand ? ` · ${p.brand}` : ""}
                      {p.price != null ? ` · $${Number(p.price).toFixed(2)}` : ""}
                    </span>
                    {approved && (
                      <button
                        className="btn"
                        onClick={() => void createLink("/shop", p.name)}
                      >
                        Create link
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {data && profile && view === "treasury" && (
              <>
                <div className="card">
                  <div className="card-head">
                    <h2>Wallet activity</h2>
                  </div>
                  {(data.ledger ?? []).length === 0 && (
                    <p className="emptyline">No commission activity yet.</p>
                  )}
                  {(data.ledger ?? []).map((r) => (
                    <div className="listrow" key={r.id}>
                      <span className="rowtext">
                        {r.description ?? "Commission"} · {r.status}
                      </span>
                      <span className="rightval">{money(r.amount_cents)}</span>
                    </div>
                  ))}
                </div>
                <div className="card">
                  <div className="card-head">
                    <h2>Payouts</h2>
                  </div>
                  {(data.payouts ?? []).length === 0 && (
                    <p className="emptyline">
                      No payouts yet. Payout methods are confirmed during onboarding;
                      payouts appear here once commissions clear.
                    </p>
                  )}
                  {(data.payouts ?? []).map((p) => (
                    <div className="listrow" key={p.id}>
                      <span className="rowtext">
                        {new Date(p.created_at).toLocaleDateString()} · {p.status}
                      </span>
                      <span className="rightval">{money(p.amount_cents)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {data && profile && view === "reporting" && (
              <div className="card">
                <div className="card-head">
                  <h2>Reporting</h2>
                </div>
                <div className="listrow">
                  <span className="rowtext">Total clicks</span>
                  <span className="rightval">{totals.clicks}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Attributed orders</span>
                  <span className="rightval">{totals.conversions}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Earned</span>
                  <span className="rightval">{money(totals.earned_cents)}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Pending</span>
                  <span className="rightval">{money(totals.pending_cents)}</span>
                </div>
              </div>
            )}

            {data && profile && ["invites", "social", "channels", "agreements", "docs"].includes(view) && (
              <div className="card">
                <div className="card-head">
                  <h2>{NAV.find((n) => n.id === view)?.label}</h2>
                </div>
                <p className="emptyline">
                  Nothing here yet. This section lights up as your program activity
                  begins — your links, earnings, and payouts are live today in the
                  sections above.
                </p>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

// The application capture — the same fields the program landing page
// collects (name, email, handle, platform, audience, kind, about),
// posted to /api/affiliates/apply. Submitting creates the pending
// affiliate profile + the admin CRM lead; approval happens there.
function ApplyForm({ onApplied }: { onApplied: () => void }) {
  const [form, setForm] = useState({
    name: "",
    email: "",
    handle: "",
    platform: "TikTok",
    audience: "",
    kind: "",
    about: "",
  });
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state === "sending") return;
    setState("sending");
    try {
      const res = await fetch("/api/affiliates/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error("apply failed");
      setState("done");
      onApplied();
    } catch {
      setState("error");
    }
  };

  if (state === "done") {
    return (
      <p className="muted">
        Application received — it&apos;s with our team now. This page will show
        your application status, and the full dashboard unlocks on approval.
      </p>
    );
  }

  return (
    <form className="formgrid" onSubmit={submit}>
      <div className="field">
        <label>Your name</label>
        <input required value={form.name} onChange={set("name")} placeholder="Full name" />
      </div>
      <div className="field">
        <label>Email</label>
        <input required type="email" value={form.email} onChange={set("email")} placeholder="you@example.com" />
      </div>
      <div className="field">
        <label>Social handle</label>
        <input required value={form.handle} onChange={set("handle")} placeholder="@yourhandle" />
      </div>
      <div className="field">
        <label>Main platform</label>
        <select value={form.platform} onChange={set("platform")}>
          <option>TikTok</option>
          <option>Instagram</option>
          <option>YouTube</option>
          <option>Facebook</option>
          <option>Blog / Website</option>
          <option>Other</option>
        </select>
      </div>
      <div className="field">
        <label>Audience size</label>
        <input value={form.audience} onChange={set("audience")} placeholder="e.g. 12,000 followers" />
      </div>
      <div className="field">
        <label>What kind of creator are you?</label>
        <input value={form.kind} onChange={set("kind")} placeholder="e.g. Dog trainer, groomer, pet parent" />
      </div>
      <div className="field">
        <label>About your content</label>
        <textarea value={form.about} onChange={set("about")} placeholder="What do you post, and who watches?" rows={3} />
      </div>
      <div className="actions">
        <button className="btn primary" type="submit" disabled={state === "sending"}>
          {state === "sending" ? "Submitting…" : "Submit application"}
        </button>
        {state === "error" && (
          <span className="muted">That didn&apos;t go through — check the fields and try again.</span>
        )}
      </div>
    </form>
  );
}
