"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { US_STATES } from "@/lib/telemedicine/triage-disposition"

// ---------------------------------------------------------------------------
// /e-triage/onboard — direct conversion of the owner's e-triage.html mockup
// (2026-10-20): the mockup's screens, option sets, red-flag list, review,
// and dispositions are ported 1:1 (same structure, classes, CSS in
// etriage-onboard.css, same copy). The mockup's announcement bar, header,
// and footer are NOT ported — DesignChrome supplies the repo chrome.
//
// Wiring (the mockup's three "connects here in production" points):
//   • Reaching the disposition step submits the collected workup to the
//     REAL triage pipeline — POST /api/pawzly/chat with context "triage",
//     the same endpoint the Pawzsly triage flow uses; it runs the in-repo
//     triage engine and writes the clinical.triage_sessions row (guests
//     included; signed-in users get their CRM identity + pet attached by
//     the route). The returned triage_session_id is held for the handoff.
//   • THE DISPOSITION IS THE SERVER'S DECISION (2026-10-22; coverage
//     wired 2026-10-23): which of the three disposition screens renders
//     is decided ONLY by the response. The chat route resolves the
//     disposition under the architecture document's model (§2 — safety
//     gate first, then location and species) from the engine's verdict,
//     the state collected at step 04, and the coverage read live from
//     clinical.state_vcpr_rules, and returns it as disposition +
//     disposition_pathway. Step 04 collects the STATE the mockup asked
//     for ("State helps determine telemedicine eligibility") — the
//     conversion had kept only the ZIP, so eligibility was never
//     actually checked; the state select is restored and submitted
//     with the workup. Disposition 2 renders only when telemedicine
//     was offered for this user; a vet-needed verdict outside coverage
//     renders the Disposition 1 local pathway (the local clinic list)
//     instead. When the response carries no disposition, the screens
//     fall back to the tier rule (EMERGENCY → the emergency route;
//     escalated/ROUTINE/URGENT → the veterinary pathway; INFO →
//     comfort & guidance). No client-side keyword list and no intent
//     mapping makes this decision. When the engine reports
//     triage_unavailable (or the submission fails), NO disposition is
//     shown: an honest unavailable screen renders instead of a guessed
//     verdict, with the real doors still offered. The one client-side
//     exception is the rail's "This is an emergency" button — the
//     visitor's own declaration, not a client inference — which
//     renders Disposition 3 immediately.
//   • Disposition 2 "Continue to vet visit" routes to the real booking
//     surface with the session attached — /customer/health/telemedicine/
//     book?triage=<id> (the §2.1 handoff parameter the book page consumes;
//     mirrors triageActionForSession in src/lib/telemedicine/triage.ts).
//     That surface is the signed-in portal flow; without a session id it
//     routes to the plain book surface.
//   • Disposition 3 "Find emergency care" routes to the real emergency
//     directory — /customer/health/telemedicine/directory?intent=
//     emergency (EMERGENCY_VET_HREF in the same lib).
//   • Disposition 1 "Continue workup" opens the real Pawzsly drawer
//     ("pawzsly:open"), the follow-up question flow the session continues
//     in. The side rail's "Talk to a vet" routes to the public
//     veterinary booking intake (/book/vet/book).
// ---------------------------------------------------------------------------

const BOOK_DOCTOR_HREF = "/customer/health/telemedicine/book"
const EMERGENCY_VET_HREF = "/customer/health/telemedicine/directory?intent=emergency"
const DIRECTORY_HREF = "/customer/health/telemedicine/directory"

const STEPS: [string, string][] = [
  ["01", "Start"],
  ["02", "Species"],
  ["03", "Intent"],
  ["04", "Location"],
  ["05", "Pet"],
  ["06", "Concern"],
  ["07", "Review"],
  ["08", "Next step"],
]

const SPECIES_OPTIONS: [string, string, string][] = [
  ["dog", "Dog", "Dogs and cats share the first module."],
  ["cat", "Cat", "Dogs and cats share the first module."],
  ["small mammal", "Small mammal", "Rabbits, rodents and similar small mammals."],
  ["horse", "Horse", "Equine-specific routing and safety checks."],
  ["livestock", "Livestock / field animal", "Field and food-producing animal pathways."],
  ["wildlife", "Wildlife", "Wildlife is routed toward licensed rehabilitation support."],
]

