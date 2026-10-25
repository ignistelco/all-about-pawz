"use client";

import { useCallback, useEffect, useState } from "react";
import { PharmacySectionNav } from "@/components/pawz/telemed/PharmacySectionNav";

// Pharmacy storefront — §15 of the telemedicine tree, phase 1 (manual
// path). Renders the partner's own record: its credentialing profile
// (§15.1, read-only — standing is derived by credentialing, never
// self-attested), its declared service area and delivery model
// (§15.5), its formulary with hand-maintained prices and stock
// (§15.2/§15.3), its fulfillment record computed from real fills
// (§15.6), and its recent audit-trail events. Real data or an honest
// empty state on every card; nothing here is decorative.

interface Profile {
  pharmacyName: string;
  status: string;
  license: { number: string | null; state: string | null; expiresAt: string | null; onFile: boolean; expired: boolean };
  dea: { onFileFlag: boolean; numberPresent: boolean; verified: boolean };
  vipps: { accredited: boolean; onFile: boolean };
  insurance: { onFile: boolean; provider: string | null };
  w9: { onFile: boolean };
}

interface StorefrontData {
  serviceArea: { shipToStates: string[]; licenseState: string | null; onFile: boolean };
  record: { fillsCompleted: number; delivered: number; medianTransmitToDeliveredHours: number | null };
  events: { action: string; at: string; reason: string | null; medicationName: string; strength: string | null }[];
}

interface FormularyItem {
  id: string;
  medicationName: string;
  strength: string | null;
  form: string | null;
  unitPriceCents: number | null;
  stockStatus: string;
  notes: string | null;
  updatedAt: string;
}

const STOCK_LABEL: Record<string, string> = {
  in_stock: "In stock",
  low_stock: "Low stock",
  out_of_stock: "Out of stock",
};

