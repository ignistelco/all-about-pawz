"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"

// ---------------------------------------------------------------------------
// SitemapExplorer — the four-level sitemap (owner redesign 2026-10-23).
//
// Card design + palette ported from the owner's mockup
// (aapawz-sitemap-redesign-fixed.html): white cards on the house palette
// (brand orange, teal, sage), serif display titles, mono micro-labels.
// Production header/footer come from the (site) layout — this component
// renders only the page body.
//
// Levels: collection card (1) → group (2) → subgroup (3) → page (4).
// Every level expands on click, so visitors drill down instead of
// scanning one flat list. The search bar is wired to EVERY page and
// article in the tree — all levels, including nested panels (the
// mockup's filter only saw top-level links): typing prunes the tree to
// matches and auto-expands the path to them; submitting the form goes
// to the first matching page's path.
// ---------------------------------------------------------------------------

export type SitemapTreeNode = {
  id: string
  label: string
  href?: string
  note?: string
  children?: SitemapTreeNode[]
}

export type SitemapCard = {
  key: string
  icon: string
  title: string
  meta: string
  keywords: string
  nodes: SitemapTreeNode[]
}

const CSS = `
.aap-sitemap{--orange:#f05a24;--ink:#111;--paper:#fff;--sage:#e8eeea;--sage2:#f2f5f2;--teal:#087f78;--teal-dark:#075d59;--line:#dfe5e1;--muted:#65716b;--serif:Georgia,'Times New Roman',serif;--mono:'Courier New',monospace;color:var(--ink);font-family:Arial,Helvetica,sans-serif}
.aap-sitemap *,.aap-sitemap *::before,.aap-sitemap *::after{box-sizing:border-box}
.aap-sitemap a{color:inherit;text-decoration:none}
.aap-sitemap main{max-width:1380px;margin:auto;padding:0 clamp(20px,5vw,72px)}
.aap-sitemap .hero{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(250px,.85fr);gap:40px;align-items:center;padding:78px 0 45px}
.aap-sitemap .eyebrow{font:700 10px var(--mono);text-transform:uppercase;letter-spacing:.16em;color:var(--orange);margin-bottom:20px}
.aap-sitemap h1,.aap-sitemap h2,.aap-sitemap h3{font-family:var(--serif);font-weight:400;letter-spacing:-.055em;margin:0}
.aap-sitemap h1{font-size:clamp(56px,7.2vw,100px);line-height:.9;max-width:800px}
.aap-sitemap h1 em{font-style:normal;color:var(--teal)}
.aap-sitemap .intro{font-size:17px;line-height:1.6;color:var(--muted);max-width:600px;margin:24px 0 0}
.aap-sitemap .hero-art{min-height:265px;border-radius:30px;background:var(--sage);position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center}
.aap-sitemap .hero-art:before{content:"";position:absolute;width:300px;height:300px;border-radius:50%;background:var(--teal);opacity:.1;right:-80px;bottom:-140px}
.aap-sitemap .orbit{position:absolute;border:1px solid rgba(8,127,120,.28);border-radius:50%;width:260px;height:170px;transform:rotate(-25deg)}
.aap-sitemap .orb{position:relative;display:grid;place-items:center;width:148px;height:148px;border-radius:50%;background:var(--orange);color:white;box-shadow:0 20px 45px #f05a2433;font-size:62px}
.aap-sitemap .art-label{position:absolute;left:22px;bottom:20px;font:700 9px var(--mono);letter-spacing:.13em;color:var(--muted)}
.aap-sitemap .search-row{display:flex;align-items:center;gap:12px;margin:15px 0 30px}
.aap-sitemap .searchbox{flex:1;display:flex;align-items:center;gap:12px;border:1px solid var(--line);border-radius:16px;padding:0 18px;background:#fff;min-height:62px;box-shadow:0 8px 30px rgba(17,17,17,.03)}
.aap-sitemap .searchbox:focus-within{border-color:var(--teal);box-shadow:0 0 0 4px rgba(8,127,120,.08)}
.aap-sitemap .searchbox span{font-size:22px;color:var(--teal)}
.aap-sitemap .searchbox input{border:0;outline:0;width:100%;font:15px Arial,sans-serif;background:transparent;color:var(--ink)}
.aap-sitemap .count{font:700 10px var(--mono);letter-spacing:.1em;color:var(--muted);white-space:nowrap}
.aap-sitemap .section-head{display:flex;align-items:end;justify-content:space-between;gap:20px;margin:0 0 17px}
.aap-sitemap .section-head h2{font-size:clamp(28px,3.5vw,43px)}
.aap-sitemap .section-head p{font-size:12px;color:var(--muted);max-width:330px;line-height:1.5;margin:0}
.aap-sitemap .grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;padding-bottom:70px;align-items:start}
.aap-sitemap .card{border:1px solid var(--line);border-radius:22px;background:#fff;overflow:hidden;transition:border-color .2s,box-shadow .2s,transform .2s;min-width:0}
.aap-sitemap .card:hover{border-color:#c4d3ca;box-shadow:0 12px 32px rgba(17,17,17,.04);transform:translateY(-2px)}
.aap-sitemap .card.open{border-color:var(--teal);box-shadow:0 12px 32px rgba(8,127,120,.08)}
.aap-sitemap .card-trigger{width:100%;border:0;background:transparent;display:grid;grid-template-columns:48px minmax(0,1fr) 35px;gap:14px;align-items:center;text-align:left;padding:21px;cursor:pointer;color:inherit}
.aap-sitemap .card-icon{width:48px;height:48px;border-radius:15px;display:grid;place-items:center;background:var(--sage);color:var(--teal);font-size:23px}
.aap-sitemap .card:nth-child(3n+2) .card-icon{background:#fff0e9;color:var(--orange)}
.aap-sitemap .card:nth-child(4n) .card-icon{background:#111;color:white}
.aap-sitemap .card-title{font:400 26px/1 var(--serif);letter-spacing:-.04em;display:block}
.aap-sitemap .card-meta{font:700 9px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-top:9px;display:block}
.aap-sitemap .toggle{width:34px;height:34px;border:1px solid var(--line);border-radius:50%;display:grid;place-items:center;color:var(--teal);font-size:21px;transition:transform .2s,background .2s}
.aap-sitemap .card.open .toggle{background:var(--teal);color:#fff;transform:rotate(45deg)}
.aap-sitemap .card-panel{padding:0 21px 21px}
.aap-sitemap .panel-top{height:1px;background:var(--line);margin-bottom:13px}
.aap-sitemap .links{display:grid;grid-template-columns:1fr;gap:3px}
.aap-sitemap .links a{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 11px;border-radius:9px;font-size:13px;line-height:1.35;color:#303a35;overflow-wrap:anywhere}
.aap-sitemap .links a:hover{background:var(--sage2);color:var(--teal-dark)}
.aap-sitemap .links a span{color:var(--orange);font-size:17px;flex:none}
.aap-sitemap .tree-trigger{width:100%;border:0;background:var(--sage2);border-radius:10px;padding:12px 11px;margin:3px 0;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 10px;text-align:left;align-items:center;cursor:pointer;color:var(--ink);font:700 13px Arial,sans-serif}
.aap-sitemap .tree-trigger small{grid-column:1;color:var(--muted);font:400 10px var(--mono);letter-spacing:.02em}
.aap-sitemap .tree-trigger b{grid-column:2;grid-row:1/3;color:var(--teal);font-size:16px}
.aap-sitemap .tree-trigger[aria-expanded="true"]{background:#e3f1ed;color:var(--teal-dark)}
.aap-sitemap .tree-panel{margin:0 0 7px 10px;padding:4px 0 4px 10px;border-left:2px solid #c9ded7}
.aap-sitemap .tree-panel a{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 10px;border-radius:8px;font-size:12px;line-height:1.35;color:#303a35;overflow-wrap:anywhere}
.aap-sitemap .tree-panel a:hover{background:var(--sage2);color:var(--teal-dark)}
.aap-sitemap .tree-panel a span{color:var(--orange);font-size:16px;flex:none}
.aap-sitemap .tree-panel .tree-trigger{font-size:12px}
.aap-sitemap .tree-panel .tree-panel{margin-left:8px}
.aap-sitemap .tree-destination{font-weight:700!important;color:var(--teal-dark)!important}
.aap-sitemap .empty{padding:28px;border:1px dashed var(--line);border-radius:18px;color:var(--muted);text-align:center;margin-bottom:50px}
@media(max-width:850px){.aap-sitemap .hero{grid-template-columns:1fr .7fr;gap:20px;padding-top:60px}.aap-sitemap .grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:580px){.aap-sitemap .hero{grid-template-columns:1fr;padding-top:48px;gap:26px}.aap-sitemap .hero-art{min-height:190px}.aap-sitemap .hero-art .orb{width:118px;height:118px;font-size:50px}.aap-sitemap .intro{font-size:15px}.aap-sitemap .search-row{display:block}.aap-sitemap .count{display:block;margin:11px 3px}.aap-sitemap .grid{grid-template-columns:1fr;gap:11px;padding-bottom:48px}.aap-sitemap .card-trigger{padding:17px}.aap-sitemap .card-panel{padding:0 17px 17px}.aap-sitemap .section-head{display:block}.aap-sitemap .section-head p{margin-top:10px}}
@media(prefers-reduced-motion:reduce){.aap-sitemap *,.aap-sitemap *::before,.aap-sitemap *::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`

