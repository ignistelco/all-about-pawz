"use client"

import { useEffect, useState } from "react"

// Direct conversion of book-veterinary-care.html's intake stepper
// (owner mockup, 2026-10-20): the mockup's script is translated
// statement-for-statement — same steps, same option sets, same copy,
// same guards and alerts, same transitions (including the step cap of
// 7 in next()). The side rail's e-Triage button points at the real
// /e-triage route (the mockup linked e-triage.html).
//
// Wiring (2026-10-22): the Review step now collects the contact +
// consent every real write path in this codebase requires, and "Find
// appointments" SUBMITS — POST /api/book/vet-intake files the request
// as a clinical.vet_leads row and runs the VCPR gate server-side off
// clinical.state_vcpr_rules. Step 8 ("Book") renders the route the
// gate decided: telemedicine (the §19 "Book a Dr" surface is the next
// door — and the filed lead RIDES that door: its id and the gate's
// state code ride the href, so the book form opens with this intake
// attached and the consult it posts links back to the lead —
// Journey L20), in_person (the state's rule bars a virtual VCPR — the
// response carries the consult door's own refusal language, and the
// lead routes to practices instead), or referral. The rail's
// emergency button goes to the real emergency directory — the same
// EMERGENCY_VET_HREF triageActionFor routes EMERGENCY verdicts to.

const EMERGENCY_VET_HREF = "/customer/health/telemedicine/directory?intent=emergency"
const BOOK_DOCTOR_HREF = "/customer/health/telemedicine/book"

type IntakeOutcome = {
  route: "telemedicine" | "in_person" | "referral"
  vcprMessage: string | null
  // The filed lead + the VCPR gate's state code: both ride the
  // step-8 "Book a Dr" door into the §19 book form (Journey L20).
  leadId: string | null
  stateCode: string | null
}

const STEPS: [string, string][] = [
  ["01", "Start"],
  ["02", "Pet"],
  ["03", "Reason"],
  ["04", "Location"],
  ["05", "Concern"],
  ["06", "Service"],
  ["07", "Review"],
  ["08", "Book"],
]

const SPECIES: [string, string][] = [
  ["dog", "Dog"],
  ["cat", "Cat"],
  ["small mammal", "Small mammal"],
  ["horse", "Horse"],
  ["livestock", "Livestock / field animal"],
  ["wildlife", "Wildlife"],
]

const REASONS: [string, string][] = [
  ["routine", "Routine or preventive care"],
  ["new", "New concern"],
  ["followup", "Follow-up"],
  ["behavior", "Behavior"],
  ["medication", "Medication question"],
  ["specialty", "Specialized care"],
]

const STATES = [
  "Alabama", "Alaska", "Arizona", "California", "Colorado", "Florida",
  "Georgia", "Illinois", "Mississippi", "New York", "North Carolina",
  "Ohio", "Tennessee", "Texas", "Virginia", "Washington",
]

const SERVICES: [string, string][] = [
  ["general", "General veterinary care"],
  ["telemedicine", "Telemedicine, if available"],
  ["dental", "Dental care"],
  ["surgery", "Surgical consultation"],
  ["dermatology", "Skin / ear care"],
  ["behavior", "Behavior consultation"],
]

