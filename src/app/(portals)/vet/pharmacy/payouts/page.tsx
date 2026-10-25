"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PharmacySectionNav } from "@/components/pawz/telemed/PharmacySectionNav";

// Pharmacy payouts — §17 of the telemedicine tree, phase 1 (manual
// reconciliation). The partner's economics are contract terms under
// the single-partner model: the platform records no margin, so this
// surface records the manual act — fulfilled prescriptions reconciled
// in a batch at the contract's per-Rx dispensing fee, with the
// external payment reference. Payment itself is executed outside the
// platform; a prescription can sit in only one batch, so a fill can
// never be paid twice. Real data or an honest empty state throughout.

interface Fill {
  id: string;
  medicationName: string;
  strength: string | null;
  quantity: number;
  pharmacyOrderId: string | null;
  trackingNumber: string | null;
  fulfilledAt: string;
}

interface Batch {
  id: string;
  periodStart: string;
  periodEnd: string;
  rxCount: number;
  feePerRxCents: number;
  totalCents: number;
  externalRef: string | null;
  note: string | null;
  recordedAt: string;
}

interface PayoutsData {
  unreconciled: Fill[];
  batches: Batch[];
  totals: { fulfilledTotal: number; reconciledTotal: number; reconciledCents: number };
}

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

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export default function PharmacyPayoutsPage() {
  const [data, setData] = useState<PayoutsData | null>(null);
  const [w9OnFile, setW9OnFile] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [fee, setFee] = useState("");
  const [externalRef, setExternalRef] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [p, pr] = await Promise.all([
      fetch("/api/telemed/pharmacy/payouts").then((r) => r.json()).catch(() => null),
      fetch("/api/telemed/pharmacy/profile").then((r) => r.json()).catch(() => null),
    ]);
    if (!p?.ok) {
      setError("This surface couldn't be loaded. Please try again.");
      return;
    }
    setData(p);
    setSelected(new Set());
    if (pr?.profile) setW9OnFile(Boolean(pr.profile.w9?.onFile));
    setError(null);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function recordBatch(e: React.FormEvent) {
    e.preventDefault();
    const feeCents = Math.round(Number(fee) * 100);
    if (selected.size === 0) {
      setNotice("Select at least one fulfilled prescription.");
      return;
    }
    if (!Number.isFinite(feeCents) || feeCents < 0) {
      setNotice("Enter the contract's per-Rx dispensing fee.");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/telemed/pharmacy/payouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prescriptionIds: Array.from(selected),
        feePerRxCents: feeCents,
        externalRef: externalRef || null,
        note: note || null,
      }),
    });
    const json = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok || !json?.ok) {
      setNotice(json?.error || "That batch couldn't be recorded.");
      return;
    }
    setFee("");
    setExternalRef("");
    setNote("");
    setNotice(`Batch recorded: ${json.rxCount} prescriptions, ${dollars(json.totalCents)}.`);
    load();
  }

  const selectedTotal =
    selected.size > 0 && Number.isFinite(Math.round(Number(fee) * 100))
      ? selected.size * Math.round(Number(fee) * 100)
      : null;

  return (
    <div className="max-w-6xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Payouts</h1>
        <p className="mt-1 max-w-3xl text-[13px] text-muted-foreground">
          Manual payout reconciliation for fulfilled prescriptions, at the contract&apos;s per-prescription
          dispensing fee.
        </p>
      </div>
      <PharmacySectionNav />
      {error ? (
        <p className="rounded-xl border border-border bg-card px-4 py-3 text-[13px] text-foreground">{error}</p>
      ) : null}
      {notice ? <p className="text-[13px] text-[#126e68]">{notice}</p> : null}

      <Card
        title="How payouts work"
        description="§17.1 / §17.2 · Your dispensing economics are the contract's terms; the platform holds no margin schedule for the fulfillment partner. When a payment is made outside the platform, record it here against the fills it covers: the batch, the fee, and the payment reference become the reconciliation record."
      >
        {data ? (
          <div className="flex flex-wrap gap-x-8 gap-y-1 text-[13px]">
            <span>
              Fulfilled prescriptions: <strong className="font-medium">{data.totals.fulfilledTotal}</strong>
            </span>
            <span>
              Reconciled: <strong className="font-medium">{data.totals.reconciledTotal}</strong>
            </span>
            <span>
              Total recorded: <strong className="font-medium">{dollars(data.totals.reconciledCents)}</strong>
            </span>
          </div>
        ) : (
          <p className="text-[13px] text-muted-foreground">Loading…</p>
        )}
      </Card>

      <Card title="Awaiting reconciliation" description="Fulfilled prescriptions not yet recorded in a payout batch.">
        {data === null ? (
          <p className="text-[13px] text-muted-foreground">Loading…</p>
        ) : data.unreconciled.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            Nothing awaiting reconciliation — every fulfilled prescription is in a recorded batch.
          </p>
        ) : (
          <form onSubmit={recordBatch}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Include</th>
                    <th className="py-2 pr-3 font-medium">Medication</th>
                    <th className="py-2 pr-3 font-medium">Qty</th>
                    <th className="py-2 pr-3 font-medium">Pharmacy order</th>
                    <th className="py-2 pr-3 font-medium">Tracking</th>
                    <th className="py-2 font-medium">Fulfilled</th>
                  </tr>
                </thead>
                <tbody>
                  {data.unreconciled.map((f) => (
                    <tr key={f.id} className="border-b border-border/60">
                      <td className="py-2 pr-3">
                        <input
                          type="checkbox"
                          checked={selected.has(f.id)}
                          onChange={(e) => {
                            const next = new Set(selected);
                            if (e.target.checked) next.add(f.id);
                            else next.delete(f.id);
                            setSelected(next);
                          }}
                        />
                      </td>
                      <td className="py-2 pr-3 font-medium text-foreground">
                        {f.medicationName}
                        {f.strength ? ` ${f.strength}` : ""}
                      </td>
                      <td className="py-2 pr-3">{f.quantity}</td>
                      <td className="py-2 pr-3">{f.pharmacyOrderId ?? "—"}</td>
                      <td className="py-2 pr-3">{f.trackingNumber ?? "—"}</td>
                      <td className="py-2">{new Date(f.fulfilledAt).toLocaleDateString("en-US")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                Per-Rx dispensing fee ($)
                <input
                  required
                  className="w-28 rounded-md border border-border bg-background px-2 py-1.5 text-[13px] text-foreground"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  inputMode="decimal"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                Payment reference
                <input
                  className="w-48 rounded-md border border-border bg-background px-2 py-1.5 text-[13px] text-foreground"
                  value={externalRef}
                  onChange={(e) => setExternalRef(e.target.value)}
                  placeholder="ACH trace, check no…"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                Note
                <input
                  className="w-56 rounded-md border border-border bg-background px-2 py-1.5 text-[13px] text-foreground"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-[#126e68] px-3 py-1.5 text-[13px] font-medium text-white hover:bg-[#0e5a55] disabled:opacity-50"
              >
                Record payout batch
              </button>
              {selectedTotal !== null ? (
                <span className="pb-1.5 text-[13px] text-muted-foreground">
                  {selected.size} selected · {dollars(selectedTotal)}
                </span>
              ) : null}
            </div>
          </form>
        )}
      </Card>

      <Card title="Payout history" description="§17.3 · Recorded batches, newest first.">
        {data === null ? (
          <p className="text-[13px] text-muted-foreground">Loading…</p>
        ) : data.batches.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No payout batches recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Recorded</th>
                  <th className="py-2 pr-3 font-medium">Period</th>
                  <th className="py-2 pr-3 font-medium">Prescriptions</th>
                  <th className="py-2 pr-3 font-medium">Fee / Rx</th>
                  <th className="py-2 pr-3 font-medium">Total</th>
                  <th className="py-2 font-medium">Reference</th>
                </tr>
              </thead>
              <tbody>
                {data.batches.map((b) => (
                  <tr key={b.id} className="border-b border-border/60">
                    <td className="py-2 pr-3">{new Date(b.recordedAt).toLocaleDateString("en-US")}</td>
                    <td className="py-2 pr-3">
                      {String(b.periodStart).slice(0, 10)} → {String(b.periodEnd).slice(0, 10)}
                    </td>
                    <td className="py-2 pr-3">{b.rxCount}</td>
                    <td className="py-2 pr-3">{dollars(b.feePerRxCents)}</td>
                    <td className="py-2 pr-3 font-medium text-foreground">{dollars(b.totalCents)}</td>
                    <td className="py-2">{b.externalRef ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Tax documents" description="§17.4 · Payouts require a W-9 on file with credentialing.">
        <p className="text-[13px] text-foreground">
          {w9OnFile === null
            ? "Loading…"
            : w9OnFile
              ? "Your W-9 is on file."
              : "No W-9 is on file for your pharmacy yet. Payouts can be recorded, but year-end reporting needs the form — send it through credentialing."}
        </p>
      </Card>

      <Card
        title="Refunds & chargebacks"
        description="§17.5 · A disputed or returned fill starts as an adverse-event / return report against the prescription."
      >
        <p className="text-[13px] text-muted-foreground">
          No refunds or chargebacks are recorded against your fills. If one arises, it will appear in your{" "}
          <Link href="/vet/pharmacy-audit" className="font-medium text-[#126e68] underline underline-offset-2">
            audit trail
          </Link>{" "}
          with the prescription it belongs to.
        </p>
      </Card>
    </div>
  );
}
