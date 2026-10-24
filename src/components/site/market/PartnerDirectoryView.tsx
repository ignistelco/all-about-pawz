"use client"

// ---------------------------------------------------------------------------
// PartnerDirectoryView — /partners/directory, converted from the uploaded
// partner_discovery.html ("Go Live & Discover") on the established
// pattern: the reference's sections in its scoped stylesheet, wrapped by
// the global site chrome. The reference's six demo profiles do NOT
// survive — the server page assembles cards from real records only:
// approved seller shops (the /seller/[slug] public rule), the house's
// grooming locations, and veterinary partners when a public vet source
// exists (none does yet, so the vet tab carries an honest join/book
// card instead of invented clinics). Save hearts are a local shortlist,
// exactly as the reference behaves; every card CTA routes to the real
// profile/booking destination.
// ---------------------------------------------------------------------------

import Link from "next/link"
import { useMemo, useRef, useState } from "react"

export type DirectoryKind = "seller" | "vet" | "groomer"

/** The complete contact record every listed partner carries (the
 *  directory's listing rule — lib/partners/completeness). Present on
 *  every card: a partner without all four fields never reaches the view. */
export type DirectoryContact = {
  email: string
  website: string
  phone: string
  address: string
}

export type DirectoryCard = {
  id: string
  kind: DirectoryKind
  name: string
  sub: string
  city: string
  desc: string
  tags: string[]
  pill: string
  live: boolean
  rating: number | null
  ratingCount: number
  footNote: string
  cta: string
  href: string
  coverImage: string | null
  verified: boolean
  contact?: DirectoryContact | null
}

const KIND_LABEL: Record<DirectoryKind, string> = {
  seller: "Seller",
  vet: "Veterinarian",
  groomer: "Groomer",
}

const TABS: { key: DirectoryKind | "all"; label: string }[] = [
  { key: "all", label: "Everything" },
  { key: "seller", label: "Live sellers" },
  { key: "vet", label: "Veterinarians" },
  { key: "groomer", label: "Groomers" },
]