const INTENT_OPTIONS: [string, string, string][] = [
  ["learn", "I have a question", "Learning, nutrition, prevention or general information."],
  ["wellness", "I want a wellness plan", "Weight, teeth, vaccines, parasite prevention or routine care."],
  ["concern", "Something changed", "A new symptom or concern is happening now."],
  ["persistent", "This has been going on", "A recurring or persistent concern needs a fuller workup."],
  ["medication", "Medication question", "A veterinarian has already prescribed something and you have a question about it."],
  ["behavior", "Behavior or anxiety", "Fear, aggression, house-soiling or a behavior change."],
]

type Fields = {
  species: string
  intent: string
  state: string
  location: string
  petName: string
  age: string
  concern: string
  duration: string
  history: string
  urgent: boolean
  emergency: boolean
}

const EMPTY: Fields = {
  species: "", intent: "", state: "", location: "", petName: "", age: "",
  concern: "", duration: "", history: "", urgent: false, emergency: false,
}

// The engine's verdict + the server's disposition decision, exactly as
// POST /api/pawzly/chat returns them. The disposition step renders from
// these and nothing else.
type Verdict = {
  urgency: string | null
  redFlags: string[]
  escalateToVet: boolean
  unavailable: boolean
  message: string | null
  /** 1 | 2 | 3 when the route resolved a disposition; null otherwise. */
  disposition: number | null
  pathway: string | null
  coverageState: string | null
}

const NO_VERDICT: Verdict = {
  urgency: null,
  redFlags: [],
  escalateToVet: false,
  unavailable: true,
  message: null,
  disposition: null,
  pathway: null,
  coverageState: null,
}

