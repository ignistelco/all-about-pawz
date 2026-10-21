"use client"

import { useEffect, useState } from "react"

// Direct conversion of book-veterinary-care.html's intake stepper
// (owner mockup, 2026-10-20): the mockup's script is translated
// statement-for-statement — same steps, same option sets, same copy,
// same guards and alerts, same transitions (including the step cap of
// 7 in next()). The side rail's e-Triage button points at the real
// /e-triage route (the mockup linked e-triage.html).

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
  const [, setDuration] = useState("")
  const [service, setService] = useState("")

  const next = () => setStep((s) => Math.min(7, s + 1))
  const back = () => setStep((s) => Math.max(0, s - 1))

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
          <select id="duration" defaultValue="" onChange={(e) => setDuration(e.target.value)}>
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
        <div className="notice">The production system connects this step to live provider availability, licensing, appointment times, consent, coverage, and booking confirmation.</div>
        {nav(true, "Find appointments", () => setStep(7))}
      </>
    )
  } else {
    // Step 8 ("Book") — present in the mockup's view list; unreachable
    // there because next() caps the step at 7. Kept for parity.
    screen = (
      <>
        <div className="eyebrow">Booking</div>
        <h2>You’re ready to find care.</h2>
        <div className="result">
          <h3>Appointment search</h3>
          <p>Your structured request is ready. Live availability, clinician licensing, service coverage, and appointment booking connect here in the production platform.</p>
          <div className="row"><span>Pet</span><strong>{pet}</strong></div>
          <div className="row"><span>Requested care</span><strong>{service}</strong></div>
          <div className="row"><span>Location</span><strong>{location}, {state}</strong></div>
        </div>
        <div className="actions">
          <button type="button" className="ghost" onClick={() => window.location.reload()}>Start over</button>
          <button type="button" className="btn" onClick={() => window.alert("Live provider search and booking connect here in production.")}>Search appointments →</button>
        </div>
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
          <div className="bar"><i id="bar" style={{ width: `${(step / 7) * 100}%` }}></i></div>
          <div className="top"><span id="label">{STEPS[step][1]}</span><span id="count">{STEPS[step][0]} / 08</span></div>
          <div className="screen" id="screen">{screen}</div>
        </section>
        <aside className="side">
          <div className="always">
            <div className="mini">Always available</div>
            <button type="button" id="triage" onClick={() => { window.location.href = "/e-triage" }}>Start e-Triage</button>
            <button type="button" className="em" id="emergency" onClick={() => window.alert("For an emergency, seek local emergency veterinary care now. Live emergency routing connects here in production.")}>This is an emergency</button>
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
