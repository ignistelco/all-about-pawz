"use client"

// ---------------------------------------------------------------------------
// Marketplace — the /shop marketplace landing (Task 2, 2026-10-20; refactored
// Task 3 to share the chrome/overlay/card with the category pages).
//
// The page carries BOTH design scopes (`pawz-landing pawz-market`): the
// entire landing design system resolves from landing.css, and market.css
// adds the marketplace layer ported from the uploaded comp's FINAL state.
//
// The CHROME (utility bar → market header → streamlined footer → mobile bar
// → search panel → account drawer → toast) and the PDP quick-look overlay +
// the market product card now live in SHARED components — the exact ones the
// 422 category pages render — so /shop and every /shop/<category> page share
// one implementation (chrome.tsx / PdpOverlay.tsx / MarketProductCard.tsx).
//
// EVERY control is wired to the REAL application:
//   • products/sellers/ratings come from the LIVE Supabase catalog (pool +
//     taxonomy passed in as props from the server page — never fake data)
//   • Quick add / Add to bag = the real shared cart (useCart → /shop/bag)
//   • "Checkout as guest" = add + router.push("/shop/bag?checkout=1")
//   • the PDP overlay upgrades itself from /api/shop/pdp (the real loader
//     behind /products/[slug]) and always falls back to the pool data
//   • live subcategories route to the REAL /shop/{animal}/{group} pages
//   • search submits to /shop?q=… (the real catalog search)
//   • account = the real session drawer (portal routes + real sign-out)
//   • hamburger / Ask Pawzsly / triage = the real root-layout AI
//     (window "pawzsly:open")
//   • newsletter = POST /api/newsletter/subscribe
// ---------------------------------------------------------------------------

