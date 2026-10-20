"use client"

import React, { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCart } from "@/lib/wizard/cart-store"
import { displayTitle, money, RatingLine, Stars, hasPrice, cleanDescription, type MarketGridItem } from "./market-ui"
import { useMarketChrome } from "./chrome"

// ---------------------------------------------------------------------------
// PdpOverlay — the full-screen product quick-look shared by the /shop
// marketplace landing AND the category pages' market grids (Task 3,
// 2026-10-20). Extracted verbatim from Task 2's Marketplace.tsx.
//
// The overlay upgrades itself from the REAL PDP loader
// (GET /api/shop/pdp?slug=… — loadPdpData behind /products/[slug]) and ALWAYS
// falls back to the grid's own pool data, so it opens even when the feed
// catalog has no full record (feed slugs 404 by design — the fallback
// covers them). Real cart, real guest-checkout hand-off, real share.
//
//   <PdpOverlay state={openState} related={items} onClose={…} onOpenItem={…} />
//
//   state = { slug, fallback: MarketGridItem | null, scrollTarget } | null
// ---------------------------------------------------------------------------

export type PdpOptionDto = {
  label: string
  slug: string
  priceCents: number | null
  inStock: boolean
  isCurrent: boolean
}

export type PdpApiData = {
  slug: string
  name: string
  brand: string | null
  petKind: string | null
  priceCents: number | null
  compareAtPriceCents: number | null
  inStock: boolean
  ratingAvg: number | null
  ratingCount: number
  media: { url: string; alt: string | null }[]
  description: string | null
  ingredients: string | null
  directions: string | null
  warranty: string | null
  specifications: string | null
  options: PdpOptionDto[]
  seller: { name: string; href: string | null }
}

export type PdpOpenState = {
  slug: string
  fallback: MarketGridItem | null
  scrollTarget: "top" | "comments"
}

