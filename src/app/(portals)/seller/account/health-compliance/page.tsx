'use client'

// Health Compliance — the seller's verification & compliance record:
// their verification tasks (verification_tasks — business / tax /
// document checks and their review status) and the category
// permissions that gate regulated categories. Both are the platform's
// real records for this seller — compliance items appear here when
// they're assigned or submitted, never as placeholders.

import { useState } from "react"
import { HeartPulse } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  fmtDate,
  field,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface OnboardingData {
  verificationTasks: Record<string, unknown>[]
}

interface CatalogData {
  categoryPermissions: Record<string, unknown>[]
}

export default function HealthCompliancePage() {
  const onb = useSellerApi<OnboardingData>("/api/seller/onboarding")
  const cat = useSellerApi<CatalogData>("/api/seller/catalog")

  // A2 background check — filed from here (the onboarding steps don't
  // cover it). The filing card shows only while no live check exists;
  // once filed, the check itself renders in the verification record
  // table above like every other task.
  const [subject, setSubject] = useState("")
  const [evidenceUrl, setEvidenceUrl] = useState("")
  const [consent, setConsent] = useState(false)
  const [filing, setFiling] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)

  if (onb.loading || cat.loading) return <SellerLoading label="Loading your compliance record…" />
  if (onb.error) return <SellerLoadError error={onb.error} />

  const verifications = onb.data?.verificationTasks || []
  const gated = (cat.data?.categoryPermissions || []).filter(
    (cp) => cp.requires_pro || !cp.is_allowed,
  )
  const liveBackgroundCheck = verifications.some(
    (v) => field(v, "task_type") === "background_check" && ["pending", "approved"].includes(String(v.status)),
  )

  const fileBackgroundCheck = async () => {
    setFiling(true)
    setFileError(null)
    try {
      await sellerPost("/api/seller/verification", {
        action: "file_background_check",
        subject_name: subject,
        evidence_url: evidenceUrl,
        consent,
      })
      onb.reload()
    } catch (e) {
      setFileError(e instanceof Error ? e.message : "Filing failed")
    } finally {
      setFiling(false)
    }
  }

  // A2 insurance certificate — filed here after onboarding (and during
  // onboarding as a Step 4 document). Same desk, same record table.
  const [insurer, setInsurer] = useState("")
  const [policyNumber, setPolicyNumber] = useState("")
  const [expiresOn, setExpiresOn] = useState("")
  const [insEvidenceUrl, setInsEvidenceUrl] = useState("")
  const [insFiling, setInsFiling] = useState(false)
  const [insError, setInsError] = useState<string | null>(null)
  const liveInsurance = verifications.some(
    (v) => field(v, "task_type") === "insurance_verification" && ["pending", "approved"].includes(String(v.status)),
  )

  const fileInsurance = async () => {
    setInsFiling(true)
    setInsError(null)
    try {
      await sellerPost("/api/seller/verification", {
        action: "file_insurance_certificate",
        insurer,
        policy_number: policyNumber,
        expires_on: expiresOn,
        evidence_url: insEvidenceUrl,
      })
      onb.reload()
    } catch (e) {
      setInsError(e instanceof Error ? e.message : "Filing failed")
    } finally {
      setInsFiling(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <SellerPageHeader
        title="Health Compliance"
        description="Certifications and checks required to sell pet health products."
      />

      <div>
        <h2 className="mb-3 font-semibold">Verification record</h2>
        <SellerTable
          rows={verifications}
          empty={
            <div className="rounded-xl border bg-card p-6">
              <SellerEmptyState
                icon={HeartPulse}
                title="No compliance items yet"
                description="Health compliance checks (licenses, certifications, product registrations) will appear here once they're assigned to your account. Your business and tax verifications from onboarding will show here too."
              />
            </div>
          }
          columns={[
            { header: "Check", cell: (v) => <span className="font-medium capitalize">{field(v, "task_type").replace(/_/g, " ")}</span> },
            { header: "Status", cell: (v) => <StatusPill value={v.status} /> },
            { header: "Submitted", cell: (v) => fmtDate(v.created_at) },
            { header: "Notes", cell: (v) => <span className="text-muted-foreground">{field(v, "notes")}</span> },
          ]}
        />
      </div>

      {!liveBackgroundCheck && (
        <div>
          <h2 className="mb-3 font-semibold">Background check</h2>
          <div className="rounded-xl border bg-card p-5 space-y-3">
            <p className="text-sm text-muted-foreground">
              File a background check authorization for the individual who operates this seller
              account. The filing goes to the platform's verification desk for review; the
              decision appears in your verification record above.
            </p>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Full legal name of the individual"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <input
              value={evidenceUrl}
              onChange={(e) => setEvidenceUrl(e.target.value)}
              placeholder="Signed authorization document URL (optional)"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5"
              />
              <span>The named individual consents to a background check for seller verification.</span>
            </label>
            {fileError && <p className="text-sm text-red-600">{fileError}</p>}
            <button
              disabled={filing || !subject.trim() || !consent}
              onClick={fileBackgroundCheck}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {filing ? "Filing…" : "File background check"}
            </button>
          </div>
        </div>
      )}

      {!liveInsurance && (
        <div>
          <h2 className="mb-3 font-semibold">Insurance certificate</h2>
          <div className="rounded-xl border bg-card p-5 space-y-3">
            <p className="text-sm text-muted-foreground">
              File your business insurance certificate. The filing goes to the platform's
              verification desk for review; the decision appears in your verification record above.
            </p>
            <input
              value={insurer}
              onChange={(e) => setInsurer(e.target.value)}
              placeholder="Insurer name"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <input
              value={policyNumber}
              onChange={(e) => setPolicyNumber(e.target.value)}
              placeholder="Policy number"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <input
              value={expiresOn}
              onChange={(e) => setExpiresOn(e.target.value)}
              placeholder="Certificate expiry (e.g. 2027-03-31)"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <input
              value={insEvidenceUrl}
              onChange={(e) => setInsEvidenceUrl(e.target.value)}
              placeholder="Certificate document URL (optional)"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
            {insError && <p className="text-sm text-red-600">{insError}</p>}
            <button
              disabled={insFiling || !insurer.trim() || !policyNumber.trim()}
              onClick={fileInsurance}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {insFiling ? "Filing…" : "File insurance certificate"}
            </button>
          </div>
        </div>
      )}

      {gated.length > 0 && (
        <div>
          <h2 className="mb-3 font-semibold">Gated categories</h2>
          <ul className="divide-y rounded-xl border bg-card">
            {gated.map((cp, i) => (
              <li key={String(cp.id ?? i)} className="flex items-center justify-between px-5 py-3 text-sm">
                <span className="font-medium">{String(cp.category_key || "").replace(/_/g, " ")}</span>
                <span className="text-muted-foreground">
                  {cp.is_allowed ? "Allowed" : "Not allowed"}
                  {cp.requires_pro ? " · Requires Seller Pro" : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