export function VetBookStepper() {
  const [step, setStep] = useState(0)
  const [species, setSpecies] = useState("")
  const [reason, setReason] = useState("")
  const [state, setState] = useState("")
  const [location, setLocation] = useState("")
  const [pet, setPet] = useState("")
  const [age, setAge] = useState("")
  const [concern, setConcern] = useState("")
  const [duration, setDuration] = useState("")
  const [service, setService] = useState("")
  const [ownerName, setOwnerName] = useState("")
  const [ownerEmail, setOwnerEmail] = useState("")
  const [ownerPhone, setOwnerPhone] = useState("")
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<IntakeOutcome | null>(null)

  const next = () => setStep((s) => Math.min(7, s + 1))
  const back = () => setStep((s) => Math.max(0, s - 1))

  // The real submit: the intake + contact + consent go to
  // /api/book/vet-intake, which files the vet lead and runs the VCPR
  // gate for the chosen state. Step 8 renders what the gate decided.
  const submit = async () => {
    if (busy) return
    if (!ownerName.trim()) return window.alert("Add your name.")
    if (!ownerEmail.trim() && !ownerPhone.trim()) return window.alert("Add an email or phone.")
    if (!consent) return window.alert("Agree to be contacted to continue.")
    setBusy(true)
    try {
      const res = await fetch("/api/book/vet-intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          species,
          reason,
          state,
          location,
          petName: pet,
          petAge: age,
          concern,
          duration,
          service,
          serviceLabel: SERVICES.find(([v]) => v === service)?.[1] ?? service,
          petSpecies: SPECIES.find(([v]) => v === species)?.[1] ?? species,
          reasonLabel: REASONS.find(([v]) => v === reason)?.[1] ?? reason,
          ownerName,
          ownerEmail,
          ownerPhone,
          consent,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.ok) {
        window.alert(data?.error || "Could not submit right now. Please call (901) 722-1114.")
        return
      }
      setOutcome({ route: data.route, vcprMessage: data.vcprMessage ?? null, leadId: data.id ?? null, stateCode: data.stateCode ?? null })
      setStep(8)
    } catch {
      window.alert("Could not submit right now. Please call (901) 722-1114.")
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" })
  }, [step])

  const nav = (backBtn: boolean, nextText: string, onNext: () => void) => (
    <div className="actions">
      {backBtn ? (
        <button type="button" className="ghost" onClick={back}>← Back</button>
      ) : (
        <span></span>
      )}
      <button type="button" className="btn" id="go" onClick={onNext}>{nextText} →</button>
    </div>
  )

  const optionGrid = (
    options: [string, string][],
    kind: string,
    small: string,
    value: string,
    choose: (v: string) => void,
  ) => (
    <div className="optionGrid">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          className={"option " + (value === v ? "selected" : "")}
          onClick={() => choose(v)}
        >
          <b>{kind}</b>
          <strong>{label}</strong>
          <small>{small}</small>
        </button>
      ))}
    </div>
  )

  let screen: React.ReactNode = null
  if (step === 0) {
    screen = (
      <>
        <div className="eyebrow">Veterinary care booking</div>
        <h1>Let’s get your pet to the right appointment.</h1>
        <p className="lead">We’ll ask a few focused questions, organize the reason for care, and prepare the information needed for the booking path.</p>
        <div className="notice"><b>Emergency?</b> If your pet is in immediate danger, do not wait for a routine appointment. Use the emergency control at any time.</div>
        {nav(false, "Start booking", next)}
      </>
    )
  } else if (step === 1) {
    screen = (
      <>
        <div className="eyebrow">Question 01</div>
        <h2>Who is the appointment for?</h2>
        <p className="lead">Species helps determine appropriate veterinary services and clinicians.</p>
        {optionGrid(SPECIES, "SPECIES", "Species-specific care routing.", species, setSpecies)}
        {nav(true, "Continue", () => (species ? next() : window.alert("Choose a species.")))}
      </>
    )
  } else if (step === 2) {
    screen = (
      <>
        <div className="eyebrow">Question 02</div>
        <h2>What are you coming in for?</h2>
        <p className="lead">Choose the closest match. You can explain the details next.</p>
        {optionGrid(REASONS, "REASON", "Helps organize the booking request.", reason, setReason)}
        {nav(true, "Continue", () => (reason ? next() : window.alert("Choose a reason.")))}
      </>
    )
  } else if (step === 3) {
    screen = (
      <>
        <div className="eyebrow">Question 03</div>
        <h2>Where are you located?</h2>
        <p className="lead">Location determines available care, clinician licensing, and local appointment options.</p>
        <div className="field">
          <label>State</label>
          <select id="state" value={state} onChange={(e) => setState(e.target.value)}>
            <option value="">Select a state</option>
            {STATES.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>City or ZIP</label>
          <input id="location" value={location} placeholder="City or ZIP code" onChange={(e) => setLocation(e.target.value)} />
        </div>
        <div className="notice">Location is used to determine booking options. Precise routing can require consent.</div>
        {nav(true, "Continue", () => (state ? next() : window.alert("Select your state.")))}
      </>
    )
  } else if (step === 4) {
    screen = (
      <>
        <div className="eyebrow">Question 04</div>
        <h2>Tell us about your pet.</h2>
        <p className="lead">The basics help the veterinary team understand who they’re caring for.</p>
        <div className="field">
          <label>Pet name</label>
          <input id="pet" value={pet} placeholder="Pet name" onChange={(e) => setPet(e.target.value)} />
        </div>
        <div className="field">
          <label>Age</label>
          <input id="age" value={age} placeholder="e.g. 6 years" onChange={(e) => setAge(e.target.value)} />
        </div>
        <div className="notice">A production profile can also carry breed, sex, weight, history, allergies, medications, supplements and prior records.</div>
        {nav(true, "Continue", next)}
      </>
    )
  } else if (step === 5) {
    screen = (
      <>
        <div className="eyebrow">Question 05</div>
        <h2>What should the veterinary team know?</h2>
        <p className="lead">Describe what you noticed in your own words. Medical language is not required.</p>
        <div className="field">
          <label>Concern or reason for visit</label>
          <textarea id="concern" placeholder="What changed? What are you seeing?" value={concern} onChange={(e) => setConcern(e.target.value)}></textarea>
        </div>
        <div className="field">
          <label>When did it start?</label>
          <select id="duration" value={duration} onChange={(e) => setDuration(e.target.value)}>
            <option value="">Choose one</option>
            <option>Today</option>
            <option>1–2 days ago</option>
            <option>Several days ago</option>
            <option>More than a week ago</option>
            <option>Recurring / ongoing</option>
          </select>
        </div>
        <div className="notice">If your description suggests an emergency, stop the booking flow and seek emergency veterinary care.</div>
        {nav(true, "Continue", next)}
      </>
    )
  } else if (step === 6) {
    screen = (
      <>
        <div className="eyebrow">Question 06</div>
        <h2>What kind of care are you looking for?</h2>
        <p className="lead">Final service selection and availability happen in the live booking system.</p>
        {optionGrid(SERVICES, "SERVICE", "Availability depends on location and coverage.", service, setService)}
        {nav(true, "Continue", () => (service ? next() : window.alert("Choose a care type.")))}
      </>
    )
  } else if (step === 7) {
    screen = (
      <>
        <div className="eyebrow">Review</div>
        <h2>Check the appointment request.</h2>
        <p className="lead">Everything here can be carried into the booking handoff.</p>
        <div className="result">
          <div className="row"><span>Pet</span><strong>{pet} · {age || "age not provided"}</strong></div>
          <div className="row"><span>Species</span><strong>{species}</strong></div>
          <div className="row"><span>Reason</span><strong>{reason}</strong></div>
          <div className="row"><span>Location</span><strong>{location}, {state}</strong></div>
          <div className="row"><span>Service</span><strong>{service}</strong></div>
          <div className="row"><span>Concern</span><strong>{concern}</strong></div>
        </div>
        <div className="notice">Submitting files this request with the care team: availability, clinician licensing, and coverage are checked against your state — including whether a telemedicine consult can start virtually there.</div>
        <div className="field">
          <label>Your name</label>
          <input id="ownerName" value={ownerName} placeholder="Your name" autoComplete="name" onChange={(e) => setOwnerName(e.target.value)} />
        </div>
        <div className="field">
          <label>Email</label>
          <input id="ownerEmail" type="email" value={ownerEmail} placeholder="Email" autoComplete="email" onChange={(e) => setOwnerEmail(e.target.value)} />
        </div>
        <div className="field">
          <label>Phone</label>
          <input id="ownerPhone" type="tel" value={ownerPhone} placeholder="Phone" autoComplete="tel" onChange={(e) => setOwnerPhone(e.target.value)} />
        </div>
        <label style={{ display: "flex", gap: "8px", alignItems: "flex-start", marginTop: "14px", fontSize: "13px", lineHeight: 1.6, cursor: "pointer" }}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: "3px" }} />
          <span>I agree to be contacted by a licensed partner veterinarian about this request. This is not for emergencies.</span>
        </label>
        {nav(true, busy ? "Sending…" : "Find appointments", submit)}
      </>
    )
  } else {
    // Step 8 ("Book") — reached only by a real submit. What renders is
    // the route /api/book/vet-intake decided: the request is filed as a
    // vet lead either way; telemedicine-eligible states also get the
    // §19 "Book a Dr" door, and a state whose VCPR rule bars a virtual
    // start gets that rule's own language, not a telemedicine promise.
    const serviceLabel = SERVICES.find(([v]) => v === service)?.[1] ?? service
    // The request rides the door (Journey L20): the filed lead's id and
    // the gate's state code travel in the href — through the portal
    // gate and sign-in (L4/L19 preserve the full URL) — so the §19
    // book form opens with this intake attached instead of a blank
    // form, and the consult it posts links back to this lead.
    const bookDoctorHref = outcome?.leadId
      ? `${BOOK_DOCTOR_HREF}?lead=${encodeURIComponent(outcome.leadId)}${outcome.stateCode ? `&state=${encodeURIComponent(outcome.stateCode)}` : ""}`
      : BOOK_DOCTOR_HREF
    screen = (
      <>
        <div className="eyebrow">Booking</div>
        <h2>Request received.</h2>
        <div className="result">
          <div className="row"><span>Pet</span><strong>{pet}</strong></div>
          <div className="row"><span>Requested care</span><strong>{serviceLabel}</strong></div>
          <div className="row"><span>Location</span><strong>{location}, {state}</strong></div>
        </div>
        {outcome?.route === "in_person" ? (
          <>
            <div className="notice">{outcome?.vcprMessage}</div>
            <p className="lead">Your request is on file as an in-person referral — a partner veterinarian will reach out using the contact details you gave.</p>
            <div className="actions">
              <button type="button" className="ghost" onClick={() => window.location.reload()}>Start over</button>
              <button type="button" className="btn" onClick={() => { window.location.href = "/partners/directory" }}>Vet directory →</button>
            </div>
          </>
        ) : outcome?.route === "telemedicine" ? (
          <>
            <p className="lead">A partner veterinarian will reach out using the contact details you gave. Your state allows a telemedicine consult to start virtually, so you can also book a doctor now — sign-in carries this request with you.</p>
            <div className="actions">
              <button type="button" className="ghost" onClick={() => window.location.reload()}>Start over</button>
              <button type="button" className="btn" onClick={() => { window.location.href = bookDoctorHref }}>Book a Dr →</button>
            </div>
          </>
        ) : (
          <>
            <p className="lead">A partner veterinarian will reach out using the contact details you gave. If your pet is in distress right now, go to the nearest emergency clinic.</p>
            <div className="actions">
              <button type="button" className="ghost" onClick={() => window.location.reload()}>Start over</button>
              <span></span>
            </div>
          </>
        )}
      </>
    )
  }

  return (
    <main className="app">
      <div className="container appGrid">
        <aside className="rail">
          <div className="railTitle">Your care path</div>
          <div id="rail">
            {STEPS.map(([num, label], i) => (
              <div
                key={num}
                className={"railStep " + (i === step ? "active " : "") + (i < step ? "done" : "")}
              >
                <i>{i < step ? "✓" : num}</i>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </aside>
        <section className="main">
          <div className="bar"><i id="bar" style={{ width: `${(Math.min(step, 7) / 7) * 100}%` }}></i></div>
          <div className="top"><span id="label">{STEPS[Math.min(step, 7)][1]}</span><span id="count">{STEPS[Math.min(step, 7)][0]} / 08</span></div>
          <div className="screen" id="screen">{screen}</div>
        </section>
        <aside className="side">
          <div className="always">
            <div className="mini">Always available</div>
            <button type="button" id="triage" onClick={() => { window.location.href = "/e-triage" }}>Start e-Triage</button>
            <button type="button" className="em" id="emergency" onClick={() => { window.location.href = EMERGENCY_VET_HREF }}>This is an emergency</button>
          </div>
          <div className="sidecard">
            <div className="mini">Before you book</div>
            <h3>We ask only what helps.</h3>
            <p>The flow collects the basics needed to guide booking. Production availability and clinician coverage depend on location.</p>
          </div>
          <div className="sidecard">
            <div className="mini">Your workup</div>
            <p>Your answers can become a structured handoff so you do not have to repeat the same story at every step.</p>
          </div>
        </aside>
      </div>
    </main>
  )
}
