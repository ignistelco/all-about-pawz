"use client"

// Step 1 of the application: pick an account type + email. Starting sends
// the two emails the page promises — a secure resume link and the email
// verification code — through the platform sender, and the delivery result
// is shown here: if a send fails, the failure is on screen with a resend,
// never silently passed over. Also handles resume links (?case=&token=)
// by restoring the stored token and routing into the application.

import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Loader2, MailWarning, Send } from "lucide-react"
import { api, storeAccessToken, APPLICANT_TYPES, type ApplicantType, type CreateCaseResponse } from "./types"

const CTA = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-orange-600 px-7 text-sm font-bold text-white transition-colors hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
const CTA_GHOST = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-stone-900 px-6 text-sm font-bold text-stone-950 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"

type Started = { caseId: string; token: string }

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
  const [started, setStarted] = useState<Started | null>(null)
  const [deliveryIssue, setDeliveryIssue] = useState<{ resume: boolean; code: boolean } | null>(null)
  const [resending, setResending] = useState(false)
  const [resent, setResent] = useState(false)

  useEffect(() => {
    if (resumeCase && resumeToken) {
      storeAccessToken(resumeCase, resumeToken)
      router.replace(`/onboarding/${resumeCase}`)
    }
  }, [resumeCase, resumeToken, router])

  if (resumeCase && resumeToken) {
    return <p className="flex items-center gap-2 py-16 text-sm text-stone-600"><Loader2 className="h-4 w-4 animate-spin" /> Opening your application…</p>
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
      if (!caseId || !token) throw new Error("The application service returned an incomplete response — please try again.")
      storeAccessToken(caseId, token)
      setStarted({ caseId, token })
      const d = data.emailDelivery
      if (d && (!d.resumeSent || !d.otpSent)) {
        // The application exists, but an email we promised didn't send.
        // Say so right here and offer the resend — don't walk on silently.
        setDeliveryIssue({ resume: !d.resumeSent, code: !d.otpSent })
        return
      }
      router.push(`/onboarding/${caseId}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start your application — please try again.")
    } finally { setBusy(false) }
  }

  const resend = async () => {
    if (!started) return
    setResending(true); setResent(false)
    try {
      const r = await api<{ applicantToken?: string; emailDelivery?: { resumeSent: boolean; otpSent: boolean } }>(
        `/api/onboarding/cases/${started.caseId}/resend-access`,
        { method: "POST", token: started.token, body: JSON.stringify({}) },
      )
      const token = r.applicantToken ?? started.token
      if (r.applicantToken) {
        storeAccessToken(started.caseId, r.applicantToken)
        setStarted({ caseId: started.caseId, token })
      }
      if (r.emailDelivery && (r.emailDelivery.resumeSent || r.emailDelivery.otpSent)) {
        setResent(true)
        setDeliveryIssue({ resume: !r.emailDelivery.resumeSent, code: !r.emailDelivery.otpSent })
      }
    } catch {
      // Leave the issue panel up — the failure stays visible, resend stays offered.
    } finally { setResending(false) }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
        <h2 className="text-xl font-black text-stone-950">What type of account are you creating?</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Account type">
          {APPLICANT_TYPES.map((t) => {
            const selected = type === t.value
            return (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setType(t.value)}
                className={`rounded-lg border p-4 text-left transition-colors ${
                  selected ? "border-orange-600 bg-[#f4f2ea] ring-1 ring-orange-600" : "border-stone-200 bg-white hover:border-stone-400"
                }`}
              >
                <span className="block text-sm font-bold text-stone-950">{t.label}</span>
                <span className="mt-0.5 block text-sm leading-snug text-stone-600">{t.blurb}</span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
        <h2 className="text-xl font-black text-stone-950">Your email</h2>
        <div className="mt-4 space-y-3">
          <div className="space-y-1.5">
            <label htmlFor="ob-email" className="text-sm font-semibold text-stone-900">Email address</label>
            <input
              id="ob-email" type="email" autoComplete="email" placeholder="you@example.com"
              value={email} onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-md border border-stone-300 px-3 py-2.5 text-sm text-stone-950 outline-none placeholder:text-stone-400 focus:border-orange-600 focus:ring-1 focus:ring-orange-600"
            />
            <p className="text-xs leading-relaxed text-stone-600">
              When you start, we&apos;ll email you two things: a secure link that reopens this application at any
              time, and a 6-digit code you&apos;ll enter on the next step to confirm your email and create your
              account. Sensitive details (tax ID, bank account) are collected later through our verification
              provider&apos;s secure fields — never typed into this site.
            </p>
          </div>
          {error ? <p className="text-sm text-red-800">{error}</p> : null}
          <button type="button" disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)} onClick={start} className={CTA}>
            {busy ? "Starting…" : "Start my application"}
          </button>
        </div>
      </section>

      {deliveryIssue && started ? (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-amber-900 sm:p-7" role="alert">
          <p className="flex items-center gap-2 font-bold"><MailWarning className="h-5 w-5" /> Your application is started — but an email didn&apos;t go through</p>
          <p className="mt-2 text-sm leading-relaxed">
            {deliveryIssue.resume && deliveryIssue.code
              ? "Neither the email with your resume link nor the one with your verification code could be sent."
              : deliveryIssue.code
                ? "The email with your 6-digit verification code could not be sent — you'll need that code on the next step."
                : "The email with your resume link could not be sent — that's the link that reopens your application later."}{" "}
            Check that <strong>{email}</strong> is the right address, then send {deliveryIssue.resume && deliveryIssue.code ? "them" : "it"} again.
            {resent ? " We just sent a fresh one — check your inbox in a moment." : ""}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" onClick={resend} disabled={resending} className={CTA}>
              <Send className="h-4 w-4" /> {resending ? "Sending…" : "Send the emails again"}
            </button>
            <button type="button" onClick={() => router.push(`/onboarding/${started.caseId}`)} className={CTA_GHOST}>
              Continue to my application
            </button>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-amber-800">
            Continuing without the code email is fine — the next step offers the same resend. Nothing about your
            application is lost either way.
          </p>
        </section>
      ) : null}
    </div>
  )
}
