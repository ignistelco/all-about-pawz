import type { Metadata } from "next"
import Link from "next/link"
import { SbaNewsletter } from "@/components/site/SbaNewsletter"
import "./shop-by-animal.css"

// ---------------------------------------------------------------------------
// /shop-by-animal — the owner's uploaded shop-by-animal.html, exact
// design, riding inside the site chrome (owner 2026-10-21: the
// current logo and footer win; his header drops to an on-page
// subnav; his private footer does not render). The footer "Shop by
// Animal" link lands here.
//
// Card images are STATIC (owner directive 2026-10-21): the photos
// from his file — the taxonomy "hero" images were product shots
// (nail-polish pens for Dogs, a krill tub for Fish) and do not run
// here. His file's reptile and fish URLs were dead (404); the two
// replacements below are live photos of the actual animals.
// Links are all real: animal cards route to the /shop/<animal>
// pages, departments route to the rebuilt category shop pages,
// the hero search submits to the marketplace search (/shop?q=),
// care cards to /gift-cards, /subscriptions, /docs, and the
// newsletter posts to the real /api/cms/newsletter path.
// ---------------------------------------------------------------------------

export const metadata: Metadata = {
  title: "Shop by Animal — All About Pawz",
  description:
    "Shop by animal at All About Pawz. Discover products for dogs, cats, birds, small pets, reptiles, fish and aquatics.",
}

// His order, his subtitle copy, his photos (static).
const ANIMALS: { name: string; slug: string; img: string; sub: string }[] = [
  {
    name: "Dogs",
    slug: "dog",
    img: "https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=1200&q=85",
    sub: "Everyday essentials · care · play",
  },
  {
    name: "Cats",
    slug: "cat",
    img: "https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?auto=format&fit=crop&w=1200&q=85",
    sub: "Feeding · enrichment · comfort",
  },
  {
    name: "Birds",
    slug: "bird",
    img: "https://images.unsplash.com/photo-1552728089-57bdde30beb3?auto=format&fit=crop&w=1200&q=85",
    sub: "Food · habitat · enrichment",
  },
  {
    name: "Small Pets",
    slug: "small-animal",
    img: "https://images.unsplash.com/photo-1548199973-03cce0bbc87b?auto=format&fit=crop&w=1200&q=85",
    sub: "Habitat · feeding · bedding",
  },
  {
    name: "Reptiles",
    slug: "reptile",
    img: "https://images.unsplash.com/photo-1591228127791-8e2eaef098d3?auto=format&fit=crop&w=1200&q=85",
    sub: "Habitat · lighting · feeding",
  },
  {
    name: "Fish",
    slug: "fish",
    img: "https://images.unsplash.com/photo-1524704654690-b56c05c78a00?auto=format&fit=crop&w=1200&q=85",
    sub: "Aquatics · feeding · habitat",
  },
]

// Departments route to the rebuilt category SHOP PAGES (owner
// directive: any category routes to its shop page — never to a
// search-results page).
const DEPARTMENTS: { n: string; title: string; blurb: string; href: string }[] = [
  { n: "01", title: "Nutrition & Feeding", blurb: "Food, treats, bowls and everyday feeding essentials.", href: "/shop/dog/dog-food" },
  { n: "02", title: "Grooming & Hygiene", blurb: "Bathing, brushing, nail care and clean-up.", href: "/shop/dog/dog-grooming-supplies" },
  { n: "03", title: "Wellness & Health", blurb: "Everyday wellness products and care essentials.", href: "/shop/dog/dog-health-wellness" },
  { n: "04", title: "Gear, Apparel & Furniture", blurb: "Useful gear, apparel, beds and home essentials.", href: "/shop/dog/dog-beds" },
  { n: "05", title: "Travel & Outdoor", blurb: "For adventures, transport and time outside.", href: "/shop/dog/dog-outdoor-travel-gear" },
  { n: "06", title: "Enrichment & Play", blurb: "Toys, activities and ways to keep them engaged.", href: "/shop/dog/dog-toys" },
  { n: "07", title: "Animals", blurb: "Explore the marketplace by the companion you care for.", href: "#animals" },
  { n: "08", title: "All Products ↗", blurb: "Browse the complete marketplace catalog.", href: "/shop" },
]

export default function ShopByAnimalPage() {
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
            {ANIMALS.map((a) => (
              <Link className="animal" key={a.slug} href={`/shop/${a.slug}`}>
                <div className="pic" style={{ backgroundImage: `url('${a.img}')` }}></div>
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
