'use client'

// Performance overview — the seller's account-health record at a
// glance: the latest value of every KPI the platform tracks for them
// (seller_kpi_snapshots against seller_kpi_definitions), and their
// standing, which is DERIVED — from their real violation record —
// never a hardcoded "Good standing" label. The original page printed
// fake "—" metrics beside a hardcoded standing banner; both are gone.

import { useState } from "react"
import Link from "next/link"
import { AlertTriangle, ArrowRight, CheckCircle2, ClipboardList, Gauge, Loader2 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  StatusPill,
  fmtDate,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"
import { fmtKpiValue, latestByKey, type PerformanceData } from "../_components/KpiView"
import { RefreshMeasurements } from "../../analytics/_components/FactsView"

interface GovernanceData {
  violations: Record<string, unknown>[]
}

interface OverviewData extends PerformanceData {
  remediationPlans: Record<string, unknown>[]
  performanceAlerts?: Record<string, unknown>[]
}

const LINKS = [
  { href: "/seller/performance/late-shipment", label: "Late shipment rate" },
  { href: "/seller/performance/return-rate", label: "Return rate" },
  { href: "/seller/performance/inr-rate", label: "Item-not-received rate" },
  { href: "/seller/performance/negative-feedback", label: "Negative feedback" },
  { href: "/seller/performance/carrier", label: "Carrier performance" },
  { href: "/seller/performance/regional", label: "Regional performance" },
]

// Remediation plans (K.5) — the seller's plans on record
// (seller_remediation_plans, the same store the admin A4 desk works)
// and the submission form. A submission is born 'active' in that
// store with the seller's corrective actions and committed deadline;
// the platform team reviews and closes plans out from their desk.
function RemediationPlans({
  plans,
  definitions,
  violations,
  onSubmitted,
}: {
  plans: Record<string, unknown>[]
  definitions: Record<string, unknown>[]
  violations: Record<string, unknown>[]
  onSubmitted: () => void
}) {
  const [showForm, setShowForm] = useState(false)
  const [title, setTitle] = useState("")
  const [trigger, setTrigger] = useState("")
  const [requirements, setRequirements] = useState("")
  const [deadline, setDeadline] = useState("")
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const hasActive = plans.some((p) => String(p.status) === "active")
  const openViolations = violations.filter(
    (v) => !["resolved", "closed", "dismissed"].includes(String(v.status || "").toLowerCase()),
  )

  const submit = async () => {
    setBusy(true)
    setNotice(null)
    setFormError(null)
    try {
      const payload: Record<string, unknown> = {
        action: "submit_plan",
        title: title.trim() || undefined,
        requirements: requirements.trim(),
        deadline,
      }
      if (trigger.startsWith("kpi:")) payload.kpi_key = trigger.slice(4)
      if (trigger.startsWith("violation:")) payload.violation_id = trigger.slice(10)
      await sellerPost("/api/seller/performance", payload)
      setNotice("Remediation plan submitted — the platform team can see it on their desk now.")
      setShowForm(false)
      setTitle("")
      setTrigger("")
      setRequirements("")
      setDeadline("")
      onSubmitted()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "The plan didn't go through.")
    } finally {
      setBusy(false)
    }
  }

  const inputCls = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <ClipboardList className="h-5 w-5 text-muted-foreground" /> Remediation plans
        </h2>
        {!hasActive && !showForm && (
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Submit a remediation plan
          </button>
        )}
      </div>
      {notice && <p className="mt-3 rounded-lg bg-muted px-4 py-2 text-sm">{notice}</p>}
      {plans.length === 0 && !showForm ? (
        <p className="mt-2 text-sm text-muted-foreground">
          No remediation plans on your record. If a KPI slips or a violation lands, you can submit
          your corrective plan here — what you will fix and by when — and the platform team works
          from it.
        </p>
      ) : null}
      {plans.length > 0 && (
        <div className="mt-3 space-y-3">
          {plans.map((p) => (
            <div key={String(p.id)} className="rounded-lg border p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{String(p.title || "Remediation plan")}</span>
                <StatusPill value={p.status} />
                <span className="text-xs text-muted-foreground capitalize">
                  Trigger: {String(p.trigger_type || "manual").replace(/_/g, " ")}
                  {p.kpi_key ? ` · ${String(p.kpi_key).replace(/_/g, " ")}` : ""}
                </span>
                {p.deadline ? (
                  <span className="text-xs text-muted-foreground">Deadline {fmtDate(p.deadline)}</span>
                ) : null}
              </div>
              {p.requirements ? (
                <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{String(p.requirements)}</p>
              ) : null}
            </div>
          ))}
        </div>
      )}
      {hasActive && (
        <p className="mt-3 text-sm text-muted-foreground">
          One plan is active at a time — it must be completed or closed by the platform team before
          a new one can be submitted.
        </p>
      )}
      {showForm && (
        <div className="mt-4 space-y-3 border-t pt-4">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Plan title (optional)</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="e.g. Fix late dispatch on warehouse orders" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">This plan answers</span>
            <select value={trigger} onChange={(e) => setTrigger(e.target.value)} className={inputCls}>
              <option value="">A general performance concern</option>
              {definitions.map((d) => (
                <option key={String(d.key)} value={`kpi:${String(d.key)}`}>
                  KPI — {String(d.name || d.key)}
                </option>
              ))}
              {openViolations.map((v) => (
                <option key={String(v.id)} value={`violation:${String(v.id)}`}>
                  Violation — {String(v.violation_type || "violation").replace(/_/g, " ")} ({fmtDate(v.created_at)})
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Corrective actions you will take</span>
            <textarea
              value={requirements}
              onChange={(e) => setRequirements(e.target.value)}
              rows={4}
              className={inputCls}
              placeholder="The concrete steps you will take, and how you'll keep the problem from recurring."
            />
          </label>
          <label className="block max-w-xs">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Completion deadline</span>
            <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputCls} />
          </label>
          {formError && <p className="text-sm text-destructive">{formError}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={busy || !requirements.trim() || !deadline}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Submit plan
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function PerformanceOverviewPage() {
  const perf = useSellerApi<OverviewData>("/api/seller/performance")
  const gov = useSellerApi<GovernanceData>("/api/seller/governance")

  if (perf.loading || gov.loading) return <SellerLoading label="Loading your performance…" />
  if (perf.error || !perf.data) return <SellerLoadError error={perf.error || "Failed to load"} />

  // The standing leg reads the governance record separately: if THAT
  // read failed, standing is unknown — it must never collapse into
  // "Good standing". (Census fix, 2026-10-23.)
  const govFailed = Boolean(gov.error || !gov.data)

  const openViolations = (gov.data?.violations || []).filter(
    (v) => !["resolved", "closed", "dismissed"].includes(String(v.status || "").toLowerCase()),
  ).length

  const defs = new Map(perf.data.definitions.map((d) => [String(d.key), d]))
  const latest = latestByKey(perf.data.snapshots)
  const keys = [...latest.keys()].sort()

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Performance Overview"
        description="Your account health — KPI snapshots recorded by the platform and your governance standing."
      />

      <RefreshMeasurements onDone={() => perf.reload()} />

      {govFailed ? (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>
            <strong>Standing couldn&apos;t be loaded</strong> — your governance record
            didn&apos;t load ({gov.error || "no data"}), so your standing is unknown right
            now.{" "}
            <Link href="/seller/governance/violations" className="font-medium underline">
              Check your governance record
            </Link>
          </span>
        </div>
      ) : openViolations === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <span>
            <strong>Good standing</strong> — no open violations on your record.{" "}
            <Link href="/seller/governance/violations" className="font-medium text-primary hover:underline">
              View governance record
            </Link>
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>
            <strong>Action needed</strong> — {openViolations} open violation{openViolations === 1 ? "" : "s"} on
            your record.{" "}
            <Link href="/seller/governance/violations" className="font-medium underline">
              Review and appeal
            </Link>
          </span>
        </div>
      )}

      {keys.length === 0 ? (
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={Gauge}
            title="No KPI snapshots yet"
            description="The platform records KPI snapshots (late shipment, return rate, item-not-received, feedback) as your orders flow. None have been recorded for your account yet."
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {keys.map((key) => {
            const def = defs.get(key)
            const snap = latest.get(key)!
            return (
              <div key={key} className="rounded-xl border bg-card p-5">
                <p className="text-sm text-muted-foreground">
                  {String(def?.name || key.replace(/_/g, " "))}
                </p>
                <p className="mt-2 text-3xl font-bold">{fmtKpiValue(def, snap)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {def?.target != null
                    ? `Target ${String(def.target)}${def.unit ? ` ${String(def.unit)}` : ""}`
                    : "No published target"}
                </p>
              </div>
            )
          })}
        </div>
      )}

      {(perf.data.performanceAlerts || []).length > 0 ? (
        <div className="rounded-xl border bg-card">
          <div className="border-b px-5 py-3">
            <h2 className="font-semibold">Performance alerts</h2>
            <p className="text-xs text-muted-foreground">
              Flags the platform's evaluator raised against your KPI thresholds (late shipment, return
              rate, negative feedback). An open alert stays until a later evaluation records the KPI
              back within its threshold.
            </p>
          </div>
          <ul className="divide-y">
            {(perf.data.performanceAlerts || []).map((a, i) => (
              <li key={String(a.id ?? i)} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span className="font-medium capitalize">{String(a.kpi_key || "").replace(/_/g, " ")}</span>
                <span className="text-muted-foreground">
                  Recorded {a.metric_value != null ? String(a.metric_value) : "—"}
                  {a.threshold != null ? ` against a threshold of ${String(a.threshold)}` : ""}
                </span>
                <span className="ml-auto flex items-center gap-3">
                  <StatusPill value={a.status} />
                  <span className="text-xs text-muted-foreground">{fmtDate(a.created_at)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <RemediationPlans
        plans={perf.data.remediationPlans || []}
        definitions={perf.data.definitions}
        violations={gov.data?.violations || []}
        onSubmitted={() => perf.reload()}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="flex items-center justify-between rounded-xl border bg-card p-4 transition-colors hover:bg-muted/40"
          >
            <span className="font-medium">{l.label}</span>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
          </Link>
        ))}
      </div>
    </div>
  )
}
