"use client"

import { useState, type ChangeEvent } from "react"
import { useRouter } from "next/navigation"

/**
 * The seller interest form from seller-page.html, wired for real: the
 * progress bar tracks completion exactly as in the design, and submit
 * hands the applicant into the real seller onboarding flow
 * (/onboarding?type=business_seller) instead of the template's demo
 * success message.
 */
const FIELD_COUNT = 6

export default function SellerApplyForm() {
  const router = useRouter()
  const [values, setValues] = useState<Record<string, string>>({})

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
      onSubmit={(e) => {
        e.preventDefault()
        if (!e.currentTarget.reportValidity()) return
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
      <button className="btn primary submit-btn" type="submit">
        Start the conversation <span aria-hidden="true">↗</span>
      </button>
    </form>
  )
}