export function ETriageOnboard() {
  const router = useRouter()
  const [step, setStep] = useState(0)
  const [f, setF] = useState<Fields>(EMPTY)
  const [modalOpen, setModalOpen] = useState(false)
  const [triageSessionId, setTriageSessionId] = useState<string | null>(null)
  const [verdict, setVerdict] = useState<Verdict | null>(null)
  const [verdictPending, setVerdictPending] = useState(false)
  const submittedForRef = useRef<string | null>(null)

  const set = (patch: Partial<Fields>) => setF((prev) => ({ ...prev, ...patch }))
  const next = () => setStep((s) => Math.min(s + 1, STEPS.length - 1))
  const back = () => setStep((s) => Math.max(s - 1, 0))

  // The mockup scrolls to top on every screen render.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" })
  }, [step])

  // Real triage wiring: when the disposition step is reached, submit the
  // collected workup to the real triage pipeline once per distinct workup.
  useEffect(() => {
    if (step !== 7) return
    const parts: string[] = []
    if (f.emergency) parts.push("Emergency safety flag raised during intake.")
    if (f.species) parts.push(`Species: ${f.species}`)
    if (f.intent) parts.push(`Intent: ${f.intent}`)
    if (f.state) parts.push(`State: ${f.state}`)
    if (f.location) parts.push(`ZIP: ${f.location}`)
    if (f.petName || f.age) parts.push(`Pet: ${f.petName}${f.age ? `, ${f.age}` : ""}`)
    if (f.concern) parts.push(`Concern: ${f.concern}`)
    if (f.duration) parts.push(`Duration: ${f.duration}`)
    const message = parts.join(". ")
    if (!message || submittedForRef.current === message) return
    submittedForRef.current = message
    setVerdict(null)
    setVerdictPending(true)
    fetch("/api/pawzly/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        context: "triage",
        // The disposition inputs the mockup collected: the state from
        // step 04 (the route resolves coverage from it) and the pet's
        // species in the flow's own vocabulary.
        ...(f.state ? { state: f.state } : {}),
        ...(f.species ? { species: f.species } : {}),
        ...(f.petName ? { activePet: { name: f.petName } } : {}),
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const sid = d?.triage_session_id || d?.triage_id
        if (typeof sid === "string" && sid) setTriageSessionId(sid)
        if (!d) {
          // No usable response: no verdict exists, and none is invented.
          setVerdict(NO_VERDICT)
          return
        }
        setVerdict({
          urgency: typeof d.urgency === "string" ? d.urgency : null,
          redFlags: Array.isArray(d.red_flags) ? d.red_flags.map(String) : [],
          escalateToVet: d.escalate_to_vet === true,
          // triage_unavailable is checked FIRST by the disposition: when
          // the engine couldn't classify, the payload's urgency is a
          // default, not a verdict, and is never rendered as one.
          unavailable: d.triage_unavailable === true,
          message: typeof d.message === "string" ? d.message : null,
          disposition: typeof d.disposition === "number" ? d.disposition : null,
          pathway: typeof d.disposition_pathway === "string" ? d.disposition_pathway : null,
          coverageState: typeof d.coverage_state === "string" ? d.coverage_state : null,
        })
      })
      .catch(() => {
        setVerdict(NO_VERDICT)
      })
      .finally(() => setVerdictPending(false))
  }, [step, f])

  const goBook = () =>
    router.push(triageSessionId ? `${BOOK_DOCTOR_HREF}?triage=${triageSessionId}` : BOOK_DOCTOR_HREF)
  const goEmergency = () => router.push(EMERGENCY_VET_HREF)
  const goLocal = () => router.push(DIRECTORY_HREF)
  const continueWorkup = () => window.dispatchEvent(new Event("pawzsly:open"))

  function btns(backOk = true, nextLabel = "Continue", onContinue: () => void) {
    return (
      <div className="actions">
        {backOk ? (
          <button className="btn ghost" onClick={back}>
            ← Back
          </button>
        ) : (
          <span></span>
        )}
        <button className="btn" id="continueBtn" onClick={onContinue}>
          {nextLabel} →
        </button>
      </div>
    )
  }

  const screens: (() => React.ReactNode)[] = [
    // 01 — Start
    () => (
      <>
        <p className="eyebrow">All About Pawz · e-Triage</p>
        <h1>
          Let&apos;s figure out what to do{" "}
          <em style={{ color: "var(--orange)" }}>next.</em>
        </h1>
        <p className="lead">
          Start with what you know. We&apos;ll ask one question at a time and organize the
          information into a useful workup.
        </p>
        <div className="disclosure">
          <strong>Important:</strong> e-Triage is an AI-assisted information and navigation tool. It
          does not diagnose, prescribe, interpret lab results as a verdict, or replace a
          veterinarian. If your pet may be experiencing an emergency, use the emergency control at
          any time.
        </div>
        {btns(false, "Start e-Triage", next)}
      </>
    ),

    // 02 — Species
    () => (
      <>
        <p className="eyebrow">Question 01</p>
        <h2>What kind of animal are you asking about?</h2>
        <p className="lead">
          Species comes first because safety flags and routing can change by species.
        </p>
        <div className="option-grid">
          {SPECIES_OPTIONS.map((x) => (
            <button
              key={x[0]}
              className={`option${f.species === x[0] ? " selected" : ""}`}
              data-v={x[0]}
              onClick={() => set({ species: x[0] })}
            >
              <b>SPECIES</b>
              <strong>{x[0].replace(/\b\w/g, (c) => c.toUpperCase())}</strong>
              <small>{x[1] !== x[0] ? x[1] : x[2]}</small>
            </button>
          ))}
        </div>
        {btns(false, "Continue", () =>
          f.species ? next() : alert("Choose a species to continue."),
        )}
      </>
    ),

    // 03 — Intent
    () => (
      <>
        <p className="eyebrow">Question 02</p>
        <h2>What brings you here today?</h2>
        <p className="lead">
          The path can move from learning to concern. If a safety issue appears later, the flow can
          escalate.
        </p>
        <div className="option-grid">
          {INTENT_OPTIONS.map((x) => (
            <button
              key={x[0]}
              className={`option${f.intent === x[0] ? " selected" : ""}`}
              data-v={x[0]}
              onClick={() => set({ intent: x[0] })}
            >
              <b>INTENT</b>
              <strong>{x[1]}</strong>
              <small>{x[2]}</small>
            </button>
          ))}
        </div>
        {btns(true, "Continue", () => (f.intent ? next() : alert("Choose what brings you here.")))}
      </>
    ),

    // 04 — Location
    () => {
      const symptomPath = ["concern", "persistent", "medication", "behavior"].includes(f.intent)
      return (
        <>
          <p className="eyebrow">Question 03</p>
          <h2>{symptomPath ? "Where are you located?" : "Where are you located?"}</h2>
          <p className="lead">
            For symptom concerns, location is captured early so the available care pathways are
            clear before the end of the workup.
          </p>
          {/* The mockup's state select, restored: "State helps
              determine telemedicine eligibility." The options are the
              51 jurisdictions of clinical.state_vcpr_rules (US_STATES);
              the value is submitted with the workup and the server
              resolves coverage from it. */}
          <div className="field">
            <label>State</label>
            <select
              id="stateSelect"
              value={f.state}
              onChange={(e) => set({ state: e.target.value })}
            >
              <option value="">Select state</option>
              {US_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>ZIP code</label>
            <input
              id="locInput"
              value={f.location}
              placeholder="ZIP code"
              inputMode="numeric"
              onChange={(e) => set({ location: e.target.value })}
            />
          </div>
          <div className="notice">
            <span className="mark">i</span>
            <span>
              Your state determines telemedicine eligibility and your ZIP code the local care
              pathways. Precise location is used for emergency routing only when needed and with
              consent.
            </span>
          </div>
          {btns(true, "Continue", () =>
            f.location.trim() ? next() : alert("Enter your ZIP code to continue."),
          )}
        </>
      )
    },

    // 05 — Pet
    () => (
      <>
        <p className="eyebrow">Question 04</p>
        <h2>Tell us a little about your pet.</h2>
        <p className="lead">
          Only the basics are needed to keep moving. More context can be captured progressively
          later.
        </p>
        <div className="field">
          <label>Pet name</label>
          <input
            id="petName"
            value={f.petName}
            placeholder="e.g. Juniper"
            onChange={(e) => set({ petName: e.target.value })}
          />
        </div>
        <div className="field">
          <label>Age</label>
          <input
            id="age"
            value={f.age}
            placeholder="e.g. 7 years"
            onChange={(e) => set({ age: e.target.value })}
          />
        </div>
        <div className="notice">
          <span className="mark">+</span>
          <span>
            Production profiles can also capture breed, sex and reproductive status, weight, body
            condition, living environment, other pets, prior conditions, surgeries, vaccinations,
            parasite prevention, allergies, medications and supplements.
          </span>
        </div>
        {btns(true, "Continue", next)}
      </>
    ),

    // 06 — Concern
    () => (
      <>
        <p className="eyebrow">Question 05</p>
        <h2>In your own words, what&apos;s happening?</h2>
        <p className="lead">
          Start with what you noticed. You don&apos;t need to use medical language.
        </p>
        <div className="field">
          <label>Current concern</label>
          <textarea
            id="concernInput"
            placeholder="Tell us what you are seeing, what changed, and anything you are worried about."
            value={f.concern}
            onChange={(e) => set({ concern: e.target.value })}
          ></textarea>
        </div>
        <div className="field">
          <label>How long has this been happening?</label>
          <select
            id="duration"
            value={f.duration}
            onChange={(e) => set({ duration: e.target.value })}
          >
            <option value="">Choose one</option>
            <option>Just now / today</option>
            <option>1–2 days</option>
            <option>Several days</option>
            <option>More than a week</option>
            <option>Recurring / comes and goes</option>
          </select>
        </div>
        <div className="notice">
          <span className="mark">!</span>
          <span>
            Every message and history answer passes through the safety gate. A detected emergency
            interrupts the normal flow.
          </span>
        </div>
        {btns(true, "Continue", next)}
      </>
    ),

    // 07 — Review
    () => (
      <>
        <p className="eyebrow">Workup review</p>
        <h2>Here&apos;s what we have so far.</h2>
        <p className="lead">
          This review is designed to make the handoff useful without forcing you to complete every
          field.
        </p>
        <div className="review">
          <div className="reviewrow">
            <span>Species</span>
            <strong>{f.species || "Not provided"}</strong>
          </div>
          <div className="reviewrow">
            <span>Intent</span>
            <strong>{f.intent || "Not provided"}</strong>
          </div>
          <div className="reviewrow">
            <span>State</span>
            <strong>{f.state || "Not provided"}</strong>
          </div>
          <div className="reviewrow">
            <span>ZIP code</span>
            <strong>{f.location || "Not provided"}</strong>
          </div>
          <div className="reviewrow">
            <span>Pet</span>
            <strong>
              {f.petName || "Not provided"} · {f.age || "age not provided"}
            </strong>
          </div>
          <div className="reviewrow">
            <span>Concern</span>
            <strong>
              {f.concern
                ? f.concern.slice(0, 90) + (f.concern.length > 90 ? "…" : "")
                : "Not provided"}
            </strong>
          </div>
          <div className="reviewrow">
            <span>Duration</span>
            <strong>{f.duration || "Not provided"}</strong>
          </div>
        </div>
        <div className="notice">
          <span className="mark">✓</span>
          <span>
            In a production flow, the workup can also carry photos, videos, labels, clinical
            history, diet, insurance, consent flags, transcript, citations, red-flag events and
            unanswered questions.
          </span>
        </div>
        {btns(true, "See next step", () => setStep(7))}
      </>
    ),

    // 08 — Next step (disposition) — the ENGINE'S verdict decides which
    // screen renders (see the wiring note at the top of this file).
    () => {
      if (!f.emergency && (verdictPending || !verdict)) {
        return (
          <>
            <p className="eyebrow">Next step</p>
            <h2>Checking your workup…</h2>
            <div className="disclosure">
              <strong>Important:</strong> e-Triage is an AI-assisted information and navigation tool. It
              does not diagnose, prescribe, interpret lab results as a verdict, or replace a
              veterinarian. If your pet may be experiencing an emergency, use the emergency control at
              any time.
            </div>
          </>
        )
      }
      if (!f.emergency && verdict?.unavailable) {
        return (
          <>
            <p className="eyebrow">Next step</p>
            <h2>We couldn&apos;t complete the check.</h2>
            <div className="result">
              <p>
                {verdict.message ||
                  "The triage check didn't return a verdict, so we won't guess at a next step for your pet."}
              </p>
            </div>
            <div className="actions">
              <button className="btn ghost" onClick={() => window.location.reload()}>
                Start over
              </button>
              <button className="btn" onClick={goBook}>
                Continue to vet visit →
              </button>
              <button className="btn danger" onClick={goEmergency}>
                Find emergency care →
              </button>
            </div>
          </>
        )
      }
      if (
        f.emergency ||
        verdict?.disposition === 3 ||
        (verdict && verdict.disposition == null && verdict.urgency === "EMERGENCY")
      ) {
        return (
          <>
            <p className="eyebrow">Disposition 3 · Emergency</p>
            <h2>This needs urgent veterinary care.</h2>
            <div className="result emergency">
              <div className="tag">Local emergency handoff</div>
              <h3>Go to an emergency veterinary facility now.</h3>
              <p>
                What you entered includes a safety signal that this prototype treats as an emergency
                flag. Do not wait for the rest of the workup. In a production implementation, the
                safety gate would attach the workup collected so far and use your location, with
                consent, to find a verified partner or nearby emergency clinics that treat your
                species.
              </p>
              {verdict?.redFlags.length ? (
                <div className="review">
                  <div className="reviewrow">
                    <span>Safety flags</span>
                    <strong>{verdict.redFlags.join(", ")}</strong>
                  </div>
                </div>
              ) : null}
              <div className="clinics">
                <div className="clinic">
                  <div>
                    <strong>Nearest verified emergency option</strong>
                    <small>Live clinic data connects here in production.</small>
                  </div>
                  <span>→</span>
                </div>
                <div className="clinic">
                  <div>
                    <strong>Three nearest open clinics</strong>
                    <small>Species-filtered · open now · distance · phone · directions.</small>
                  </div>
                  <span>→</span>
                </div>
              </div>
            </div>
            <div className="actions">
              <button className="btn ghost" onClick={() => window.location.reload()}>
                Start a new triage
              </button>
              <button className="btn danger" onClick={goEmergency}>
                Find emergency care →
              </button>
            </div>
          </>
        )
      }
      if (
        verdict &&
        (verdict.disposition === 2 ||
          (verdict.disposition == null &&
            (verdict.escalateToVet || verdict.urgency === "URGENT" || verdict.urgency === "ROUTINE")))
      ) {
        return (
          <>
            <p className="eyebrow">Disposition 2 · Veterinary pathway</p>
            <h2>A veterinary conversation may be the right next step.</h2>
            <div className="result vet">
              <div className="tag">Platform telemedicine pathway</div>
              <h3>Your workup is ready to continue.</h3>
              <p>
                The concern you described can be carried into a veterinary handoff.{" "}
                {verdict.coverageState
                  ? `Telemedicine eligibility was checked for this workup: ${verdict.coverageState} is one of the states where our platform veterinarians can see patients.`
                  : "Telemedicine eligibility is confirmed at booking, where your state is verified before the visit is offered."}{" "}
                The attending veterinarian receives the structured workup and transcript context.
              </p>
              <div className="review">
                <div className="reviewrow">
                  <span>What happens next</span>
                  <strong>Coverage checked → book your visit</strong>
                </div>
                <div className="reviewrow">
                  <span>Workup</span>
                  <strong>Attached to the veterinary handoff</strong>
                </div>
                {verdict?.redFlags.length ? (
                  <div className="reviewrow">
                    <span>Safety flags</span>
                    <strong>{verdict.redFlags.join(", ")}</strong>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="actions">
              <button className="btn ghost" onClick={() => window.location.reload()}>
                Start over
              </button>
              <button className="btn" onClick={goBook}>
                Continue to vet visit →
              </button>
            </div>
          </>
        )
      }
      if (
        verdict &&
        verdict.disposition === 1 &&
        (verdict.pathway === "local_clinic_list" ||
          verdict.pathway === "find_species_vet" ||
          verdict.pathway === "wildlife_rehabilitator")
      ) {
        // Disposition 1 with a local pathway: the concern needed a vet,
        // but telemedicine cannot be offered for this user — the state
        // is outside the covered set, or the species is one the
        // platform's telemedicine vets don't treat (architecture §2
        // rules 2 and 4). The document's answer is the local clinic
        // list, not a booking door the gate would refuse.
        return (
          <>
            <p className="eyebrow">Disposition 1 · Comfort &amp; guidance</p>
            <h2>This one is best handled in person, locally.</h2>
            <div className="result comfort">
              <div className="tag">Local care pathway</div>
              <h3>Telemedicine isn&apos;t available for this workup.</h3>
              <p>
                {verdict.pathway === "find_species_vet"
                  ? "Our platform veterinarians see dogs and cats by telemedicine. For this species, the next step is a veterinarian who treats them — the directory lists local practices you can contact directly."
                  : verdict.pathway === "wildlife_rehabilitator"
                    ? "Wildlife is routed to a licensed rehabilitator, not a clinic. The directory is the place to find local help for an injured or orphaned wild animal."
                    : `Telemedicine cannot be offered where our veterinarians are not licensed${verdict.coverageState ? ` — and ${verdict.coverageState} is outside the states they cover` : ""}. The next step is a local veterinarian: the directory lists practices near you that you can contact directly.`}
              </p>
              <div className="review">
                <div className="reviewrow">
                  <span>What happens next</span>
                  <strong>Find a local vet → contact them directly</strong>
                </div>
                <div className="reviewrow">
                  <span>Workup</span>
                  <strong>Saved to this session for the visit</strong>
                </div>
                {verdict?.redFlags.length ? (
                  <div className="reviewrow">
                    <span>Safety flags</span>
                    <strong>{verdict.redFlags.join(", ")}</strong>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="actions">
              <button className="btn ghost" onClick={() => window.location.reload()}>
                Start over
              </button>
              <button className="btn ghost" onClick={continueWorkup}>
                Continue workup
              </button>
              <button className="btn" onClick={goLocal}>
                Find a vet near you →
              </button>
            </div>
          </>
        )
      }
      return (
        <>
          <p className="eyebrow">Disposition 1 · Comfort &amp; guidance</p>
          <h2>Start with grounded guidance.</h2>
          <div className="result comfort">
            <div className="tag">Information + monitoring pathway</div>
            <h3>Your next step starts here.</h3>
            <p>
              This prototype has not diagnosed your pet. In production, a veterinary-reviewed source
              library would provide the answer, with clear monitoring steps and observable triggers
              for escalation. Every answer would end with one next action.
            </p>
            <div className="review">
              <div className="reviewrow">
                <span>Continue</span>
                <strong>Ask the next focused question</strong>
              </div>
              <div className="reviewrow">
                <span>Escalation</span>
                <strong>Talk to a vet if a concerning change appears</strong>
              </div>
            </div>
          </div>
          <div className="actions">
            <button className="btn ghost" onClick={() => window.location.reload()}>
              Start over
            </button>
            <button className="btn" onClick={continueWorkup}>
              Continue workup →
            </button>
          </div>
        </>
      )
    },
  ]

  return (
    <div className="etriage-onboard">
      <div className="app">
        <div className="container appgrid">
          <aside className="rail">
            <div className="rail-title">Your e-Triage path</div>
            <div className="steps" id="steps">
              {STEPS.map((s, i) => (
                <div
                  key={s[0]}
                  className={`step${i === step ? " active" : ""}${i < step ? " done" : ""}`}
                >
                  <span className="dot">{i < step ? "✓" : s[0]}</span>
                  <span>{s[1]}</span>
                </div>
              ))}
            </div>
          </aside>

          <section className="maincard">
            <div className="progressbar">
              <i id="progress" style={{ width: `${(step / (STEPS.length - 1)) * 100}%` }}></i>
            </div>
            <div className="topline">
              <span id="stepLabel">{STEPS[step][1]}</span>
              <span id="stepCount">{`${STEPS[step][0]} / ${String(STEPS.length).padStart(2, "0")}`}</span>
            </div>
            <div className="screen" id="screen">
              {screens[step]()}
            </div>
          </section>

          <aside className="side">
            <div className="always">
              <div className="mini">Always available</div>
              <button
                id="vetJump"
                onClick={() => router.push("/book/vet/book")}
              >
                Talk to a vet
              </button>
              <button
                className="emergency"
                id="emergencyJump"
                onClick={() => {
                  set({ emergency: true })
                  setStep(7)
                }}
              >
                This is an emergency
              </button>
            </div>
            <div className="sidecard">
              <h3>What this is.</h3>
              <p>
                A guided AI-assisted intake and navigation experience. It does not diagnose,
                prescribe, or replace a veterinary examination.
              </p>
            </div>
            <div className="chatnote">
              <div className="mini">One question at a time</div>
              <p>
                Your answers build a workup progressively. Information you do not provide can remain
                “not provided.”
              </p>
            </div>
          </aside>
        </div>
      </div>

      <div className={`modal${modalOpen ? " open" : ""}`} id="modal">
        <div className="modalbox">
          <p className="eyebrow">Before you continue</p>
          <h2>Let&apos;s keep this simple.</h2>
          <p>
            This prototype demonstrates the e-Triage page shell, stepper, question flow, safety
            interruption, workup review, and disposition screens. A production clinical
            implementation must connect the safety gate, veterinary-approved source library,
            state/licensure rules, live clinic availability, consent, secure records, and
            telemedicine booking.
          </p>
          <div className="modal-actions">
            <button className="btn" id="modalClose" onClick={() => setModalOpen(false)}>
              Continue
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
