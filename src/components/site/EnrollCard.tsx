"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"

type CourseOpt = { slug: string; title: string; code: string }
type Initial = { name: string; phone: string; address: string; city: string; state: string; postalCode: string }

const inputStyle: React.CSSProperties = {
  width: "100%",
  border: "1px solid #dfe4de",
  borderRadius: 10,
  padding: "11px 13px",
  fontSize: 14,
  background: "#fff",
  color: "#171916",
}
const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 11,
  textTransform: "uppercase",
  letterSpacing: ".09em",
  color: "#687068",
  marginBottom: 6,
  fontFamily: "Consolas, monospace",
}

/**
 * The enrollment card (Jaizon 2026-10-21): after sign-in the person
 * lands back here and sets name, phone, address, and the chosen course.
 * Submit → POST /api/learn/enroll → redirect to the classroom canvas
 * (/learn/classroom, the platform's Learn door per the owner's
 * 2026-10-22 ruling), opening the just-enrolled course (Journey L11).
 */
export function EnrollCard({
  courses,
  initialSlug,
  initial,
}: {
  courses: CourseOpt[]
  initialSlug: string
  initial: Initial
}) {
  const router = useRouter()
  const [slug, setSlug] = useState(initialSlug)
  const [form, setForm] = useState<Initial>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const set = (k: keyof Initial) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    if (!form.name.trim()) return setError("Enter your full name.")
    if (!form.phone.trim()) return setError("Enter a phone number.")
    if (!form.address.trim() || !form.city.trim() || !form.state.trim() || !form.postalCode.trim())
      return setError("Enter your full address — street, city, state, and ZIP.")
    setBusy(true)
    try {
      const res = await fetch("/api/learn/enroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, ...form }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.message || data?.error || "Enrollment failed")
      // Land in the classroom canvas, opening the course just enrolled
      // in — the API returns its lms course id for exactly this.
      router.push(data?.courseId ? `/learn/classroom?course=${encodeURIComponent(String(data.courseId))}` : "/learn/classroom")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enrollment failed")
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={submit}
      style={{ border: "1px solid #dfe4de", borderRadius: 16, padding: 26, background: "#fff" }}
    >
      <div style={{ display: "grid", gap: 16 }}>
        <div>
          <label style={labelStyle} htmlFor="enroll-course">Chosen course</label>
          <select
            id="enroll-course"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            style={inputStyle}
          >
            {courses.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div>
            <label style={labelStyle} htmlFor="enroll-name">Full name</label>
            <input id="enroll-name" style={inputStyle} value={form.name} onChange={set("name")} autoComplete="name" />
          </div>
          <div>
            <label style={labelStyle} htmlFor="enroll-phone">Phone</label>
            <input id="enroll-phone" style={inputStyle} value={form.phone} onChange={set("phone")} autoComplete="tel" />
          </div>
        </div>
        <div>
          <label style={labelStyle} htmlFor="enroll-address">Street address</label>
          <input id="enroll-address" style={inputStyle} value={form.address} onChange={set("address")} autoComplete="street-address" />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 16 }}>
          <div>
            <label style={labelStyle} htmlFor="enroll-city">City</label>
            <input id="enroll-city" style={inputStyle} value={form.city} onChange={set("city")} autoComplete="address-level2" />
          </div>
          <div>
            <label style={labelStyle} htmlFor="enroll-state">State</label>
            <input id="enroll-state" style={inputStyle} value={form.state} onChange={set("state")} autoComplete="address-level1" />
          </div>
          <div>
            <label style={labelStyle} htmlFor="enroll-zip">ZIP</label>
            <input id="enroll-zip" style={inputStyle} value={form.postalCode} onChange={set("postalCode")} autoComplete="postal-code" />
          </div>
        </div>
        {error ? (
          <p role="alert" style={{ color: "#b3261e", fontSize: 13, margin: 0 }}>
            {error}
          </p>
        ) : null}
        <div>
          <button
            type="submit"
            disabled={busy}
            style={{
              background: "#f05a24",
              color: "#fff",
              border: 0,
              borderRadius: 999,
              padding: "13px 28px",
              fontSize: 14,
              fontWeight: 700,
              cursor: busy ? "wait" : "pointer",
              opacity: busy ? 0.7 : 1,
            }}
          >
            {busy ? "Enrolling…" : "Complete enrollment →"}
          </button>
          <p style={{ fontSize: 12, color: "#687068", marginTop: 10 }}>
            You&apos;ll land in your classroom, with this course open and your enrollment
            on your record.
          </p>
        </div>
      </div>
    </form>
  )
}
