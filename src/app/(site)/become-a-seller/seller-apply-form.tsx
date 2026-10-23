"use client"

import { useState, type ChangeEvent } from "react"
import { useRouter } from "next/navigation"

/**
 * The seller interest form from seller-page.html, wired for real: the
 * progress bar tracks completion exactly as in the design, and submit
 * FIRST files the interest as a real lead (POST
 * /api/partner-applications/seller — a seller_partner_applications row
 * plus the follow-up/intake machinery) and only then hands the applicant
 * into the seller onboarding flow (/onboarding?type=business_seller).
 * If the filing fails, the applicant stays here with the error shown and
 * their answers intact — the form never routes away having filed
 * nothing.
 */
const FIELD_COUNT = 6

export default function SellerApplyForm() {
  const router = useRouter()
  const [values, setValues] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const filled = Object.values(values).filter((v) => v.trim()).length
  const progress = Math.max(12, Math.round((filled / FIELD_COUNT) * 100))

  const update =
    (name: string) =>
    (
      e: ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) =>
      setValues((prev) => ({ ...prev, [name]: e.target.value }))

  return (
    <form
      className="seller-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!e.currentTarget.reportValidity()) return
        if (submitting) return
        setSubmitting(true)
        setError(null)
        try {
          const res = await fetch("/api/partner-applications/seller", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              businessName: values.businessName ?? "",
              contactName: values.contactName ?? "",
              email: values.email ?? "",
              partner_type: "seller",
              website: values.website || undefined,
              businessType: values.businessType || undefined,
              about: values.about || undefined,
            }),
          })
          if (!res.ok) {
            const data = (await res.json().catch(() => ({}))) as {
              error?: string
            }
            throw new Error(
              data.error ||
                "We could not file your interest just now. Please try again.",
            )
          }
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : "We could not file your interest just now. Please try again.",
          )
          setSubmitting(false)
          return
        }
        router.push("/onboarding?type=business_seller")
      }}
    >
      <div className="form-heading">
        <span>SELLER INTEREST FORM</span>
        <span className="form-progress">
          <i style={{ width: `${progress}%` }}></i>
        </span>
      </div>
      <div className="form-row">
        <label htmlFor="businessName">Business name</label>
        <input
          id="businessName"
          name="businessName"
          placeholder="The name customers know"
          required
          onChange={update("businessName")}
        />
      </div>
      <div className="form-row">
        <label htmlFor="contactName">Your name</label>
        <input
          id="contactName"
          name="contactName"
          placeholder="First and last name"
          required
          onChange={update("contactName")}
        />
      </div>
      <div className="form-row">
        <label htmlFor="email">Business email</label>
        <input
          id="email"
          name="email"
          type="email"
          placeholder="you@yourbusiness.com"
          required
          onChange={update("email")}
        />
      </div>
      <div className="form-row">
        <label htmlFor="businessType">What best describes your business?</label>
        <select
          id="businessType"
          name="businessType"
          required
          defaultValue=""
          onChange={update("businessType")}
        >
          <option value="" disabled>
            Choose a business type
          </option>
          <option>Pet products / retail</option>
          <option>Grooming</option>
          <option>Veterinary / wellness</option>
          <option>Training / behavior</option>
          <option>Pet services</option>
          <option>Other pet-focused business</option>
        </select>
      </div>
      <div className="form-row">
        <label htmlFor="website">
          Website or social link <span>(optional)</span>
        </label>
        <input
          id="website"
          name="website"
          type="url"
          placeholder="https://"
          onChange={update("website")}
        />
      </div>
      <div className="form-row">
        <label htmlFor="about">
          What should we know about your business? <span>(optional)</span>
        </label>
        <textarea
          id="about"
          name="about"
          rows={3}
          placeholder="Tell us what you offer and who you serve..."
          onChange={update("about")}
        ></textarea>
      </div>
      {error ? (
        <p role="alert" style={{ color: "#b3261e", fontSize: "14px" }}>
          {error}
        </p>
      ) : null}
      <button
        className="btn primary submit-btn"
        type="submit"
        disabled={submitting}
      >
        {submitting ? "Filing your interest…" : "Start the conversation"}{" "}
        <span aria-hidden="true">↗</span>
      </button>
    </form>
  )
}
