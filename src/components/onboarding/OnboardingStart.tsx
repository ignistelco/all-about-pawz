"use client"

// /onboarding start: U1 type select + email → creates the case via E2's
// POST /api/onboarding/cases, stores the access token client-side
// (sessionStorage) and routes into the wizard. Also handles resume links
// (?case=&token=) by restoring the stored token and routing in.

import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Loader2 } from "lucide-react"
import { api, storeAccessToken, APPLICANT_TYPES, type ApplicantType, type CreateCaseResponse } from "./types"

export default function OnboardingStart() {
  const router = useRouter()
  const params = useSearchParams()
  const presetType = params.get("type")
  const resumeCase = params.get("case")
  const resumeToken = params.get("token")

  const [type, setType] = useState<ApplicantType>(
    APPLICANT_TYPES.some((t) => t.value === presetType) ? (presetType as ApplicantType) : "individual_seller",
  )
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (resumeCase && resumeToken) {
      storeAccessToken(resumeCase, resumeToken)
      router.replace(`/onboarding/${resumeCase}`)
    }
  }, [resumeCase, resumeToken, router])

  if (resumeCase && resumeToken) {
    return <p className="flex items-center gap-2 py-16 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Opening your application…</p>
  }

  const start = async () => {
    setBusy(true); setError(null)
    try {
      const data = await api<CreateCaseResponse>("/api/onboarding/cases", {
        method: "POST",
        body: JSON.stringify({ type, email }),
      })
      const caseId = data.id ?? data.caseId
      const token = data.applicantToken ?? data.accessToken
      if (!caseId || !token) throw new Error("The application service returned an incomplete response — try again.")
      storeAccessToken(caseId, token)
      router.push(`/onboarding/${caseId}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start your application — try again.")
    } finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="font-display text-xl">What type of account are you creating?</CardTitle>
        </CardHeader>
        <CardContent>
          <RadioGroup value={type} onValueChange={(v) => setType(v as ApplicantType)} className="grid gap-3 sm:grid-cols-2">
            {APPLICANT_TYPES.map((t) => (
              <label key={t.value} className="flex cursor-pointer items-start gap-3 rounded-lg border bg-white p-4 hover:border-primary">
                <RadioGroupItem value={t.value} className="mt-1" />
                <span>
                  <span className="block text-sm font-semibold text-stone-900">{t.label}</span>
                  <span className="block text-sm text-muted-foreground">{t.blurb}</span>
                </span>
              </label>
            ))}
          </RadioGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-xl">Your email</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="ob-email">Email address</Label>
            <Input id="ob-email" type="email" autoComplete="email" placeholder="you@example.com"
              value={email} onChange={(e) => setEmail(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              We&apos;ll email you a secure link to resume this application at any time. Sensitive details
              (tax ID, bank account) are collected later through our verification provider&apos;s secure
              fields — never typed into this site.
            </p>
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button size="lg" disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)} onClick={start}>
            {busy ? "Starting…" : "Start my application"}
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