function Card({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {description ? (
          <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

function Standing({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <span className="text-right text-[13px] font-medium text-foreground">{value}</span>
    </div>
  );
}

export default function PharmacyStorefrontPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [data, setData] = useState<StorefrontData | null>(null);
  const [items, setItems] = useState<FormularyItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState({ medicationName: "", strength: "", form: "", price: "", notes: "" });

  const load = useCallback(async () => {
    const [p, s, f] = await Promise.all([
      fetch("/api/telemed/pharmacy/profile").then((r) => r.json()).catch(() => null),
      fetch("/api/telemed/pharmacy/storefront").then((r) => r.json()).catch(() => null),
      fetch("/api/telemed/pharmacy/formulary").then((r) => r.json()).catch(() => null),
    ]);
    if (!p?.profile || !s?.ok || !f?.ok) {
      setError("This surface couldn't be loaded. Please try again.");
      return;
    }
    setProfile(p.profile);
    setData(s);
    setItems(f.items);
    setError(null);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function patchItem(id: string, patch: Record<string, unknown>) {
    const res = await fetch("/api/telemed/pharmacy/formulary", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patch }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      setNotice(json?.error || "That change couldn't be saved.");
      return;
    }
    setItems((prev) => (prev ?? []).map((it) => (it.id === id ? json.item : it)));
    setNotice("Saved.");
  }

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    const priceCents = draft.price.trim() === "" ? null : Math.round(Number(draft.price) * 100);
    if (priceCents !== null && (!Number.isFinite(priceCents) || priceCents < 0)) {
      setNotice("Price must be a dollar amount, or blank for not priced.");
      return;
    }
    const res = await fetch("/api/telemed/pharmacy/formulary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        medicationName: draft.medicationName,
        strength: draft.strength || null,
        form: draft.form || null,
        unitPriceCents: priceCents,
        notes: draft.notes || null,
      }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      setNotice(json?.error || "That medication couldn't be added.");
      return;
    }
    setDraft({ medicationName: "", strength: "", form: "", price: "", notes: "" });
    setNotice("Added to your formulary.");
    load();
  }

  return (
    <div className="max-w-6xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Storefront &amp; formulary</h1>
        <p className="mt-1 max-w-3xl text-[13px] text-muted-foreground">
          Your pharmacy&apos;s record on the platform: profile and standing, service area, the formulary you
          maintain by hand, and your fulfillment record from completed fills.
        </p>
      </div>
      <PharmacySectionNav />
      {error ? (
        <p className="rounded-xl border border-border bg-card px-4 py-3 text-[13px] text-foreground">{error}</p>
      ) : null}
      {notice ? <p className="text-[13px] text-[#126e68]">{notice}</p> : null}

      {profile ? (
        <Card
          title={`Profile — ${profile.pharmacyName}`}
          description="§15.1 · Your credentialing record. Standing is derived from the documents on file; corrections route through credentialing, not self-attestation."
        >
          <div className="divide-y divide-border">
            <Standing label="Status" value={profile.status} />
            <Standing
              label="Pharmacy license"
              value={
                profile.license.onFile
                  ? `${profile.license.number} · ${profile.license.state} · expires ${profile.license.expiresAt}`
                  : profile.license.expired
                    ? "On file but expired"
                    : "Not on file"
              }
            />
            <Standing label="DEA registration" value={profile.dea.verified ? "Verified" : "Not on file / not verified"} />
            <Standing label="Vet-VIPPS" value={profile.vipps.onFile ? "Accredited" : "Not on file"} />
            <Standing
              label="Liability insurance"
              value={profile.insurance.onFile ? `On file${profile.insurance.provider ? ` · ${profile.insurance.provider}` : ""}` : "Not on file"}
            />
            <Standing label="W-9" value={profile.w9.onFile ? "On file" : "Not on file"} />
          </div>
        </Card>
      ) : null}

      {data ? (
        <Card
          title="Delivery & service area"
          description="§15.5 · The states you declared at onboarding that you can ship to. Fulfilled orders ship by tracked carrier — the tracking number is captured on every fill. Temperature-controlled (cold-chain) shipping is a later phase and is not offered here yet."
        >
          {data.serviceArea.onFile ? (
            <div className="flex flex-wrap gap-1.5">
              {data.serviceArea.shipToStates.length > 0 ? (
                data.serviceArea.shipToStates.map((s) => (
                  <span key={s} className="rounded-full border border-border px-2 py-0.5 text-[12px] font-medium text-foreground">
                    {s}
                  </span>
                ))
              ) : (
                <p className="text-[13px] text-muted-foreground">No ship-to states recorded.</p>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-muted-foreground">No onboarding service-area record on file.</p>
          )}
        </Card>
      ) : null}

      <Card
        title="Formulary"
        description="§15.2 / §15.3 · The medications you stock, maintained by hand — this list is the phase-1 pricing and inventory record. A blank price means the medication is not priced on the platform."
      >
        {items === null ? (
          <p className="text-[13px] text-muted-foreground">Loading…</p>
        ) : (
          <>
            {items.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No medications listed yet. Add the first one below.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Medication</th>
                      <th className="py-2 pr-3 font-medium">Strength</th>
                      <th className="py-2 pr-3 font-medium">Form</th>
                      <th className="py-2 pr-3 font-medium">Unit price</th>
                      <th className="py-2 pr-3 font-medium">Stock</th>
                      <th className="py-2 font-medium">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it) => (
                      <tr key={it.id} className="border-b border-border/60">
                        <td className="py-2 pr-3 font-medium text-foreground">{it.medicationName}</td>
                        <td className="py-2 pr-3">{it.strength ?? "—"}</td>
                        <td className="py-2 pr-3">{it.form ?? "—"}</td>
                        <td className="py-2 pr-3">
                          <input
                            className="w-24 rounded-md border border-border bg-background px-2 py-1 text-[13px]"
                            defaultValue={it.unitPriceCents === null ? "" : (it.unitPriceCents / 100).toFixed(2)}
                            placeholder="Not priced"
                            inputMode="decimal"
                            onBlur={(e) => {
                              const v = e.target.value.trim();
                              const cents = v === "" ? null : Math.round(Number(v) * 100);
                              if (cents !== null && (!Number.isFinite(cents) || cents < 0)) {
                                setNotice("Price must be a dollar amount, or blank.");
                                return;
                              }
                              if (cents !== it.unitPriceCents) patchItem(it.id, { unitPriceCents: cents });
                            }}
                          />
                        </td>
                        <td className="py-2 pr-3">
                          <select
                            className="rounded-md border border-border bg-background px-2 py-1 text-[13px]"
                            value={it.stockStatus}
                            onChange={(e) => patchItem(it.id, { stockStatus: e.target.value })}
                          >
                            {Object.entries(STOCK_LABEL).map(([v, label]) => (
                              <option key={v} value={v}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 text-muted-foreground">{it.notes ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <form onSubmit={addItem} className="mt-4 flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                Medication name
                <input
                  required
                  className="rounded-md border border-border bg-background px-2 py-1.5 text-[13px] text-foreground"
                  value={draft.medicationName}
                  onChange={(e) => setDraft({ ...draft, medicationName: e.target.value })}
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                Strength
                <input
                  className="w-24 rounded-md border border-border bg-background px-2 py-1.5 text-[13px] text-foreground"
                  value={draft.strength}
                  onChange={(e) => setDraft({ ...draft, strength: e.target.value })}
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                Form
                <input
                  className="w-28 rounded-md border border-border bg-background px-2 py-1.5 text-[13px] text-foreground"
                  value={draft.form}
                  onChange={(e) => setDraft({ ...draft, form: e.target.value })}
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                Unit price ($)
                <input
                  className="w-24 rounded-md border border-border bg-background px-2 py-1.5 text-[13px] text-foreground"
                  value={draft.price}
                  onChange={(e) => setDraft({ ...draft, price: e.target.value })}
                  inputMode="decimal"
                  placeholder="Optional"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                Notes
                <input
                  className="w-48 rounded-md border border-border bg-background px-2 py-1.5 text-[13px] text-foreground"
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                />
              </label>
              <button
                type="submit"
                className="rounded-md bg-[#126e68] px-3 py-1.5 text-[13px] font-medium text-white hover:bg-[#0e5a55]"
              >
                Add medication
              </button>
            </form>
          </>
        )}
      </Card>

      {data ? (
        <Card
          title="Fulfillment record"
          description="§15.6 · Computed from your completed fills and their audit trail. This is a record, not a rating — the platform does not publish a star rating for the fulfillment partner."
        >
          <div className="divide-y divide-border">
            <Standing label="Fills completed" value={String(data.record.fillsCompleted)} />
            <Standing label="Delivered" value={String(data.record.delivered)} />
            <Standing
              label="Median time, transmitted → delivered"
              value={
                data.record.medianTransmitToDeliveredHours === null
                  ? "No delivered fills yet"
                  : `${data.record.medianTransmitToDeliveredHours} hours`
              }
            />
          </div>
        </Card>
      ) : null}

      {data ? (
        <Card title="Recent events" description="Your prescriptions' latest audit-trail transitions.">
          {data.events.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No events recorded yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.events.map((ev, i) => (
                <li key={i} className="flex items-baseline justify-between gap-4 py-2">
                  <span className="text-[13px] text-foreground">
                    <span className="font-medium">{ev.action.replace("prescription.", "").replace(/_/g, " ")}</span>
                    {" — "}
                    {ev.medicationName}
                    {ev.strength ? ` ${ev.strength}` : ""}
                  </span>
                  <span className="shrink-0 text-[12px] text-muted-foreground">
                    {new Date(ev.at).toLocaleString("en-US")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
    </div>
  );
}