import React, { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import type { MarketProduct, MarketSideNode, MarketTaxonomy } from "@/lib/shop/market-data"
import { MarketChrome, useMarketChrome } from "./chrome"
import { PdpOverlay, type PdpOpenState } from "./PdpOverlay"
import { MarketProductCard } from "./MarketProductCard"
import { SIDEBAR_ICONS, matchesNode, wordsFor } from "./market-ui"

// ------------------------------- constants ---------------------------------

type IntentKey = "care" | "shop" | "question" | "learn"
type AnimalKey = "Dog" | "Cat" | "Bird" | "Reptiles" | "Small Animal"

const INTENT_DATA: Record<IntentKey, { title: string; text: string; action: string }> = {
  care: {
    title: "Let's find the right care.",
    text: "Choose a service and we'll help you find a sensible next step for your pet.",
    action: "Explore care",
  },
  shop: {
    title: "Let's shop for your animal.",
    text: "Choose an animal first, then explore products selected for their everyday needs.",
    action: "Browse the marketplace",
  },
  question: {
    title: "Start with what you've noticed.",
    text: "Pawzsly can guide you through a few questions and help identify an appropriate next step.",
    action: "Start a triage",
  },
  learn: {
    title: "Find a useful place to begin.",
    text: "Explore lessons, quick explainers, and pet-care education built around your questions.",
    action: "Explore learning",
  },
}

const ANIMAL_SHOP_HREF: Record<AnimalKey, string> = {
  Dog: "/shop/dog",
  Cat: "/shop/cat",
  Bird: "/shop/bird",
  Reptiles: "/shop/reptile",
  "Small Animal": "/shop/small-pet",
}

const ANIMAL_DATA: Record<AnimalKey, { title: string; text: string }> = {
  Dog: {
    title: "Dog essentials, thoughtfully chosen.",
    text: "Browse everyday nutrition, grooming, play, and wellness.",
  },
  Cat: {
    title: "A better world for curious cats.",
    text: "Find nutrition, litter, enrichment, grooming, and wellness essentials.",
  },
  Bird: {
    title: "Good care takes the right environment.",
    text: "Explore feed, habitat, enrichment, and accessories for birds.",
  },
  Reptiles: {
    title: "Build the right habitat.",
    text: "Explore habitat, heating, lighting, nutrition, and essential supplies.",
  },
  "Small Animal": {
    title: "Small companions, considered care.",
    text: "Browse bedding, habitat, nutrition, and enrichment essentials.",
  },
}

// Taxonomy photo-circle shortcuts — the comp's exact photography mapping.
type Shortcut = { label: string; nodeKey: string; src: string | null }
const SHORTCUTS: Shortcut[] = [
  { label: "Dogs", nodeKey: "Dogs", src: "https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Cats", nodeKey: "Cats", src: "https://images.unsplash.com/photo-1573865526739-10659fec78a5?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Birds", nodeKey: "Birds", src: "https://images.unsplash.com/photo-1552728089-57bdde30beb3?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Small Pets", nodeKey: "Small Pets", src: "https://images.unsplash.com/photo-1425082661705-1834bfd09dca?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Lizards", nodeKey: "Reptiles", src: "https://upload.wikimedia.org/wikipedia/commons/7/72/Curacao_Iguana_iguana_2021_3.jpg" },
  { label: "Fish", nodeKey: "Fish", src: "https://images.unsplash.com/photo-1535591273668-578e31182c4f?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Aquatics", nodeKey: "Aquatics", src: "https://images.unsplash.com/photo-1437622368342-7a3d73a34c8f?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Farm & Ranch", nodeKey: "Farm", src: "https://images.unsplash.com/photo-1500595046743-cd271d694d30?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Outdoor & Travel", nodeKey: "Outdoor", src: "https://images.unsplash.com/photo-1472396961693-142e6e269027?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Pet Care & Health", nodeKey: "Health", src: "https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Toys & Training", nodeKey: "Toys", src: "https://images.unsplash.com/photo-1535294435445-d7249524ef2e?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Grooming & Hygiene", nodeKey: "Grooming", src: "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Food & Treats", nodeKey: "Food", src: "https://images.unsplash.com/photo-1589924691995-400dc9ecc119?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Bedding & Crates", nodeKey: "Bedding", src: "https://images.unsplash.com/photo-1541599540903-216a46ca1dc0?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Apparel & Accessories", nodeKey: "Apparel", src: "https://images.unsplash.com/photo-1599443015574-be5fe8a05783?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "More Categories", nodeKey: "", src: null },
]

// ===========================================================================
// THE COMPONENT
// ===========================================================================

export function Marketplace({
  pool,
  taxonomy,
}: {
  pool: MarketProduct[]
  taxonomy: MarketTaxonomy
}) {
  const router = useRouter()
  const { openPawzsly } = useMarketChrome()
  const nodes = taxonomy.nodes

  // ---- landing-ported section state ----
  const [selectedIntent, setSelectedIntent] = useState<IntentKey>("care")
  const [selectedAnimal, setSelectedAnimal] = useState<AnimalKey>("Dog")

  // ---- THE MARKETPLACE state ----
  const [sideKey, setSideKey] = useState("All")
  const [sideSub, setSideSub] = useState<string | null>(null)
  const [expandedKeys, setExpandedKeys] = useState<string[]>([])
  const [marketSearch, setMarketSearch] = useState("")
  const [sort, setSort] = useState("featured")

  // ---- PDP overlay state (rendering + API live in the shared PdpOverlay) ----
  const [pdpState, setPdpState] = useState<PdpOpenState | null>(null)
  const openPdp = (item: MarketProduct, scrollTarget: "top" | "comments" = "top") => {
    setPdpState({ slug: item.slug, fallback: item, scrollTarget })
  }

  // ---- newsletter ----
  const [newsletterEmail, setNewsletterEmail] = useState("")
  const [newsletterFeedback, setNewsletterFeedback] = useState<string | null>(null)

  // ---- derived: the visible grid ----
  const activeNode = useMemo(() => nodes.find((n) => n.key === sideKey) ?? null, [nodes, sideKey])

  const visible = useMemo(() => {
    let list = pool
    if (activeNode && activeNode.key !== "All") {
      list = list.filter((p) => matchesNode(p, activeNode))
    }
    if (sideSub) {
      const words = wordsFor(sideSub)
      if (words.length > 0) {
        list = list.filter((p) => {
          const hay = `${p.name} ${p.kind} ${p.group ?? ""}`.toLowerCase()
          return words.some((w) => hay.includes(w))
        })
      }
    }
    const q = marketSearch.trim().toLowerCase()
    if (q) {
      list = list.filter((p) =>
        `${p.name} ${p.kind} ${p.group ?? ""} ${p.sellerName}`.toLowerCase().includes(q),
      )
    }
    switch (sort) {
      case "price-low":
        return [...list].sort((a, b) => a.priceCents - b.priceCents)
      case "price-high":
        return [...list].sort((a, b) => b.priceCents - a.priceCents)
      case "rating":
        return [...list].sort((a, b) => (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0))
      default:
        return list
    }
  }, [pool, activeNode, sideSub, marketSearch, sort])

  // #product-{slug} deep link on first load.
  useEffect(() => {
    const m = window.location.hash.match(/^#product-(.+)$/)
    if (!m) return
    const slug = decodeURIComponent(m[1])
    const item = pool.find((p) => p.slug === slug)
    if (item) {
      openPdp(item)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- newsletter capture (REAL POST) ----
  const handleNewsletterSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newsletterEmail || !newsletterEmail.includes("@")) return
    try {
      const r = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newsletterEmail, source: "shop" }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        setNewsletterFeedback(data?.error || "Could not subscribe right now. Please try again later.")
        return
      }
      setNewsletterFeedback("Thanks — you are on the list.")
      setNewsletterEmail("")
    } catch {
      setNewsletterFeedback("Could not subscribe right now. Please try again later.")
    }
  }

  // ---- intent / animal (landing-ported) ----
  const handleIntentAction = () => {
    if (selectedIntent === "care") {
      router.push("/book/appointment")
    } else if (selectedIntent === "question") {
      openPawzsly()
    } else if (selectedIntent === "shop") {
      document.querySelector("#products")?.scrollIntoView({ behavior: "smooth" })
    } else {
      router.push("/learn")
    }
  }

  const scrollToProducts = () => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    document.querySelector("#products")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" })
  }

  // ---- sidebar behavior ----
  const handleSideNode = (node: MarketSideNode) => {
    setSideKey(node.key)
    setSideSub(null)
    if (node.subs.length > 0) {
      setExpandedKeys((prev) => (prev.includes(node.key) ? prev : [...prev, node.key]))
    }
    scrollToProducts()
  }

  const handleSideSub = (node: MarketSideNode, sub: { label: string; href: string | null }) => {
    if (sub.href) {
      // REAL category page (live taxonomy node).
      router.push(sub.href)
      return
    }
    setSideKey(node.key)
    setSideSub(sub.label)
    scrollToProducts()
  }

  const handleShortcut = (s: Shortcut) => {
    if (!s.nodeKey) {
      // "More Categories" — jump to the taxonomy browser (the sidebar).
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      document.querySelector(".category-sidebar")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" })
      return
    }
    setSideKey(s.nodeKey)
    setSideSub(null)
    const node = nodes.find((n) => n.key === s.nodeKey)
    if (node && node.subs.length > 0) {
      setExpandedKeys((prev) => (prev.includes(node.key) ? prev : [...prev, node.key]))
    }
    scrollToProducts()
  }

  // =========================================================================
  // RENDER
  // =========================================================================

  const shortcutLabel = (nodeKey: string) => nodes.find((n) => n.key === nodeKey)?.label ?? nodeKey

  return (
    <MarketChrome>
      {/* HERO — ported from the landing */}
      <section className="hero">
        <div className="container herogrid">
          <div className="herocopy">
            <div className="kicker">
              <span className="dot"></span>
              <span className="eyebrow">The connected pet-care experience</span>
            </div>
            <h1>
              Every part of their world.
              <br />
              <em>One better place.</em>
            </h1>
            <p className="lede">
              Find the right care, the right products, and the right answers for the animals
              who make your life better.
            </p>
            <div className="actions">
              <a className="btn primary" href="#products">
                Shop the marketplace <span>↗</span>
              </a>
              <button className="btn quiet" id="heroAsk" onClick={openPawzsly}>
                Ask Pawzsly <span>✳</span>
              </button>
            </div>
            <div className="proof">
              <span className="proofmark">✳</span>
              <div>
                <strong>Care that connects the dots.</strong>Shop, book, learn, and get guidance
                in one place.
              </div>
            </div>
          </div>
          <div>
            <img
              className="heroimg"
              src="https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=1500&q=88"
              alt="Golden dog looking toward the camera"
              referrerPolicy="no-referrer"
            />
            <div className="caption">
              <span>For the life you share</span>
              <span>01 / The All About Pawz marketplace</span>
            </div>
          </div>
        </div>
      </section>

      {/* INTENT SECTION (TEAL) */}
      <section className="intent" id="start">
        <div className="container">
          <div className="intenthead">
            <h2>What brings you here today?</h2>
            <p>Start with what you need. We&apos;ll shape the next step around you.</p>
          </div>
          <div className="intentgrid" role="group" aria-label="Choose what you need">
            {(
              [
                { key: "care", num: "01", strong: "I need care", small: "Grooming, veterinary services, appointments" },
                { key: "shop", num: "02", strong: "I'm shopping", small: "Find essentials for your animal" },
                { key: "question", num: "03", strong: "I have a concern", small: "Start guided pet-care triage" },
                { key: "learn", num: "04", strong: "I want to learn", small: "Clear answers, useful lessons, better care" },
              ] as { key: IntentKey; num: string; strong: string; small: string }[]
            ).map((c) => (
              <button
                key={c.key}
                className="intentcard"
                aria-pressed={selectedIntent === c.key}
                onClick={() => setSelectedIntent(c.key)}
              >
                <span className="intentnum">{c.num}</span>
                <span>
                  <strong>{c.strong}</strong>
                  <small>{c.small}</small>
                </span>
                <span className="arrow">↗</span>
              </button>
            ))}
          </div>
          <div className="intentresult" aria-live="polite">
            <div>
              <strong>{INTENT_DATA[selectedIntent].title}</strong>
              <p>{INTENT_DATA[selectedIntent].text}</p>
            </div>
            <button className="btn" id="intentAction" onClick={handleIntentAction}>
              {INTENT_DATA[selectedIntent].action} <span>↗</span>
            </button>
          </div>
        </div>
      </section>

      {/* SHOP BY ANIMAL — cards route to the REAL department pages */}
      <section className="content section" id="shop">
        <div className="container">
          <div className="sectionhead">
            <div>
              <div className="eyebrow">A world of their own</div>
              <h2>
                Shop by <em>animal.</em>
              </h2>
            </div>
            <p>
              Different animals. Different needs. A more thoughtful way to find what belongs in
              their world.
            </p>
          </div>

          <div className="animals" role="group" aria-label="Shop by animal">
            {(
              [
                { key: "Dog", img: "https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=650&q=80", alt: "Golden retriever", note: "Food · Walk · Play · Care" },
                { key: "Cat", img: "https://images.unsplash.com/photo-1573865526739-10659fec78a5?auto=format&fit=crop&w=650&q=80", alt: "Cat looking toward camera", note: "Nutrition · Litter · Enrichment" },
                { key: "Bird", img: "https://images.unsplash.com/photo-1552728089-57bdde30beb3?auto=format&fit=crop&w=650&q=80", alt: "Colorful parrot", note: "Feed · Habitat · Enrichment" },
                { key: "Reptiles", img: "https://images.unsplash.com/photo-1535591273668-578e31182c4f?auto=format&fit=crop&w=650&q=80", alt: "Green iguana", note: "Habitat · Heat · Nutrition" },
                { key: "Small Animal", img: "https://images.unsplash.com/photo-1425082661705-1834bfd09dca?auto=format&fit=crop&w=650&q=80", alt: "Small hamster", note: "Bedding · Habitat · Feed" },
              ] as { key: AnimalKey; img: string; alt: string; note: string }[]
            ).map((a) => (
              <button
                key={a.key}
                className="animal"
                aria-pressed={selectedAnimal === a.key}
                onClick={() => setSelectedAnimal(a.key)}
              >
                <div className="animalimg">
                  <img src={a.img} alt={a.alt} referrerPolicy="no-referrer" />
                </div>
                <div className="animalname">
                  <strong>{a.key === "Small Animal" ? "Small animal" : a.key}</strong>
                  <span>↗</span>
                </div>
                <div className="animalnote">{a.note}</div>
              </button>
            ))}
          </div>

          <div className="animalfeedback" aria-live="polite">
            <div>
              <strong>{ANIMAL_DATA[selectedAnimal].title}</strong>{" "}
              <span>{ANIMAL_DATA[selectedAnimal].text}</span>
            </div>
            <Link href={ANIMAL_SHOP_HREF[selectedAnimal]} id="animalLink">
              Explore {selectedAnimal.toLowerCase()} →
            </Link>
          </div>
        </div>
      </section>

      {/* STORY / PAWZSLY SECTION (SAGE) */}
      <section className="content section story" id="pawzsly">
        <div className="container storygrid">
          <div className="storyintro">
            <div className="eyebrow">More than a chatbot</div>
            <h2>
              Less searching.
              <br />
              <em>More understanding.</em>
            </h2>
            <p>
              Pawzsly connects the question you have with a next step that makes sense—whether
              that&apos;s a care professional, a product, or a trusted lesson.
            </p>
            <button className="btn primary" id="storyAsk" onClick={openPawzsly}>
              Meet Pawzsly <span>↗</span>
            </button>
          </div>
          <div className="steps">
            {[
              { no: "01 / ASK", h: "Start with the real question.", p: "Describe what you need in your own words. You don't have to know which service or category to look for first." },
              { no: "02 / UNDERSTAND", h: "Get a clearer path forward.", p: "Use guided prompts to add context about your animal and what you're trying to solve." },
              { no: "03 / CONNECT", h: "Move from answer to action.", p: "Continue to relevant products, learning resources, or available care options without starting over." },
              { no: "04 / CONTINUE", h: "Keep the bigger picture in view.", p: "A connected experience can make each visit more useful as your pet's needs change." },
            ].map((s) => (
              <article className="step" key={s.no}>
                <span className="stepno">{s.no}</span>
                <div>
                  <h3>{s.h}</h3>
                  <p>{s.p}</p>
                </div>
                <span className="stepmark">↗</span>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* DARK TRIAGE SECTION */}
      <section className="content section dark">
        <div className="container featuregrid">
          <div className="featurephoto">
            <img
              src="https://images.unsplash.com/photo-1583337130417-3346a1be7dee?auto=format&fit=crop&w=1200&q=85"
              alt="Dog relaxing comfortably at home"
              loading="lazy"
              referrerPolicy="no-referrer"
            />
            <span className="stamp">Human judgment stays in the loop</span>
          </div>
          <div className="featurecopy">
            <div className="eyebrow">When the question feels bigger</div>
            <h2>
              Start a triage.
              <br />
              <em>Find the next step.</em>
            </h2>
            <p>
              When something seems off, it can be hard to know what to do first. A guided triage
              helps gather context and point toward appropriate next steps—not replace a
              veterinarian.
            </p>
            <div className="featurelist">
              <div className="featureline">
                <span className="n">01</span>
                <strong>Tell us what you&apos;re noticing</strong>
                <span>↗</span>
              </div>
              <div className="featureline">
                <span className="n">02</span>
                <strong>Add your animal&apos;s context</strong>
                <span>↗</span>
              </div>
              <div className="featureline">
                <span className="n">03</span>
                <strong>Understand possible next steps</strong>
                <span>↗</span>
              </div>
            </div>
            <button className="btn" id="triageOpen" onClick={openPawzsly}>
              Start a triage <span>↗</span>
            </button>
            <div className="disclaimer">
              URGENT? CONTACT AN EMERGENCY VETERINARY PROVIDER IMMEDIATELY.
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================
          THE MARKETPLACE — search bar, taxonomy shortcuts, catalog layout
          ================================================================ */}
      <section className="content section market-section" id="products">
        <div className="container">
          {/* Live client-side filter of the loaded pool */}
          <label className="marketplace-search">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              id="marketplaceSearch"
              placeholder="Search for products, brands and more…"
              aria-label="Search products, brands and categories"
              value={marketSearch}
              onChange={(e) => setMarketSearch(e.target.value)}
            />
          </label>

          {/* Taxonomy shortcuts — photo circles */}
          <div className="taxonomy-shortcuts" id="taxonomyShortcuts" aria-label="Featured categories">
            {SHORTCUTS.map((s) => (
              <button
                key={s.label}
                type="button"
                className="animal-shortcut"
                aria-label={s.src ? `Filter products: ${shortcutLabel(s.nodeKey)}` : "More categories"}
                onClick={() => handleShortcut(s)}
              >
                <span className="animal-circle">
                  {s.src ? (
                    <img src={s.src} alt={s.label} loading="lazy" referrerPolicy="no-referrer" />
                  ) : (
                    <span className="more-dots" aria-hidden="true">
                      •••
                    </span>
                  )}
                </span>
                <span>{s.label}</span>
              </button>
            ))}
          </div>

          <div className="catalog-layout">
            {/* CATEGORY SIDEBAR — the taxonomy browser (the nav) */}
            <aside className="category-sidebar" aria-label="Browse categories">
              <h3>Browse categories</h3>
              <div className="taxonomy-tree" id="taxonomyTree">
                {nodes.map((node) => {
                  const expanded = expandedKeys.includes(node.key)
                  const active = sideKey === node.key
                  return (
                    <div className="sidebar-group" key={node.key}>
                      <button
                        type="button"
                        className={`sidebar-category ${active ? "active" : ""}`}
                        aria-expanded={node.subs.length > 0 ? expanded : undefined}
                        onClick={() => handleSideNode(node)}
                      >
                        <span className="sidebar-left">
                          <span className="side-icon" aria-hidden="true">
                            {SIDEBAR_ICONS[node.icon] ?? SIDEBAR_ICONS.more}
                          </span>
                          <span>{node.label}</span>
                        </span>
                        {node.subs.length > 0 && <span className="side-chevron">⌄</span>}
                      </button>
                      {node.subs.length > 0 && expanded && (
                        <div className="sidebar-subitems">
                          {node.subs.map((sub) => (
                            <button
                              key={sub.label}
                              type="button"
                              className={`sidebar-subcategory ${sideSub === sub.label ? "active" : ""}`}
                              onClick={() => handleSideSub(node, sub)}
                            >
                              {sub.label}
                              {sub.productCount != null && sub.live ? (
                                ""
                              ) : null}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </aside>

            {/* CATALOG RESULTS */}
            <div className="catalog-results">
              <div className="toolbar market-toolbar">
                <div className="filters" role="group" aria-label="Filter products" />
                <label className="sortlabel">
                  Sort{" "}
                  <select
                    id="productSort"
                    aria-label="Sort products"
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option value="featured">Featured</option>
                    <option value="price-low">Price: low to high</option>
                    <option value="price-high">Price: high to low</option>
                    <option value="rating">Top rated</option>
                  </select>
                </label>
                <span className="productcount" id="productCount" aria-live="polite">
                  {visible.length} product{visible.length === 1 ? "" : "s"}
                  {activeNode && activeNode.key !== "All" ? ` · ${activeNode.label}` : ""}
                </span>
              </div>

              {visible.length > 0 ? (
                <div className="products marketgrid" id="productGrid">
                  {visible.map((p) => (
                    <MarketProductCard key={p.id} item={p} onOpen={openPdp} />
                  ))}
                </div>
              ) : (
                <div className="marketempty" role="status">
                  {pool.length === 0 ? (
                    <>
                      <p>The marketplace catalog is loading its first picks.</p>
                      <p>
                        Explore the departments:{" "}
                        <Link href="/shop/dog">Dogs</Link> · <Link href="/shop/cat">Cats</Link> ·{" "}
                        <Link href="/shop/bird">Birds</Link> · <Link href="/shop/reptile">Reptiles</Link>{" "}
                        · <Link href="/shop/small-pet">Small pets</Link> · <Link href="/shop/fish">Fish</Link>
                      </p>
                    </>
                  ) : (
                    <>
                      <p>No products match this selection yet.</p>
                      <p>
                        <button
                          type="button"
                          className="marketempty-reset"
                          onClick={() => {
                            setSideKey("All")
                            setSideSub(null)
                            setMarketSearch("")
                          }}
                        >
                          Reset the marketplace
                        </button>{" "}
                        or{" "}
                        <Link href={activeNode?.href ?? "/shop"} scroll={false}>
                          browse the full department ↗
                        </Link>
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* CARE SECTION (WHITE) — real routes */}
      <section className="content section white" id="care">
        <div className="container">
          <div className="sectionhead">
            <div>
              <div className="eyebrow">Care, connected</div>
              <h2>
                When it&apos;s time to <em>take action.</em>
              </h2>
            </div>
            <p>
              Move from discovery to a useful next step, with the right kind of support for the
              moment.
            </p>
          </div>
          <div className="servicegrid">
            <article className="service">
              <div className="servicetop">
                <span className="serviceno">01 / IN PERSON</span>
                <span className="serviceicon">✳</span>
              </div>
              <h3>Grooming that feels good.</h3>
              <p>
                Explore grooming services and appointment options, starting with Memphis and
                expanding to the wider marketplace.
              </p>
              <Link className="textlink" href="/services">
                Explore grooming <span>↗</span>
              </Link>
            </article>

            <article className="service">
              <div className="servicetop">
                <span className="serviceno">02 / VETERINARY</span>
                <span className="serviceicon">＋</span>
              </div>
              <h3>Care when you have questions.</h3>
              <p>
                Find the appropriate veterinary pathway, from general guidance to professional
                care and urgent escalation.
              </p>
              <Link className="textlink" href="/book/vet">
                Explore vet care <span>↗</span>
              </Link>
            </article>

            <article className="service">
              <div className="servicetop">
                <span className="serviceno">03 / PERSONALIZED</span>
                <span className="serviceicon">↗</span>
              </div>
              <h3>A little help choosing.</h3>
              <p>
                Use Pawzsly to navigate products, services, and education based on the question
                you came in with.
              </p>
              <button type="button" className="textlink" onClick={openPawzsly}>
                Ask Pawzsly <span>↗</span>
              </button>
            </article>
          </div>
        </div>
      </section>

      {/* LEARN BAND (ORANGE) */}
      <section className="learnband" id="learn">
        <div className="container learngrid">
          <div>
            <div className="eyebrow" style={{ color: "#171916" }}>
              Learn with purpose
            </div>
            <h2>
              Better informed.
              <br />
              <em>Better prepared.</em>
            </h2>
          </div>
          <div className="learnright">
            <p>
              Make learning a natural part of pet care—from quick answers to deeper lessons
              through the Learning Academy, Pawzsly U, and Pet Education Center.
            </p>
            <Link className="btn" href="/learn">
              Explore learning <span>↗</span>
            </Link>
          </div>
        </div>
      </section>

      {/* EDUCATION SECTION */}
      <section className="content section" id="education">
        <div className="container">
          <div className="sectionhead">
            <div>
              <div className="eyebrow">The learning ecosystem</div>
              <h2>
                Knowledge for the <em>whole journey.</em>
              </h2>
            </div>
            <p>
              Helpful information should meet people where they are, then give them a way to go
              deeper.
            </p>
          </div>
          <div className="servicegrid">
            <article className="service">
              <div className="servicetop">
                <span className="serviceno">01 / LEARNING ACADEMY</span>
                <span className="serviceicon">↗</span>
              </div>
              <h3>Learn what matters now.</h3>
              <p>Practical explainers and learning paths for everyday pet ownership.</p>
              <Link className="textlink" href="/learn">
                Explore the academy <span>↗</span>
              </Link>
            </article>

            <article className="service">
              <div className="servicetop">
                <span className="serviceno">02 / PAWZSLY U</span>
                <span className="serviceicon">↗</span>
              </div>
              <h3>Build your knowledge.</h3>
              <p>Structured lessons designed to make animal care easier to understand.</p>
              <Link className="textlink" href="/pawzsly-u">
                Explore Pawzsly U <span>↗</span>
              </Link>
            </article>

            <article className="service">
              <div className="servicetop">
                <span className="serviceno">03 / PET EDUCATION CENTER</span>
                <span className="serviceicon">↗</span>
              </div>
              <h3>Find a trusted starting point.</h3>
              <p>Browse useful guidance and discover what to ask next.</p>
              <button type="button" className="textlink" onClick={openPawzsly}>
                Ask a question <span>↗</span>
              </button>
            </article>
          </div>
        </div>
      </section>

      {/* NEWSLETTER (TEAL) — REAL POST */}
      <section className="newsletter">
        <div className="container newsinner">
          <div>
            <h2>Good things for good companions.</h2>
            <p>Get useful care ideas, new discoveries, and updates from All About Pawz.</p>
          </div>
          <form id="newsForm" onSubmit={handleNewsletterSubmit}>
            <div className="newsform">
              <input
                id="email"
                type="email"
                value={newsletterEmail}
                onChange={(e) => setNewsletterEmail(e.target.value)}
                placeholder="Your email address"
                aria-label="Your email address"
                required
              />
              <button className="btn" type="submit">
                Keep me in the loop <span>↗</span>
              </button>
            </div>
            {newsletterFeedback && (
              <div className="formfeedback" id="formFeedback" aria-live="polite">
                {newsletterFeedback}
              </div>
            )}
          </form>
        </div>
      </section>

      {/* PDP quick-look overlay — shared component (real API + pool fallback) */}
      <PdpOverlay
        state={pdpState}
        related={pool}
        onClose={() => setPdpState(null)}
        onOpenItem={(item, target) => openPdp(item as MarketProduct, target ?? "top")}
      />
    </MarketChrome>
  )
}