export function PartnerDirectoryView({ cards }: { cards: DirectoryCard[] }) {
  const [kind, setKind] = useState<DirectoryKind | "all">("all")
  const [q, setQ] = useState("")
  const [loc, setLoc] = useState("")
  const [spec, setSpec] = useState("")
  const [avail, setAvail] = useState("")
  const [sort, setSort] = useState("featured")
  const [saved, setSaved] = useState<Set<string>>(new Set())
  const [toastMsg, setToastMsg] = useState("")
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const discoverRef = useRef<HTMLElement | null>(null)

  const toast = (msg: string) => {
    setToastMsg(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastMsg(""), 2500)
  }

  const specialties = useMemo(
    () => [...new Set(cards.flatMap((c) => c.tags))].sort((a, b) => a.localeCompare(b)),
    [cards],
  )

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase()
    const place = loc.trim().toLowerCase()
    const list = cards.filter((c) => {
      if (kind !== "all" && c.kind !== kind) return false
      const text = `${c.name} ${c.sub} ${c.city} ${c.tags.join(" ")}`.toLowerCase()
      if (term && !text.includes(term)) return false
      if (place && !c.city.toLowerCase().includes(place)) return false
      if (spec && !c.tags.some((t) => t.toLowerCase() === spec.toLowerCase())) return false
      if (avail === "live" && !c.live) return false
      if (avail === "booking" && c.kind === "seller" && !c.live && c.footNote === "") return false
      return true
    })
    const sorted = [...list]
    if (sort === "rating")
      sorted.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || b.ratingCount - a.ratingCount)
    if (sort === "name") sorted.sort((a, b) => a.name.localeCompare(b.name))
    return sorted
  }, [cards, kind, q, loc, spec, avail, sort])

  const toggleSave = (c: DirectoryCard) => {
    setSaved((prev) => {
      const next = new Set(prev)
      if (next.has(c.id)) {
        next.delete(c.id)
        toast("Removed from your shortlist")
      } else {
        next.add(c.id)
        toast("Saved to your shortlist")
      }
      return next
    })
  }

  const goLive = () => {
    setKind("seller")
    setAvail("live")
    discoverRef.current?.scrollIntoView({ behavior: "smooth" })
  }

  return (
    <div className="partner-directory">
      <section className="hero">
        <div className="wrap herogrid">
          <div>
            <div className="eyebrow">ALL ABOUT PAWZ / LIVE &amp; LOCAL</div>
            <h1>
              Good care starts
              <br />
              with <em>the right people.</em>
            </h1>
            <p>
              Meet independent pet businesses, discover veterinary care, find a groomer, and tune
              into sellers going live. Explore their services, understand what they offer, and
              choose what fits your animal.
            </p>
            <div className="actions">
              <a className="btn teal" href="#discover">
                Find your people ↗
              </a>
              <button className="btn outline" onClick={goLive}>
                🔴 See who&apos;s live
              </button>
            </div>
            <div className="trust">
              <span>Profiles and service details</span>
              <span>Compare before you contact</span>
              <span>Built around pet wellbeing</span>
            </div>
          </div>
          <div className="heroimg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=1200&q=85"
              alt="Golden retriever outdoors"
            />
            <div className="stamp">
              <strong>Local knowledge. Real relationships.</strong>
              <small>Find support for every stage of their life.</small>
            </div>
          </div>
        </div>
      </section>

      <div className="tabsbar">
        <div className="wrap tabs">
          <span>I&apos;M LOOKING FOR</span>
          {TABS.map((t) => (
            <button
              key={t.key}
              className={`tab${kind === t.key ? " active" : ""}`}
              onClick={() => setKind(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <section className="section" id="discover" ref={discoverRef}>
        <div className="wrap">
          <div className="sectionhead">
            <div>
              <div className="eyebrow">DISCOVER THE COMMUNITY</div>
              <h2>
                Find the right <em>fit.</em>
              </h2>
              <p>Search by name, service, specialty, or location. Refine the results to fit your needs.</p>
            </div>
            <a className="btn outline" href="#safety">
              Choosing with confidence ↗
            </a>
          </div>

          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault()
              discoverRef.current?.scrollIntoView({ behavior: "smooth" })
            }}
          >
            <div className="field">
              <label htmlFor="dirQ">Search</label>
              <input id="dirQ" placeholder="Name, service, specialty…" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="dirLoc">Location</label>
              <input id="dirLoc" placeholder="City or ZIP" value={loc} onChange={(e) => setLoc(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="dirSpec">Specialty</label>
              <select id="dirSpec" value={spec} onChange={(e) => setSpec(e.target.value)}>
                <option value="">All specialties</option>
                {specialties.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="dirAvail">Availability</label>
              <select id="dirAvail" value={avail} onChange={(e) => setAvail(e.target.value)}>
                <option value="">Any availability</option>
                <option value="live">Live now</option>
                <option value="booking">Accepting bookings</option>
              </select>
            </div>
            <button className="btn dark" type="submit">
              Search results ↗
            </button>
          </form>

          <div className="results">
            <strong aria-live="polite">
              Showing {visible.length}{" "}
              {visible.length === 1 ? "community profile" : "community profiles"}
            </strong>
            <label>
              Sort by{" "}
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="featured">Recommended</option>
                <option value="rating">Rating</option>
                <option value="name">Name A–Z</option>
              </select>
            </label>
          </div>

          {visible.length > 0 || kind === "vet" ? (
            <div className="cards">
              {visible.map((c) => {
                const isSaved = saved.has(c.id)
                return (
                  <article className="card" key={c.id}>
                    <div className="cover">
                      {c.coverImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.coverImage} alt="" />
                      ) : (
                        <span className="initial" aria-hidden="true">
                          {c.name.trim().charAt(0).toUpperCase()}
                        </span>
                      )}
                      <span className={`pill${c.live ? " live" : ""}`}>{c.live ? "🔴 LIVE NOW" : c.pill}</span>
                      <button
                        className={`heart${isSaved ? " saved" : ""}`}
                        aria-label={`Save ${c.name}`}
                        aria-pressed={isSaved}
                        onClick={() => toggleSave(c)}
                      >
                        {isSaved ? "♥" : "♡"}
                      </button>
                    </div>
                    <div className="body">
                      <div className="identity">
                        <span className="avatar" aria-hidden="true">
                          {c.name.trim().charAt(0).toUpperCase()}
                        </span>
                        <div className="name">
                          <h3>
                            {c.name} {c.verified && <span style={{ color: "var(--teal)" }}>✓</span>}
                          </h3>
                          <p>{c.sub}</p>
                        </div>
                      </div>
                      {c.rating != null ? (
                        <div className="rating">
                          <b>★</b> {c.rating.toFixed(1)}{" "}
                          <span>
                            ({c.ratingCount} review{c.ratingCount === 1 ? "" : "s"}) · {KIND_LABEL[c.kind]}
                          </span>
                        </div>
                      ) : (
                        <div className="rating">
                          <span>{KIND_LABEL[c.kind]}</span>
                        </div>
                      )}
                      <p className="desc">{c.desc}</p>
                      {c.contact && (
                        <div className="contact">
                          <span>{c.contact.address}</span>
                          <a href={`tel:${c.contact.phone.replace(/[^+\d]/g, "")}`}>
                            {c.contact.phone}
                          </a>
                          {c.contact.email && (
                            <a href={`mailto:${c.contact.email}`}>{c.contact.email}</a>
                          )}
                          <a
                            href={
                              /^https?:\/\//i.test(c.contact.website)
                                ? c.contact.website
                                : `https://${c.contact.website}`
                            }
                            target="_blank"
                            rel="noreferrer"
                          >
                            {c.contact.website.replace(/^https?:\/\//i, "").replace(/\/$/, "")}
                          </a>
                        </div>
                      )}
                      {c.tags.length > 0 && (
                        <div className="tags">
                          {c.tags.map((t) => (
                            <span className="tag" key={t}>
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="foot">
                        <small>{c.footNote}</small>
                        <Link className="btn teal" href={c.href}>
                          {c.cta}
                        </Link>
                      </div>
                    </div>
                  </article>
                )
              })}
              {kind === "vet" && (
                <article className="info-card">
                  <div className="eyebrow">VETERINARY PARTNERS</div>
                  <h3>Vets are joining the directory now.</h3>
                  <p>
                    Licensed veterinary partners are being onboarded and verified. Book a vet
                    visit today, or join the directory as a veterinary partner.
                  </p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <Link className="btn teal" href="/book/vet">
                      Book a vet visit ↗
                    </Link>
                    <Link className="btn outline" href="/veterinary-partners">
                      Become a partner
                    </Link>
                  </div>
                </article>
              )}
            </div>
          ) : (
            <div className="empty">
              <strong>No matching profiles found.</strong>
              <br />
              Try a broader search or remove one filter.
            </div>
          )}
        </div>
      </section>

      <section className="features">
        <div className="wrap featuregrid">
          <div className="feature">
            <div className="ico">◉</div>
            <div>
              <h3>Explore beyond the listing</h3>
              <p>Review services, specialties, business details, and ways to get in touch.</p>
            </div>
          </div>
          <div className="feature">
            <div className="ico">↗</div>
            <div>
              <h3>Watch sellers go live</h3>
              <p>Catch product demos, ask questions, and learn how items are made or used.</p>
            </div>
          </div>
          <div className="feature">
            <div className="ico">♡</div>
            <div>
              <h3>Save your shortlist</h3>
              <p>Keep interesting profiles close while you compare options for your animal.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="safety" id="safety">
        <div className="wrap safetybox">
          <div>
            <div className="eyebrow">A THOUGHTFUL NEXT STEP</div>
            <h2 style={{ fontSize: 30, margin: "7px 0" }}>
              Choose with <em>confidence.</em>
            </h2>
            <p>
              Review credentials, service boundaries, location, and policies directly with each
              provider. Marketplace listings are a starting point — not a substitute for confirming
              qualifications or determining what care your pet needs. For urgent symptoms, contact
              an emergency veterinary provider.
            </p>
          </div>
          <div className="safetyicon">✓</div>
        </div>
      </section>

      <div className={`toast${toastMsg ? " show" : ""}`} role="status">
        {toastMsg}
      </div>
    </div>
  )
}
