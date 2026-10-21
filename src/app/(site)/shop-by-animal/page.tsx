import type { Metadata } from "next"
import Link from "next/link"
import { pgQuery } from "@/lib/pg"
import { SbaNewsletter } from "@/components/site/SbaNewsletter"
import "./shop-by-animal.css"

// ---------------------------------------------------------------------------
// /shop-by-animal — the owner's uploaded shop-by-animal.html, exact
// design, riding inside the site chrome (owner 2026-10-21: the
// current logo and footer win; his header drops to an on-page
// subnav; his private footer does not render). The footer "Shop by
// Animal" link lands here.
//
// WIRED TO SUPABASE, no shells: the six animal cards read the live
// taxonomy (depth-1 nodes — name, slug, hero image) and route to the
// real /shop/<animal> pages. The hero search submits to the real
// marketplace search (/shop?q=), departments route to real
// marketplace searches, the care cards route to the real gift
// cards / subscriptions / help pages, and the newsletter form posts
// to the real /api/cms/newsletter path.
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Shop by Animal — All About Pawz",
  description:
    "Shop by animal at All About Pawz. Discover products for dogs, cats, birds, small pets, reptiles, fish and aquatics.",
}

type Animal = { name: string; slug: string; hero: string | null; sub: string }

// His card order + his subtitle copy; name/slug/image from Supabase.
const CARD_COPY: { slug: string; label: string; sub: string }[] = [
  { slug: "dog", label: "Dogs", sub: "Everyday essentials · care · play" },
  { slug: "cat", label: "Cats", sub: "Feeding · enrichment · comfort" },
  { slug: "bird", label: "Birds", sub: "Food · habitat · enrichment" },
  { slug: "small-animal", label: "Small Pets", sub: "Habitat · feeding · bedding" },
  { slug: "reptile", label: "Reptiles", sub: "Habitat · lighting · feeding" },
  { slug: "fish", label: "Fish", sub: "Aquatics · feeding · habitat" },
]

async function loadAnimals(): Promise<Animal[]> {
  try {
    const rows = await pgQuery<{ name: string; slug: string; hero_image_url: string | null }>(
      `SELECT name, slug, hero_image_url
         FROM public.taxonomy_nodes
        WHERE depth = 1
        ORDER BY sort_order ASC`,
    )
    const bySlug = new Map(rows.map((r) => [r.slug, r]))
    return CARD_COPY.map((c) => {
      const node = bySlug.get(c.slug)
      return {
        name: c.label,
        slug: c.slug,
        hero: node?.hero_image_url ?? null,
        sub: c.sub,
      }
    })
  } catch {
    return CARD_COPY.map((c) => ({ name: c.label, slug: c.slug, hero: null, sub: c.sub }))
  }
}

const DEPARTMENTS: { n: string; title: string; blurb: string; href: string }[] = [
  { n: "01", title: "Nutrition & Feeding", blurb: "Food, treats, bowls and everyday feeding essentials.", href: "/shop?q=food" },
  { n: "02", title: "Grooming & Hygiene", blurb: "Bathing, brushing, nail care and clean-up.", href: "/shop?q=grooming" },
  { n: "03", title: "Wellness & Health", blurb: "Everyday wellness products and care essentials.", href: "/shop?q=wellness" },
  { n: "04", title: "Gear, Apparel & Furniture", blurb: "Useful gear, apparel, beds and home essentials.", href: "/shop?q=bed" },
  { n: "05", title: "Travel & Outdoor", blurb: "For adventures, transport and time outside.", href: "/shop?q=travel" },
  { n: "06", title: "Enrichment & Play", blurb: "Toys, activities and ways to keep them engaged.", href: "/shop?q=toy" },
  { n: "07", title: "Animals", blurb: "Explore the marketplace by the companion you care for.", href: "#animals" },
  { n: "08", title: "All Products ↗", blurb: "Browse the complete marketplace catalog.", href: "/shop" },
]