/** Prune a node list to what matches the query (self or any descendant). */
function pruneNodes(nodes: SitemapTreeNode[], q: string, keywords: string): SitemapTreeNode[] {
  if (!q) return nodes
  const out: SitemapTreeNode[] = []
  for (const n of nodes) {
    const kids = n.children ? pruneNodes(n.children, q, keywords) : []
    const self = n.label.toLowerCase().includes(q) || keywords.toLowerCase().includes(q)
    if (self) out.push(n)
    else if (kids.length > 0) out.push({ ...n, children: kids })
  }
  return out
}

function countLinks(nodes: SitemapTreeNode[]): number {
  let c = 0
  for (const n of nodes) {
    if (n.href) c += 1
    if (n.children) c += countLinks(n.children)
  }
  return c
}

function firstHref(nodes: SitemapTreeNode[]): string | null {
  for (const n of nodes) {
    if (n.href) return n.href
    if (n.children) {
      const h = firstHref(n.children)
      if (h) return h
    }
  }
  return null
}

function NodeList({
  nodes,
  depth,
  filtering,
  openTrees,
  toggleTree,
}: {
  nodes: SitemapTreeNode[]
  depth: number
  filtering: boolean
  openTrees: Set<string>
  toggleTree: (id: string) => void
}) {
  return (
    <>
      {nodes.map((n) => {
        if (!n.children || n.children.length === 0) {
          if (!n.href) return null
          return (
            <Link key={n.id} href={n.href}>
              {n.label} <span>↗</span>
            </Link>
          )
        }
        const open = filtering || openTrees.has(n.id)
        return (
          <div key={n.id}>
            <button
              type="button"
              className="tree-trigger"
              aria-expanded={open}
              onClick={() => toggleTree(n.id)}
            >
              {n.label}
              {n.note ? <small>{n.note}</small> : null}
              <b>{open ? "−" : "＋"}</b>
            </button>
            {open && (
              <div className="tree-panel">
                {n.href ? (
                  <Link href={n.href} className="tree-destination">
                    {n.label} <span>↗</span>
                  </Link>
                ) : null}
                <NodeList
                  nodes={n.children}
                  depth={depth + 1}
                  filtering={filtering}
                  openTrees={openTrees}
                  toggleTree={toggleTree}
                />
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}

export default function SitemapExplorer({ cards }: { cards: SitemapCard[] }) {
  const router = useRouter()
  const [openCard, setOpenCard] = useState<string | null>(null)
  const [openTrees, setOpenTrees] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState("")

  const q = query.trim().toLowerCase()
  const filtering = q.length > 0

  const visibleCards = useMemo(() => {
    if (!filtering) return cards.map((c) => ({ card: c, nodes: c.nodes }))
    return cards
      .map((c) => ({ card: c, nodes: pruneNodes(c.nodes, q, c.keywords) }))
      .filter((v) => v.nodes.length > 0)
  }, [cards, filtering, q])

  const matchCount = useMemo(
    () => visibleCards.reduce((sum, v) => sum + countLinks(v.nodes), 0),
    [visibleCards],
  )

  const toggleTree = (id: string) =>
    setOpenTrees((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!filtering) return
    for (const v of visibleCards) {
      const href = firstHref(v.nodes)
      if (href) {
        router.push(href)
        return
      }
    }
  }

  return (
    <div className="aap-sitemap">
      <style>{CSS}</style>
      <main>
        <section className="hero">
          <div>
            <div className="eyebrow">The All About Pawz directory</div>
            <h1>
              Every page.
              <br />
              <em>One place.</em>
            </h1>
            <p className="intro">
              Find the right place to shop, book care, learn, or get support. Open a
              collection, then drill into an animal, category, and subcategory. Four
              clear levels keep the full catalog easy to scan.
            </p>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="orbit"></div>
            <div className="orb">✣</div>
            <div className="art-label">MADE FOR THE WHOLE PAWZ JOURNEY</div>
          </div>
        </section>

        <form className="search-row" role="search" onSubmit={onSubmit}>
          <label className="searchbox">
            <span>⌕</span>
            <input
              type="search"
              placeholder="Search pages, services, guides, support…"
              autoComplete="off"
              aria-label="Search every page and article"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="count" aria-live="polite">
            {filtering ? `${matchCount} MATCH${matchCount === 1 ? "" : "ES"}` : `${cards.length} COLLECTIONS`}
          </div>
        </form>

        <div className="section-head">
          <h2>Explore by collection</h2>
          <p>Open one collection at a time. Search to jump straight to a matching page.</p>
        </div>

        <section className="grid" aria-label="Sitemap collections">
          {visibleCards.map(({ card, nodes }) => {
            const open = filtering || openCard === card.key
            return (
              <article key={card.key} className={`card${open ? " open" : ""}`}>
                <button
                  type="button"
                  className="card-trigger"
                  aria-expanded={open}
                  onClick={() => setOpenCard(open && !filtering ? null : card.key)}
                >
                  <span className="card-icon">{card.icon}</span>
                  <span>
                    <span className="card-title">{card.title}</span>
                    <span className="card-meta">{card.meta}</span>
                  </span>
                  <span className="toggle">+</span>
                </button>
                {open && (
                  <div className="card-panel">
                    <div className="panel-top"></div>
                    <nav className="links">
                      <NodeList
                        nodes={nodes}
                        depth={0}
                        filtering={filtering}
                        openTrees={openTrees}
                        toggleTree={toggleTree}
                      />
                    </nav>
                  </div>
                )}
              </article>
            )
          })}
        </section>

        {visibleCards.length === 0 && (
          <div className="empty">No matching pages. Try another word or browse the collections above.</div>
        )}
      </main>
    </div>
  )
}