export function PdpOverlay({
  state,
  related,
  onClose,
  onOpenItem,
}: {
  /** Non-null renders the overlay; null unmounts it. */
  state: PdpOpenState | null
  /** "You might also like" picks (real items from the current grid/pool). */
  related: MarketGridItem[]
  onClose: () => void
  /** Open another item's overlay (related picks). */
  onOpenItem: (item: MarketGridItem, target?: "top" | "comments") => void
}) {
  const router = useRouter()
  const { toast } = useMarketChrome()
  const addToBag = useCart((s) => s.add)

  const [data, setData] = useState<PdpApiData | null>(null)
  const [loading, setLoading] = useState(true)
  const [pdpQty, setPdpQty] = useState(1)
  const [pdpOption, setPdpOption] = useState<string | null>(null)
  const [zoomUrl, setZoomUrl] = useState<string | null>(null)
  const [commentText, setCommentText] = useState("")
  const [comments, setComments] = useState<{ text: string }[]>([])
  const pdpCloseRef = useRef<HTMLButtonElement>(null)
  const pdpLastFocusRef = useRef<HTMLElement | null>(null)
  const commentsRef = useRef<HTMLDivElement>(null)

  // ---- fetch the REAL record whenever the overlay opens on a new slug ----
  useEffect(() => {
    if (!state) return
    let alive = true
    setLoading(true)
    setData(null)
    fetch(`/api/shop/pdp?slug=${encodeURIComponent(state.slug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: PdpApiData | null) => {
        if (alive) {
          setData(d)
          setLoading(false)
        }
      })
      .catch(() => {
        if (alive) {
          setData(null)
          setLoading(false)
        }
      })
    return () => {
      alive = false
    }
  }, [state?.slug]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- open bookkeeping: focus, body lock, hash, comment-scroll ----
  useEffect(() => {
    if (!state) return
    pdpLastFocusRef.current = document.activeElement as HTMLElement | null
    setPdpQty(1)
    setPdpOption(null)
    setCommentText("")
    setComments([])
    document.body.classList.add("lock")
    history.replaceState(null, "", `#product-${state.slug}`)
    const t = setTimeout(() => pdpCloseRef.current?.focus(), 60)
    if (state.scrollTarget === "comments") {
      setTimeout(() => commentsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 420)
    }
    return () => clearTimeout(t)
  }, [state?.slug]) // eslint-disable-line react-hooks/exhaustive-deps

  // Release the body lock whenever the overlay unmounts (navigation mid-open).
  useEffect(
    () => () => {
      document.body.classList.remove("lock")
    },
    [],
  )

  const closePdp = () => {
    setZoomUrl(null)
    document.body.classList.remove("lock")
    history.replaceState(null, "", window.location.pathname + window.location.search)
    pdpLastFocusRef.current?.focus?.()
    onClose()
  }

  // ---- keyboard: Escape closes zoom first, then the overlay ----
  useEffect(() => {
    if (!state) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (zoomUrl) {
          setZoomUrl(null)
          return
        }
        closePdp()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, zoomUrl])

  if (!state) return null

  const fallback = state.fallback

  // The effective PDP record: real API data wherever it exists, fallback
  // everywhere else — the overlay ALWAYS works. displayTitle strips the
  // supplier's flattened "Base - Base Variant" suffix for the clean title.
  const pdpName = displayTitle(data?.name || fallback?.name || "Product details")
  const pdpPriceCents = data?.priceCents ?? fallback?.priceCents ?? null
  const pdpCompareAt = data?.compareAtPriceCents ?? fallback?.compareAtPriceCents ?? null
  const pdpImages =
    data?.media && data.media.length > 0
      ? data.media
      : fallback?.image
        ? [{ url: fallback.image, alt: fallback.alt }]
        : []
  const pdpKind = fallback?.kind ?? [data?.petKind, data?.brand].filter(Boolean).join(" · ") ?? ""
  const pdpRating = {
    ratingAvg: data?.ratingAvg ?? fallback?.ratingAvg ?? null,
    ratingCount: data?.ratingCount ?? fallback?.ratingCount ?? 0,
  }
  const pdpBadge = fallback?.badge ?? null
  // The REAL description only — cleanDescription nulls supplier feed rows
  // whose "description" is just the product name echoed back (owner:
  // no placeholder text, no name-echo under the title).
  const pdpDescription = cleanDescription(
    data?.description ?? fallback?.description ?? null,
    data?.name || fallback?.name || null,
  )
  const pdpSeller = data?.seller ?? (fallback
    ? { name: fallback.sellerName, href: fallback.sellerHref }
    : null)
  const pdpOptions: { label: string; priceCents: number | null; inStock: boolean }[] =
    data?.options?.filter((o) => o.label && o.label.trim().length > 0) ?? []
  const pdpInStock = data?.inStock ?? fallback?.inStock ?? true
  const relatedItems = related.filter((p) => p.slug !== state.slug).slice(0, 4)

  const handlePdpAdd = () => {
    const qty = Math.max(1, Math.min(99, pdpQty))
    if (fallback && hasPrice(fallback)) {
      const cleanName = displayTitle(fallback.name)
      for (let i = 0; i < qty; i++) {
        addToBag({
          productId: fallback.id,
          name: cleanName,
          price: money(fallback.priceCents!),
          image: fallback.image,
          alt: fallback.alt,
          badge: fallback.badge,
          category: fallback.kind,
        })
      }
      toast(`Added ${qty > 1 ? `${qty} × ` : ""}${cleanName} to your bag ✓`)
    } else if (data) {
      // No fallback entry (hash-opened product) — still a REAL cart add when
      // the record carries a price.
      const price = pdpPriceCents ?? 0
      if (price > 0) {
        const cleanName = displayTitle(data.name)
        for (let i = 0; i < qty; i++) {
          addToBag({
            productId: data.slug,
            name: cleanName,
            price: money(price),
            image: pdpImages[0]?.url ?? null,
            alt: data.name,
            badge: null,
            category: data.petKind ?? undefined,
          })
        }
        toast(`Added ${qty > 1 ? `${qty} × ` : ""}${cleanName} to your bag ✓`)
      }
    }
  }

  const handlePdpGuestCheckout = () => {
    handlePdpAdd()
    router.push("/shop/bag?checkout=1")
  }

  const handleShare = async () => {
    const url = `${window.location.origin}/products/${state.slug}`
    try {
      if (navigator.share) {
        await navigator.share({ title: pdpName, text: `${pdpName} · ${pdpPriceCents ? money(pdpPriceCents) : ""}`, url })
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url)
        toast("Product link copied")
      } else {
        toast("Copy this product link from your browser address bar")
      }
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") toast("Unable to share right now")
    }
  }

  return (
    <>
      <div
        className="pdp open"
        id="productPage"
        role="dialog"
        aria-modal="true"
        aria-label={`${pdpName} product details`}
      >
        <div className="pdpbar">
          <button className="backmarket" id="backMarket" onClick={closePdp}>
            ← Back to marketplace
          </button>
          <span className="micro">ALL ABOUT PAWZ / PRODUCT DETAILS</span>
          <button className="icon" id="closePdp" aria-label="Close product page" onClick={closePdp} ref={pdpCloseRef}>
            ✕
          </button>
        </div>

        <div className="pdpbody" id="pdpBody">
          {loading && !data && !fallback ? (
            <div className="pdploading" role="status">
              Loading product details…
            </div>
          ) : (
            <>
              <div className="pdpgrid">
                {/* LEFT — gallery + review box */}
                <div>
                  <div className="pdpgallery">
                    <div
                      className="pdpimage"
                      role="button"
                      tabIndex={0}
                      aria-label="Zoom product image"
                      onClick={() => pdpImages[0] && setZoomUrl(pdpImages[0].url)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault()
                          if (pdpImages[0]) setZoomUrl(pdpImages[0].url)
                        }
                      }}
                    >
                      {pdpImages[0] ? (
                        <img src={pdpImages[0].url} alt={pdpImages[0].alt || pdpName} referrerPolicy="no-referrer" />
                      ) : null}
                    </div>
                  </div>
                  <p className="pdp-gallery-hint">Tap the image to zoom · Full media on the product page</p>

                  <div className="reviewbox">
                    <div className="review-summary">
                      <div>
                        <span className="review-stars">
                          <Stars avg={pdpRating.ratingAvg ?? 0} />
                        </span>
                        <strong>
                          {pdpRating.ratingAvg != null && pdpRating.ratingCount > 0
                            ? `${pdpRating.ratingAvg.toFixed(1)} (${pdpRating.ratingCount} review${
                                pdpRating.ratingCount === 1 ? "" : "s"
                              })`
                            : "No reviews yet"}
                        </strong>
                        <p>
                          {pdpRating.ratingCount > 0
                            ? "Rating rollup from verified catalog data."
                            : "This listing hasn't been reviewed yet — be the first after your order arrives."}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="review-jump"
                        onClick={() =>
                          commentsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                        }
                      >
                        Read reviews ↓
                      </button>
                    </div>
                    <div className="review-connection">
                      Verified buyer reviews, customer photos, and seller replies live on the{" "}
                      <Link href={`/products/${state.slug}`}>full product page ↗</Link>
                    </div>
                  </div>
                </div>

                {/* RIGHT — info column */}
                <div className="pdpinfo">
                  <div className="eyebrow">
                    {[pdpKind || null, pdpBadge].filter(Boolean).join(" / ") || "Marketplace product"}
                  </div>
                  <h1>{pdpName}</h1>
                  <RatingLine item={pdpRating} />
                  <div className="pdpprice">
                    {pdpPriceCents != null ? money(pdpPriceCents) : "Price at checkout"}
                    {pdpCompareAt && pdpPriceCents && pdpCompareAt > pdpPriceCents ? (
                      <s>{money(pdpCompareAt)}</s>
                    ) : null}
                  </div>

                  {/* The real description only — nothing when the catalog
                      doesn't carry one (owner: no placeholder copy). */}
                  {pdpDescription && <p className="pdpdesc">{pdpDescription}</p>}

                  <div className="product-social">
                    <button type="button" onClick={handleShare}>
                      ↗ Share product
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commentsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                      }
                    >
                      ♡ Questions &amp; comments
                    </button>
                  </div>

                  <div className="pdpdivider" />

                  <div className="optionlabel">
                    <span>Choose an option</span>
                    <span aria-live="polite">
                      {pdpOptions.length > 0
                        ? pdpOption ?? pdpOptions[0]?.label
                        : "Standard"}
                    </span>
                  </div>
                  <div className="optionrow">
                    {(pdpOptions.length > 0
                      ? pdpOptions
                      : [{ label: "Standard", priceCents: null, inStock: true }]
                    ).map((o) => (
                      <button
                        key={o.label}
                        type="button"
                        className={`option ${(pdpOption ?? (pdpOptions.length > 0 ? pdpOptions[0]?.label : "Standard")) === o.label ? "active" : ""}`}
                        aria-pressed={(pdpOption ?? (pdpOptions.length > 0 ? pdpOptions[0]?.label : "Standard")) === o.label}
                        onClick={() => setPdpOption(o.label)}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>

                  <div className="optionlabel">
                    <span>Quantity</span>
                    <span>{pdpInStock ? "In stock" : "Backorder"}</span>
                  </div>
                  <div className="pdpbuy">
                    <div className="qty" aria-label="Quantity">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => setPdpQty((q) => Math.max(1, q - 1))}
                      >
                        −
                      </button>
                      <span id="qtyValue">{pdpQty}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => setPdpQty((q) => Math.min(99, q + 1))}
                      >
                        +
                      </button>
                    </div>
                    <button type="button" className="btn primary" id="pdpAdd" onClick={handlePdpAdd}>
                      Add to bag · {pdpPriceCents != null ? money(pdpPriceCents * pdpQty) : "—"}
                    </button>
                    <button
                      type="button"
                      className="btn pdpcheckout"
                      id="pdpCheckout"
                      onClick={handlePdpGuestCheckout}
                    >
                      Checkout as guest →
                    </button>
                  </div>

                  <div className="shipnote">
                    <span>✓</span> Guest checkout · No account required
                    <br />
                    <span>✓</span> Shipping and delivery terms shown before payment
                  </div>

                  <div className="delivery-card">
                    <strong>Delivery &amp; returns</strong>
                    <p>
                      Free standard shipping on orders over $49. In-store pickup available at 699
                      Waring Rd, Memphis. Free 30-day returns.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const accord = document.querySelector<HTMLDetailsElement>("#productPage details[data-delivery]")
                        if (accord) {
                          accord.open = true
                          accord.scrollIntoView({ behavior: "smooth", block: "center" })
                        }
                      }}
                    >
                      View delivery details ↓
                    </button>
                  </div>

                  <div className="pdpaccord">
                    <details open>
                      <summary>Product details</summary>
                      {/* Real catalog data only — no placeholder sentence
                          when the record carries none (owner directive). */}
                      {pdpDescription && <p>{pdpDescription}</p>}
                      {data?.specifications?.trim() && <p>{data.specifications.trim()}</p>}
                      {!pdpDescription && !data?.specifications?.trim() && (
                        <p className="pdp-silent">Details for this listing are maintained by the seller.</p>
                      )}
                    </details>
                    <details>
                      <summary>Materials &amp; care</summary>
                      {[
                        data?.ingredients ? `Ingredients: ${data.ingredients}` : null,
                        data?.directions ? `Directions: ${data.directions}` : null,
                      ]
                        .filter(Boolean)
                        .map((line) => (
                          <p key={line}>{line}</p>
                        ))}
                      {!data?.ingredients?.trim() && !data?.directions?.trim() && (
                        <p className="pdp-silent">Materials and care guidance for this listing come from the seller.</p>
                      )}
                    </details>
                    <details data-delivery>
                      <summary>Delivery &amp; returns</summary>
                      <p>
                        Free standard shipping on orders over $49 with live door-to-door tracking.
                        Temperature-monitored transit for nutrition and wellness items. Free 30-day
                        returns — if an item arrives damaged or isn&apos;t right, we make it right.
                        In-store pickup at 699 Waring Rd, Memphis (usually ready within 2 hours
                        during store hours).
                      </p>
                    </details>
                    <details>
                      <summary>About the seller</summary>
                      <p>
                        {pdpSeller ? (
                          <>
                            Sold by{" "}
                            {pdpSeller.href ? (
                              <Link href={pdpSeller.href}>{pdpSeller.name}</Link>
                            ) : (
                              <strong>{pdpSeller.name}</strong>
                            )}{" "}
                            — marketplace seller details, fulfillment information, and the shop
                            profile are shown on the seller page.
                          </>
                        ) : (
                          "Seller profile and fulfillment details are shown on the product page."
                        )}
                      </p>
                    </details>
                  </div>
                </div>
              </div>

              {/* QUESTIONS & COMMENTS — local demo, honestly labeled */}
              <div className="product-comments" id="productComments" ref={commentsRef}>
                <h3>Questions &amp; comments</h3>
                <p>
                  Ask a question or share experience with this product. Comments posted here are a
                  local preview — marketplace Q&amp;A connects to the product page.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const value = commentText.trim()
                    if (!value) return
                    setComments((prev) => [{ text: value }, ...prev])
                    setCommentText("")
                    toast("Comment added to this preview only")
                  }}
                >
                  <textarea
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    maxLength={500}
                    placeholder="Ask a product question or leave a comment…"
                    aria-label="Product comment"
                  />
                  <button className="btn quiet" type="submit">
                    Post comment
                  </button>
                </form>
                <div className="comment-list" aria-live="polite">
                  {comments.map((c, i) => (
                    <div className="comment-entry" key={i}>
                      <p>{c.text}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* YOU MIGHT ALSO LIKE — real grid/pool picks */}
              {relatedItems.length > 0 && (
                <div className="pdpreviews">
                  <div className="eyebrow">You may also like</div>
                  <h2>You might also like</h2>
                  <div className="products marketgrid">
                    {relatedItems.map((p) => (
                      <article key={p.id} className="product marketcard">
                        <button
                          type="button"
                          className="marketopen"
                          aria-label={`View ${displayTitle(p.name)}`}
                          onClick={() => onOpenItem(p)}
                        >
                          <div className="productphoto">
                            {p.image && (
                              <img src={p.image} alt={p.alt} loading="lazy" referrerPolicy="no-referrer" />
                            )}
                            {p.badge && <span className="badge">{p.badge}</span>}
                          </div>
                          <div className="productinfo">
                            <div className="kind">{p.kind}</div>
                            <h3>{displayTitle(p.name)}</h3>
                            <RatingLine item={p} />
                          </div>
                        </button>
                        <div className="productbottom">
                          <strong>{p.priceCents != null ? money(p.priceCents) : "—"}</strong>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ZOOM LIGHTBOX */}
      {zoomUrl && (
        <div
          className="zoomview open"
          id="zoomview"
          role="dialog"
          aria-modal="true"
          aria-label="Zoomed product image"
          onClick={() => setZoomUrl(null)}
        >
          <img src={zoomUrl} alt="Zoomed product image" referrerPolicy="no-referrer" />
        </div>
      )}
    </>
  )
}