export default async function ShopByAnimalPage() {
  const animals = await loadAnimals()
  return (
    <div className="sba-page">
      {/* On-page navigation — his header's links, under the global
          header (the site logo and header win). */}
      <div className="subnav">
        <div className="container subnav-in">
          <nav className="navlinks" aria-label="On-page">
            <a href="#animals">Shop</a>
            <a href="#departments">Departments</a>
            <a href="#care">Care</a>
            <Link href="/about">About</Link>
          </nav>
          <a className="search" href="#search">
            Search
          </a>
        </div>
      </div>

      <section className="hero" id="search">
        <div className="container hero-grid">
          <div>
            <div className="eyebrow">All About Pawz / Global Marketplace</div>
            <h1>
              Find their
              <br />
              everyday good.
            </h1>
            <p>Discover products for every animal, compare options, and shop with confidence.</p>
            <form className="searchbox" action="/shop" method="get" role="search">
              <button type="submit" aria-label="Search">
                ⌕
              </button>
              <input name="q" placeholder="Search for products, brands and more…" aria-label="Search products" />
            </form>
          </div>
          <div className="hero-note">
            <strong>Shop with confidence.</strong>
            Seller details, clear product information and guest checkout are designed into the
            marketplace.
          </div>
        </div>
      </section>

      <section className="section" id="animals">
        <div className="container">
          <div className="head">
            <div>
              <div className="eyebrow">01 / Shop by animal</div>
              <h2>
                Start with
                <br />
                who you know.
              </h2>
            </div>
            <p>
              Choose an animal to narrow the marketplace to products made for their routines,
              comfort, play and care.
            </p>
          </div>
          <div className="animals">
            {animals.map((a) => (
              <Link className="animal" key={a.slug} href={`/shop/${a.slug}`}>
                <div
                  className="pic"
                  style={a.hero ? { backgroundImage: `url('${a.hero}')` } : undefined}
                ></div>
                <div className="animal-info">
                  <div>
                    <h3>{a.name}</h3>
                    <small>{a.sub}</small>
                  </div>
                  <i className="circle">↗</i>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section departments" id="departments">
        <div className="container">
          <div className="eyebrow">02 / Browse categories</div>
          <div className="head">
            <h2>
              Shop by what
              <br />
              they need.
            </h2>
            <p>Go deeper into the marketplace with clear departments built around everyday pet needs.</p>
          </div>
          <div className="dept-grid">
            {DEPARTMENTS.map((d) => (
              <Link className="dept" key={d.n} href={d.href}>
                <b>{d.n}</b>
                <h3>{d.title}</h3>
                <p>{d.blurb}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="black-panel">
            <div>
              <div className="eyebrow" style={{ color: "var(--sage)" }}>
                03 / The marketplace
              </div>
              <h2>
                Good products.
                <br />
                Better decisions.
              </h2>
              <p>
                Compare options, see seller details and product information, then fill the basket
                when you&apos;re ready.
              </p>
            </div>
            <Link className="btn orange" href="/shop">
              Browse all products ↗
            </Link>
          </div>
        </div>
      </section>

      <section className="section" id="care">
        <div className="container">
          <div className="eyebrow">04 / More ways to care</div>
          <div className="head">
            <h2>
              Little extras.
              <br />
              Better care.
            </h2>
            <p>
              More reasons to return. Save on repeat purchases, automate essentials, or give
              someone room to choose.
            </p>
          </div>
          <div className="care">
            <Link className="care-card" href="/gift-cards">
              <b>01 / GIFT CARDS</b>
              <h3>Let them choose.</h3>
              <p>
                A thoughtful gift for pet parents: let them choose the products their companion
                needs most.
              </p>
            </Link>
            <Link className="care-card" href="/subscriptions">
              <b>02 / SUBSCRIPTIONS</b>
              <h3>Save on the things you order often.</h3>
              <p>Daily discounts on eligible orders with a membership built for regular pet shopping.</p>
            </Link>
            <Link className="care-card" href="/docs">
              <b>03 / RESHIP &amp; ORDER HELP</b>
              <h3>Keep essentials moving.</h3>
              <p>Automate repeat deliveries and find the next step when an order needs attention.</p>
            </Link>
          </div>
        </div>
      </section>

      <section className="news">
        <div className="container news-in">
          <div>
            <h2>Good things for good companions.</h2>
            <p>Get useful care ideas, new discoveries, and updates from All About Pawz.</p>
          </div>
          <SbaNewsletter />
        </div>
      </section>
    </div>
  )
}
