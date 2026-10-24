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
  sub_id: string | null;
  active: boolean;
  clicks: number;
  conversions: number;
  earned_cents: number;
  created_at: string;
};
type Totals = {
  earned_cents: number;
  paid_cents: number;
  pending_cents: number;
  earned_mtd_cents: number;
  earned_ytd_cents: number;
  clicks: number;
  conversions: number;
  conversion_rate: number;
  available_cents: number;
};
type Program = {
  rate_bps: number | null;
  cookie_days: number;
  payout_threshold_cents: number;
  payout_day_of_month: number;
  next_payout_date: string;
};
type PayoutMethod = {
  id: string;
  method_type: string;
  is_default: boolean;
  details: Record<string, unknown>;
  created_at: string;
};
type AffNotification = {
  id: string;
  notification_type: string;
  title: string;
  body: string | null;
  is_read: boolean;
  created_at: string;
};
type ProductPerf = {
  product_id: string;
  name: string;
  orders: number;
  units: number;
  revenue: number;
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
  paid_at: string | null;
};
type Product = { id: string; name: string; brand: string | null; price: number | null };
type DashData = {
  profile: Profile | null;
  links?: AffLink[];
  totals?: Totals;
  program?: Program;
  tier_progress?: {
    current: string;
    next: string | null;
    next_threshold_cents: number | null;
    earned_cents: number;
    pct: number;
  } | null;
  ledger?: LedgerRow[];
  payouts?: Payout[];
  payout_methods?: PayoutMethod[];
  products?: Product[];
  product_performance?: ProductPerf[];
  notifications?: AffNotification[];
  series?: { day: string; clicks: number; conversions: number }[];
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
  const totals: Totals = data?.totals ?? {
    earned_cents: 0,
    paid_cents: 0,
    pending_cents: 0,
    earned_mtd_cents: 0,
    earned_ytd_cents: 0,
    clicks: 0,
    conversions: 0,
    conversion_rate: 0,
    available_cents: 0,
  };
  const links = data?.links ?? [];
  const topLinks = [...links].sort((a, b) => b.clicks - a.clicks).slice(0, 5);
  const program = data?.program;
  const payoutMethods = data?.payout_methods ?? [];
  const notifications = data?.notifications ?? [];
  const productPerf = data?.product_performance ?? [];
  const series = data?.series ?? [];

  // ---- Money-spine view state (BL-4) ----
  const [subId, setSubId] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [payoutMsg, setPayoutMsg] = useState<string | null>(null);
  const [requestingPayout, setRequestingPayout] = useState(false);
  const [pmType, setPmType] = useState<"stripe" | "manual">("stripe");
  const [pmAccount, setPmAccount] = useState("");
  const [pmNote, setPmNote] = useState("");
  const [pmBusy, setPmBusy] = useState(false);
  const [pmMsg, setPmMsg] = useState<string | null>(null);
  const [profForm, setProfForm] = useState({
    display_name: "",
    bio: "",
    niche: "",
    audience_size: "",
  });
  const [profBusy, setProfBusy] = useState(false);
  const [profMsg, setProfMsg] = useState<string | null>(null);
  const [range, setRange] = useState<7 | 30>(30);

  // ---- Promo code state (affiliate-issued discount code) ----
  const [promo, setPromo] = useState<{
    enabled: boolean;
    discountPercent: number | null;
    code: string | null;
    couponId: string | null;
    redemptions: number;
  } | null>(null);
  const [promoDraft, setPromoDraft] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoMsg, setPromoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (view !== "links" || !approved) return;
    let live = true;
    fetch("/api/affiliates/promo-code")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (live && j?.promo) setPromo(j.promo);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [view, approved]);

  async function issuePromoCode() {
    const code = promoDraft.trim();
    if (!code) return;
    setPromoBusy(true);
    setPromoMsg(null);
    try {
      const r = await fetch("/api/affiliates/promo-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.promo) {
        setPromo(j.promo);
        setPromoDraft("");
        setPromoMsg("Your promo code is live — it discounts at checkout and credits the sale to you.");
      } else {
        setPromoMsg(j?.message || "That code could not be issued — try another.");
      }
    } catch {
      setPromoMsg("Something went wrong — try again.");
    } finally {
      setPromoBusy(false);
    }
  }

  useEffect(() => {
    if (profile) {
      setProfForm({
        display_name: profile.display_name ?? "",
        bio: profile.bio ?? "",
        niche: profile.niche ?? "",
        audience_size: profile.audience_size ?? "",
      });
    }
    // Re-seed the form when a different profile loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  async function copyText(text: string, tag: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(tag);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  function shareUrl(url: string, title: string) {
    if (typeof navigator !== "undefined" && "share" in navigator) {
      void navigator.share({ title, url }).catch(() => undefined);
    } else {
      void copyText(url, "share");
    }
  }

  async function requestPayout() {
    setRequestingPayout(true);
    setPayoutMsg(null);
    try {
      const res = await fetch("/api/affiliates/payouts", { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        setPayoutMsg("Payout requested — it is with the program team for execution.");
        await load();
      } else {
        setPayoutMsg(j.message || "That payout request could not be placed.");
      }
    } finally {
      setRequestingPayout(false);
    }
  }

  async function addPayoutMethod() {
    setPmBusy(true);
    setPmMsg(null);
    try {
      const res = await fetch("/api/affiliates/payout-methods", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method_type: pmType,
          stripe_account_id: pmAccount,
          note: pmNote,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        setPmAccount("");
        setPmNote("");
        setPmMsg("Payout method saved.");
        await load();
      } else {
        setPmMsg(
          j.error === "valid_stripe_account_id_required"
            ? "Enter your Stripe Connect account id (it starts with acct_)."
            : "That payout method could not be saved.",
        );
      }
    } finally {
      setPmBusy(false);
    }
  }

  async function removePayoutMethod(id: string) {
    await fetch(`/api/affiliates/payout-methods?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await load();
  }

  async function saveProfile() {
    setProfBusy(true);
    setProfMsg(null);
    try {
      const res = await fetch("/api/affiliates/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profForm),
      });
      if (res.ok) {
        setProfMsg("Profile saved.");
        await load();
      } else {
        setProfMsg("Profile could not be saved — try again.");
      }
    } finally {
      setProfBusy(false);
    }
  }

  async function patchLink(id: string, patch: Record<string, unknown>) {
    await fetch("/api/affiliates/links", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patch }),
    });
    await load();
  }

  async function removeLink(id: string) {
    await fetch(`/api/affiliates/links?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await load();
  }

  function downloadCsv(filename: string, header: string[], rows: (string | number)[][]) {
    const esc = (v: string | number) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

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
          sub_id: subId,
        }),
      });
      if (res.ok) {
        setDest("");
        setLabel("");
        setSubId("");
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
                {approved && (
                  <div className="card">
                    <div className="actions" style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <button className="btn primary" onClick={() => setView("links")}>
                        Generate tracking link
                      </button>
                      <button
                        className="btn"
                        disabled={!topLinks.length}
                        onClick={() => topLinks[0] && void copyText(`${origin}/r/${topLinks[0].code}`, "top")}
                      >
                        {copied === "top" ? "Copied" : "Copy top link"}
                      </button>
                      <button
                        className="btn"
                        disabled={!topLinks.length}
                        onClick={() => topLinks[0] && shareUrl(`${origin}/r/${topLinks[0].code}`, "All About Pawz")}
                      >
                        Share to social
                      </button>
                      <button
                        className="btn"
                        disabled={requestingPayout || totals.available_cents <= 0}
                        onClick={() => void requestPayout()}
                      >
                        Request payout
                      </button>
                    </div>
                    {payoutMsg && <p className="muted">{payoutMsg}</p>}
                  </div>
                )}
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
                    <span className="small muted">Conversion rate</span>
                    <div className="stat-value">
                      {(totals.conversion_rate * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="card stat-top">
                    <span className="small muted">Earned commissions (lifetime)</span>
                    <div className="stat-value">{money(totals.earned_cents)}</div>
                  </div>
                </div>
                <div className="stats">
                  <div className="card stat-top">
                    <span className="small muted">Earned this month</span>
                    <div className="stat-value">{money(totals.earned_mtd_cents)}</div>
                  </div>
                  <div className="card stat-top">
                    <span className="small muted">Earned this year</span>
                    <div className="stat-value">{money(totals.earned_ytd_cents)}</div>
                  </div>
                  <div className="card stat-top">
                    <span className="small muted">Paid out</span>
                    <div className="stat-value">{money(totals.paid_cents)}</div>
                  </div>
                  <div className="card stat-top">
                    <span className="small muted">Pending commissions</span>
                    <div className="stat-value">{money(totals.pending_cents)}</div>
                  </div>
                </div>
                <div className="stats">
                  <div className="card stat-top">
                    <span className="small muted">Available balance</span>
                    <div className="stat-value">{money(totals.available_cents)}</div>
                  </div>
                  <div className="card stat-top">
                    <span className="small muted">Next payout date</span>
                    <div className="stat-value">
                      {program
                        ? new Date(`${program.next_payout_date}T12:00:00`).toLocaleDateString()
                        : "—"}
                    </div>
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
                        <button
                          className="btn"
                          onClick={() => void copyText(`${origin}/r/${l.code}`, l.id)}
                        >
                          {copied === l.id ? "Copied" : "Copy"}
                        </button>
                        <button
                          className="btn"
                          onClick={() => shareUrl(`${origin}/r/${l.code}`, l.label ?? "All About Pawz")}
                        >
                          Share
                        </button>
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
                      <span className="rightval">{payoutMethods.length ? "Done" : "Set in Treasury"}</span>
                    </div>
                    <div className="listrow">
                      <span className="rowtext">First attributed order</span>
                      <span className="rightval">{totals.conversions ? "Done" : "Not yet"}</span>
                    </div>
                  </div>
                </div>
                {data.tier_progress && (
                  <div className="card">
                    <div className="card-head">
                      <h2>Tier progress</h2>
                      <span className="pill">{data.tier_progress.current}</span>
                    </div>
                    {data.tier_progress.next ? (
                      <>
                        <div
                          style={{
                            height: "8px",
                            borderRadius: "4px",
                            background: "#e5e5e0",
                            overflow: "hidden",
                          }}
                        >
                          <div
                            style={{
                              height: "100%",
                              width: `${data.tier_progress.pct}%`,
                              background: "#17191c",
                            }}
                          />
                        </div>
                        <p className="muted">
                          {money(data.tier_progress.earned_cents)} earned of{" "}
                          {money(data.tier_progress.next_threshold_cents ?? 0)} toward{" "}
                          {data.tier_progress.next}.
                        </p>
                      </>
                    ) : (
                      <p className="muted">
                        You hold the highest tier the program defines. Lifetime earned:{" "}
                        {money(data.tier_progress.earned_cents)}.
                      </p>
                    )}
                  </div>
                )}
                <div className="card">
                  <div className="card-head">
                    <h2>Notifications</h2>
                  </div>
                  {notifications.length === 0 && (
                    <p className="emptyline">
                      Nothing yet — commission approvals and payouts land here as they happen.
                    </p>
                  )}
                  {notifications.map((n) => (
                    <div className="listrow" key={n.id}>
                      <span className="rowtext">
                        {n.title}
                        {n.body ? <small style={{ display: "block" }}>{n.body}</small> : null}
                      </span>
                      <span className="rightval">
                        {new Date(n.created_at).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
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
                <div className="listrow">
                  <span className="rowtext">Payout method</span>
                  <span className="rightval">
                    {payoutMethods.length ? "On file (Treasury)" : "Add one in Treasury"}
                  </span>
                </div>
                <p className="muted">
                  Applications are reviewed at the admin affiliate desk. When the team
                  approves yours, this status flips to active and link generation unlocks.
                </p>
              </div>
            )}

            {data && profile && view === "profile" && (
              <div className="card">
                <div className="card-head">
                  <h2>Personal profile</h2>
                  <span className={`pill ${approved ? "positive" : "pending"}`}>{profile.status}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Email</span>
                  <span className="rightval">{profile.email}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Tier (set by the program team)</span>
                  <span className="rightval">{profile.tier}</span>
                </div>
                <div className="formgrid">
                  <div className="field">
                    <label>Display name</label>
                    <input
                      value={profForm.display_name}
                      onChange={(e) => setProfForm((f) => ({ ...f, display_name: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label>Creator type / platform</label>
                    <input
                      value={profForm.niche}
                      onChange={(e) => setProfForm((f) => ({ ...f, niche: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label>Audience size</label>
                    <input
                      value={profForm.audience_size}
                      onChange={(e) => setProfForm((f) => ({ ...f, audience_size: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label>About your content</label>
                    <textarea
                      rows={3}
                      value={profForm.bio}
                      onChange={(e) => setProfForm((f) => ({ ...f, bio: e.target.value }))}
                    />
                  </div>
                  <div className="actions">
                    <button
                      className="btn primary"
                      disabled={profBusy}
                      onClick={() => void saveProfile()}
                    >
                      Save profile
                    </button>
                  </div>
                </div>
                {profMsg && <p className="muted">{profMsg}</p>}
                <p className="muted">
                  Payout methods live in Treasury; notification preferences follow your
                  account settings.
                </p>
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
                      <div className="field">
                        <label>Sub-ID (optional — campaign / placement tag)</label>
                        <input
                          value={subId}
                          onChange={(e) => setSubId(e.target.value)}
                          placeholder="spring-video-1"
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
                    <h2>Your promo code</h2>
                  </div>
                  {promo === null ? (
                    <p className="emptyline">Loading your promo code…</p>
                  ) : !promo.enabled ? (
                    <p className="emptyline">
                      Promo codes are not enabled for the program yet. When they
                      are, your code will give shoppers a discount at checkout
                      and credit the sale to you.
                    </p>
                  ) : (
                    <>
                      {promo.code ? (
                        <div className="listrow">
                          <span className="rowtext">
                            <strong>{promo.code}</strong>
                            <small style={{ display: "block" }}>
                              {promo.discountPercent}% off at checkout ·{" "}
                              {promo.redemptions}{" "}
                              {promo.redemptions === 1 ? "redemption" : "redemptions"}{" "}
                              so far
                            </small>
                          </span>
                          <button
                            className="btn"
                            onClick={() => void copyText(promo.code as string, "promo")}
                          >
                            {copied === "promo" ? "Copied" : "Copy"}
                          </button>
                          <button
                            className="btn"
                            onClick={() => shareUrl(`${origin}/shop`, promo.code as string)}
                          >
                            Share
                          </button>
                        </div>
                      ) : (
                        <p className="emptyline">
                          You have not issued a promo code yet. Your code gives
                          shoppers {promo.discountPercent}% off and credits the
                          sale to you when they check out with it.
                        </p>
                      )}
                      <div className="formgrid">
                        <div className="field">
                          <label>{promo.code ? "Replace your code" : "Choose your code"}</label>
                          <input
                            value={promoDraft}
                            onChange={(e) => setPromoDraft(e.target.value.toUpperCase())}
                            placeholder="e.g. SHANE10"
                            maxLength={24}
                          />
                        </div>
                        <div className="actions">
                          <button
                            className="btn primary"
                            disabled={promoBusy || !promoDraft.trim()}
                            onClick={() => void issuePromoCode()}
                          >
                            {promo.code ? "Replace code" : "Issue code"}
                          </button>
                        </div>
                      </div>
                      {promo.code && (
                        <p className="emptyline">
                          Replacing your code retires the old one immediately —
                          it stops discounting at checkout.
                        </p>
                      )}
                      {promoMsg && <p className="emptyline">{promoMsg}</p>}
                    </>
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
                        <small style={{ display: "block" }}>
                          {l.label ?? "Unlabeled"}
                          {l.sub_id ? ` · sub: ${l.sub_id}` : ""} ·{" "}
                          {l.active ? "active" : "paused"}
                        </small>
                      </span>
                      <span className="rightval">
                        {l.clicks} clicks · {l.conversions} orders · {money(l.earned_cents)}
                      </span>
                      <button
                        className="btn"
                        onClick={() => void copyText(`${origin}/r/${l.code}`, l.id)}
                      >
                        {copied === l.id ? "Copied" : "Copy"}
                      </button>
                      <button
                        className="btn"
                        onClick={() => shareUrl(`${origin}/r/${l.code}`, l.label ?? "All About Pawz")}
                      >
                        Share
                      </button>
                      <button
                        className="btn"
                        onClick={() => void patchLink(l.id, { active: !l.active })}
                      >
                        {l.active ? "Pause" : "Activate"}
                      </button>
                      <button className="btn" onClick={() => void removeLink(l.id)}>
                        Remove
                      </button>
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
                {(data.products ?? []).map((p) => {
                  const perf = productPerf.find((x) => x.product_id === p.id);
                  return (
                    <div className="listrow" key={p.id}>
                      <span className="rowtext">
                        {p.name}
                        {p.brand ? ` · ${p.brand}` : ""}
                        {p.price != null ? ` · $${Number(p.price).toFixed(2)}` : ""}
                        {perf ? (
                          <small style={{ display: "block" }}>
                            Your performance: {perf.orders} attributed orders ·{" "}
                            {perf.units} units · ${perf.revenue.toFixed(2)} revenue
                          </small>
                        ) : null}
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
                  );
                })}
              </div>
            )}

            {data && profile && view === "treasury" && (
              <>
                <div className="card">
                  <div className="card-head">
                    <h2>Balance</h2>
                  </div>
                  <div className="listrow">
                    <span className="rowtext">Available (approved, ready to request)</span>
                    <span className="rightval">{money(totals.available_cents)}</span>
                  </div>
                  <div className="listrow">
                    <span className="rowtext">Pending approval</span>
                    <span className="rightval">{money(totals.pending_cents)}</span>
                  </div>
                  <div className="listrow">
                    <span className="rowtext">Paid out (lifetime)</span>
                    <span className="rightval">{money(totals.paid_cents)}</span>
                  </div>
                  <div className="listrow">
                    <span className="rowtext">Program rate</span>
                    <span className="rightval">
                      {program?.rate_bps != null
                        ? `${(program.rate_bps / 100).toFixed(2)}%`
                        : "Not configured yet"}
                    </span>
                  </div>
                  <div className="listrow">
                    <span className="rowtext">Next payout date</span>
                    <span className="rightval">
                      {program
                        ? new Date(`${program.next_payout_date}T12:00:00`).toLocaleDateString()
                        : "—"}
                    </span>
                  </div>
                  <div className="actions">
                    <button
                      className="btn primary"
                      disabled={requestingPayout || totals.available_cents <= 0}
                      onClick={() => void requestPayout()}
                    >
                      Request payout
                    </button>
                  </div>
                  {program && program.payout_threshold_cents > 0 && (
                    <p className="muted">
                      Payouts open at {money(program.payout_threshold_cents)} of available
                      balance.
                    </p>
                  )}
                  {payoutMsg && <p className="muted">{payoutMsg}</p>}
                </div>
                <div className="card">
                  <div className="card-head">
                    <h2>Payout methods</h2>
                  </div>
                  {payoutMethods.length === 0 && (
                    <p className="emptyline">
                      No payout method yet — add one so payouts have somewhere to go.
                    </p>
                  )}
                  {payoutMethods.map((m) => (
                    <div className="listrow" key={m.id}>
                      <span className="rowtext">
                        {m.method_type === "stripe"
                          ? `Stripe Connect ····${String(m.details.stripe_account_last4 ?? "")}`
                          : `Manual · ${String(m.details.note ?? "")}`}
                        {m.is_default ? " · default" : ""}
                      </span>
                      <button className="btn" onClick={() => void removePayoutMethod(m.id)}>
                        Remove
                      </button>
                    </div>
                  ))}
                  <div className="formgrid">
                    <div className="field">
                      <label>Method</label>
                      <select
                        value={pmType}
                        onChange={(e) => setPmType(e.target.value as "stripe" | "manual")}
                      >
                        <option value="stripe">Stripe Connect</option>
                        <option value="manual">Manual (PayPal / bank note)</option>
                      </select>
                    </div>
                    {pmType === "stripe" ? (
                      <div className="field">
                        <label>Stripe Connect account id</label>
                        <input
                          value={pmAccount}
                          onChange={(e) => setPmAccount(e.target.value)}
                          placeholder="acct_…"
                        />
                      </div>
                    ) : (
                      <div className="field">
                        <label>Destination (PayPal email or bank note)</label>
                        <input
                          value={pmNote}
                          onChange={(e) => setPmNote(e.target.value)}
                          placeholder="you@paypal.example"
                        />
                      </div>
                    )}
                    <div className="actions">
                      <button
                        className="btn primary"
                        disabled={pmBusy || (pmType === "stripe" ? !pmAccount : !pmNote)}
                        onClick={() => void addPayoutMethod()}
                      >
                        Add payout method
                      </button>
                    </div>
                  </div>
                  {pmMsg && <p className="muted">{pmMsg}</p>}
                </div>
                <div className="card">
                  <div className="card-head">
                    <h2>Wallet activity</h2>
                    <button
                      className="btn"
                      disabled={(data.ledger ?? []).length === 0}
                      onClick={() =>
                        downloadCsv(
                          "affiliate-statement.csv",
                          ["date", "description", "status", "amount"],
                          (data.ledger ?? []).map((r) => [
                            new Date(r.created_at).toISOString().slice(0, 10),
                            r.description ?? "Commission",
                            r.status,
                            (r.amount_cents / 100).toFixed(2),
                          ]),
                        )
                      }
                    >
                      Export statement (CSV)
                    </button>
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
                      No payouts yet. Add a payout method above; payouts appear here
                      once you request one and it is executed.
                    </p>
                  )}
                  {(data.payouts ?? []).map((p) => (
                    <div className="listrow" key={p.id}>
                      <span className="rowtext">
                        {new Date(p.created_at).toLocaleDateString()} · {p.status}
                        {p.method ? ` · ${p.method}` : ""}
                        {p.paid_at
                          ? ` · paid ${new Date(p.paid_at).toLocaleDateString()}`
                          : ""}
                      </span>
                      <span className="rightval">{money(p.amount_cents)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {data && profile && view === "reporting" && (
              <>
                <div className="card">
                  <div className="card-head">
                    <h2>Performance — last {range} days</h2>
                    <div className="actions" style={{ display: "flex", gap: "8px" }}>
                      <button className="btn" onClick={() => setRange(7)}>
                        7 days
                      </button>
                      <button className="btn" onClick={() => setRange(30)}>
                        30 days
                      </button>
                      <button
                        className="btn"
                        onClick={() =>
                          downloadCsv(
                            "affiliate-link-performance.csv",
                            ["code", "destination", "label", "sub_id", "clicks", "orders", "earned"],
                            links.map((l) => [
                              l.code,
                              l.destination,
                              l.label ?? "",
                              l.sub_id ?? "",
                              l.clicks,
                              l.conversions,
                              (l.earned_cents / 100).toFixed(2),
                            ]),
                          )
                        }
                      >
                        Export links (CSV)
                      </button>
                    </div>
                  </div>
                  {(() => {
                    const windowRows = series.slice(-range);
                    const wClicks = windowRows.reduce((s, r) => s + r.clicks, 0);
                    const wConvs = windowRows.reduce((s, r) => s + r.conversions, 0);
                    const max = Math.max(1, ...windowRows.map((r) => r.clicks));
                    return (
                      <>
                        <div className="listrow">
                          <span className="rowtext">Clicks in window</span>
                          <span className="rightval">{wClicks}</span>
                        </div>
                        <div className="listrow">
                          <span className="rowtext">Orders in window</span>
                          <span className="rightval">{wConvs}</span>
                        </div>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "flex-end",
                            gap: "2px",
                            height: "72px",
                            marginTop: "12px",
                          }}
                          aria-label="Daily clicks"
                        >
                          {windowRows.map((r) => (
                            <div
                              key={r.day}
                              title={`${r.day}: ${r.clicks} clicks, ${r.conversions} orders`}
                              style={{
                                flex: 1,
                                height: `${Math.max(4, (r.clicks / max) * 100)}%`,
                                background: r.conversions > 0 ? "#126e68" : "#17191c",
                                borderRadius: "2px 2px 0 0",
                              }}
                            />
                          ))}
                        </div>
                        <p className="muted">
                          Daily clicks (teal days carried attributed orders).
                        </p>
                      </>
                    );
                  })()}
                </div>
                <div className="card">
                  <div className="card-head">
                    <h2>Link performance (lifetime)</h2>
                  </div>
                  {links.length === 0 && <p className="emptyline">No links yet.</p>}
                  {links.map((l) => (
                    <div className="listrow" key={l.id}>
                      <span className="rowtext">
                        {l.label ?? l.destination}
                        {l.sub_id ? ` · sub: ${l.sub_id}` : ""}
                      </span>
                      <span className="rightval">
                        {l.clicks} clicks · {l.conversions} orders · {money(l.earned_cents)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="card">
                  <div className="card-head">
                    <h2>Product performance (lifetime)</h2>
                  </div>
                  {productPerf.length === 0 && (
                    <p className="emptyline">
                      No attributed product sales yet — they appear after your first
                      attributed order.
                    </p>
                  )}
                  {productPerf.map((p) => (
                    <div className="listrow" key={p.product_id}>
                      <span className="rowtext">{p.name}</span>
                      <span className="rightval">
                        {p.orders} orders · {p.units} units · ${p.revenue.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="card">
                  <div className="card-head">
                    <h2>Lifetime summary</h2>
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
                    <span className="rowtext">Conversion rate</span>
                    <span className="rightval">
                      {(totals.conversion_rate * 100).toFixed(1)}%
                    </span>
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
              </>
            )}

            {data && profile && view === "agreements" && (
              <div className="card">
                <div className="card-head">
                  <h2>Program agreement — your terms in force</h2>
                  <span className={`pill ${approved ? "positive" : "pending"}`}>{profile.status}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Commission rate</span>
                  <span className="rightval">
                    {program?.rate_bps != null
                      ? `${(program.rate_bps / 100).toFixed(2)}% of attributed order value`
                      : "Not configured yet — conversions record at $0 until the program team sets the rate"}
                  </span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Attribution window</span>
                  <span className="rightval">
                    {program ? `${program.cookie_days} days from last click` : "—"}
                  </span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Payout threshold</span>
                  <span className="rightval">
                    {program
                      ? program.payout_threshold_cents > 0
                        ? money(program.payout_threshold_cents)
                        : "No minimum"
                      : "—"}
                  </span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Payout schedule</span>
                  <span className="rightval">
                    {program
                      ? `Monthly — next run ${new Date(`${program.next_payout_date}T12:00:00`).toLocaleDateString()}`
                      : "—"}
                  </span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Tier</span>
                  <span className="rightval">{profile.tier}</span>
                </div>
                <div className="listrow">
                  <span className="rowtext">Member since</span>
                  <span className="rightval">
                    {new Date(profile.created_at).toLocaleDateString()}
                  </span>
                </div>
                <p className="muted">
                  These are the live program settings your commissions are computed
                  under — the same values the program team administers. Rate changes
                  apply to conversions recorded after the change; recorded
                  commissions keep the rate stated on their ledger entry.
                </p>
              </div>
            )}

            {data && profile && view === "social" && (
              <SocialPromotion
                approved={approved}
                origin={origin}
                links={links}
                copyText={copyText}
                copied={copied}
              />
            )}

            {data && profile && view === "channels" && (
              <ChannelsView approved={approved} />
            )}

            {data && profile && ["invites", "docs"].includes(view) && (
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

// ---------------------------------------------------------------------------
// Social Promotion — connect the affiliate's OWN social accounts and
// publish from the portal. Data comes from /api/affiliates/social; the
// publish path runs synchronously through the platform adapters and the
// recent-posts list carries each post's platform outcome.
// ---------------------------------------------------------------------------

type SocialPlatformRow = { id: string; label: string; configured: boolean; connectable: boolean };
type SocialAccountRow = {
  id: string;
  platform: string;
  label: string;
  display_name: string | null;
  handle: string | null;
  status: string;
  access_status: string;
};
type SocialPostRow = {
  id: string;
  platform: string;
  body: string;
  status: string;
  platform_url: string | null;
  error: string | null;
  created_at: string;
};

function useAffiliateSocial(active: boolean) {
  const [state, setState] = useState<{
    platforms: SocialPlatformRow[];
    accounts: SocialAccountRow[];
    posts: SocialPostRow[];
  } | null>(null);
  const reload = useCallback(async () => {
    try {
      const r = await fetch("/api/affiliates/social");
      if (r.ok) setState(await r.json());
    } catch {}
  }, []);
  useEffect(() => {
    if (active) void reload();
  }, [active, reload]);
  return { state, reload };
}

function SocialPromotion({
  approved,
  origin,
  links,
  copyText,
  copied,
}: {
  approved: boolean;
  origin: string;
  links: { id: string; code: string }[];
  copyText: (text: string, tag: string) => void;
  copied: string | null;
}) {
  const { state, reload } = useAffiliateSocial(true);
  const [accountId, setAccountId] = useState("");
  const [body, setBody] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [posting, setPosting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const accounts = state?.accounts ?? [];
  useEffect(() => {
    if (!accountId && accounts.length) setAccountId(accounts[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts.length]);

  async function publish() {
    if (!accountId || !body.trim()) return;
    setPosting(true);
    setMsg(null);
    try {
      const r = await fetch("/api/affiliates/social", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId,
          body: body.trim(),
          linkUrl: linkUrl.trim() || null,
        }),
      });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.post) {
        if (j.post.status === "published") {
          setMsg("Posted — it's live on the platform.");
          setBody("");
        } else if (j.post.status === "unknown") {
          setMsg("The platform didn't confirm the post. Check the account before posting again — it may have gone through.");
        } else {
          setMsg(j.post.error || "The platform refused the post.");
        }
      } else {
        setMsg(j?.message || "Publishing failed — try again.");
      }
    } catch {
      setMsg("Publishing failed — try again.");
    } finally {
      setPosting(false);
      void reload();
    }
  }

  async function disconnect(id: string) {
    await fetch(`/api/affiliates/social?accountId=${encodeURIComponent(id)}`, {
      method: "DELETE",
    }).catch(() => {});
    void reload();
  }

  if (!approved) {
    return (
      <div className="card">
        <div className="card-head">
          <h2>Social Promotion</h2>
        </div>
        <p className="emptyline">
          Social publishing unlocks when your application is approved.
        </p>
      </div>
    );
  }

  const connectable = (state?.platforms ?? []).filter((p) => p.connectable);

  return (
    <>
      <div className="card">
        <div className="card-head">
          <h2>Connect your accounts</h2>
        </div>
        {state === null ? (
          <p className="emptyline">Loading your accounts…</p>
        ) : (
          <>
            {accounts.map((a) => (
              <div className="listrow" key={a.id}>
                <span className="rowtext">
                  {a.label}
                  <small style={{ display: "block" }}>
                    {a.display_name ?? a.handle ?? a.platform}
                    {a.access_status === "private_only_until_approved"
                      ? " · posts stay private until the platform approves the app"
                      : ""}
                  </small>
                </span>
                <span className="rightval">{a.status}</span>
                <button className="btn" onClick={() => void disconnect(a.id)}>
                  Disconnect
                </button>
              </div>
            ))}
            {connectable.map((p) => (
              <div className="listrow" key={p.id}>
                <span className="rowtext">{p.label}</span>
                {p.configured ? (
                  <a className="btn" href={`/api/affiliates/social/connect/${p.id}`}>
                    {accounts.some((a) => a.platform === p.id) ? "Connect another" : "Connect"}
                  </a>
                ) : (
                  <span className="rightval">Not configured yet</span>
                )}
              </div>
            ))}
            {connectable.length === 0 && (
              <p className="emptyline">No platforms are available to connect right now.</p>
            )}
          </>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Publish a post</h2>
        </div>
        {accounts.length === 0 ? (
          <p className="emptyline">
            Connect an account above, then you can post to it from here — your
            tracking link rides along so the clicks and sales land on you.
          </p>
        ) : (
          <div className="formgrid">
            <div className="field">
              <label>Account</label>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} — {a.display_name ?? a.handle ?? a.platform}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Post</label>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={4}
                placeholder="Tell your followers what's new…"
              />
            </div>
            <div className="field">
              <label>Link (your tracking link earns the commission)</label>
              <input
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder={links.length ? `${origin}/r/${links[0].code}` : "https://…"}
              />
            </div>
            {links.length > 0 && (
              <div className="actions">
                <button
                  className="btn"
                  onClick={() => {
                    const url = `${origin}/r/${links[0].code}`;
                    setLinkUrl(url);
                    void copyText(url, "social-link");
                  }}
                >
                  {copied === "social-link" ? "Copied" : "Use my tracking link"}
                </button>
              </div>
            )}
            <div className="actions">
              <button
                className="btn primary"
                disabled={posting || !accountId || !body.trim()}
                onClick={() => void publish()}
              >
                {posting ? "Posting…" : "Post now"}
              </button>
            </div>
            {msg && <p className="emptyline">{msg}</p>}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Recent posts</h2>
        </div>
        {(state?.posts ?? []).length === 0 && (
          <p className="emptyline">No posts yet — your published posts and their status land here.</p>
        )}
        {(state?.posts ?? []).map((p) => (
          <div className="listrow" key={p.id}>
            <span className="rowtext">
              {p.body.slice(0, 90)}
              <small style={{ display: "block" }}>
                {new Date(p.created_at).toLocaleString()}
                {p.error ? ` · ${p.error}` : ""}
              </small>
            </span>
            <span className="rightval">{p.status}</span>
            {p.platform_url && (
              <a className="btn" href={p.platform_url} target="_blank" rel="noopener noreferrer">
                View
              </a>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

// Channels — the affiliate's connected social accounts, one row per
// channel, with connection state. (Per-platform audience metrics ride
// the same rows as the adapters surface them.)
function ChannelsView({ approved }: { approved: boolean }) {
  const { state } = useAffiliateSocial(true);
  if (!approved) {
    return (
      <div className="card">
        <div className="card-head">
          <h2>Channels</h2>
        </div>
        <p className="emptyline">Your channels appear when your application is approved.</p>
      </div>
    );
  }
  const accounts = state?.accounts ?? [];
  return (
    <div className="card">
      <div className="card-head">
        <h2>Channels</h2>
      </div>
      {state === null ? (
        <p className="emptyline">Loading your channels…</p>
      ) : accounts.length === 0 ? (
        <p className="emptyline">
          No channels connected yet — connect your social accounts under Social
          Promotion and they will be tracked here.
        </p>
      ) : (
        accounts.map((a) => (
          <div className="listrow" key={a.id}>
            <span className="rowtext">
              {a.label}
              <small style={{ display: "block" }}>
                {a.display_name ?? ""} {a.handle ? `· ${a.handle}` : ""}
              </small>
            </span>
            <span className="rightval">{a.status}</span>
          </div>
        ))
      )}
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
