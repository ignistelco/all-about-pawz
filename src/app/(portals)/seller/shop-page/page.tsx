"use client"

// ---------------------------------------------------------------------------
// Seller Center → Shop page: the seller runs their PUBLIC shop page
// (/seller/<slug>) from here — publish state, the banner (cover)
// image, the shop description, uploaded shop videos, and the door
// to the Go Live console. Everything on this screen writes through
// /api/seller/shop-page*, and the public page reads exactly those
// fields — what the seller sets here is what shoppers see.
// ---------------------------------------------------------------------------

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, StatusPill } from "@/components/pawz/seller/SellerData"

type ShopVideo = {
  id: string
  title: string
  status: string
  playback_id: string | null
  created_at: string
}

type ShopPageData = {
  seller: {
    displayName: string | null
    slug: string | null
    status: string | null
    bannerUrl: string | null
    shopDescription: string | null
  }
  isPublished: boolean
  pagePath: string | null
  videos: ShopVideo[]
  lives: { status: string; n: number }[]
}

export default function SellerShopPageScreen() {
  const [data, setData] = useState<ShopPageData | null>(null)
  const [error, setError] = useState("")
  const [description, setDescription] = useState("")
  const [savingDesc, setSavingDesc] = useState(false)
  const [descSaved, setDescSaved] = useState(false)
  const [bannerBusy, setBannerBusy] = useState(false)
  const [bannerError, setBannerError] = useState("")
  const [videoTitle, setVideoTitle] = useState("")
  const [videoBusy, setVideoBusy] = useState(false)
  const [videoError, setVideoError] = useState("")
  const bannerInput = useRef<HTMLInputElement | null>(null)
  const videoInput = useRef<HTMLInputElement | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/seller/shop-page")
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || "Failed to load")
      setData(j as ShopPageData)
      setDescription(j.seller.shopDescription ?? "")
      setError("")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load shop page")
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const saveDescription = async () => {
    setSavingDesc(true)
    setDescSaved(false)
    try {
      const r = await fetch("/api/seller/shop-page", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shop_description: description }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || "Save failed")
      setDescSaved(true)
      void load()
    } catch {
      setError("The description could not be saved — please try again")
    } finally {
      setSavingDesc(false)
    }
  }

  const uploadBanner = async (file: File) => {
    setBannerBusy(true)
    setBannerError("")
    try {
      const form = new FormData()
      form.set("file", file)
      const r = await fetch("/api/seller/shop-page/banner", { method: "POST", body: form })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || "Upload failed")
      void load()
    } catch (e) {
      setBannerError(e instanceof Error ? e.message : "Upload failed")
    } finally {
      setBannerBusy(false)
    }
  }

  const uploadVideo = async (file: File) => {
    setVideoBusy(true)
    setVideoError("")
    try {
      const r = await fetch("/api/seller/shop-page/videos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: videoTitle.trim() || file.name.replace(/\.[^.]+$/, "") }),
      })
      const j = await r.json()
      if (!r.ok || !j.uploadUrl) throw new Error(j.error || "Could not start the upload")
      const put = await fetch(j.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type || "video/mp4" },
        body: file,
      })
      if (!put.ok) throw new Error("The video file upload failed — please try again")
      setVideoTitle("")
      void load()
      // Mux finishes processing asynchronously (webhook flips the
      // status); refresh a few times so the seller sees it land.
      for (let i = 0; i < 6; i++) {
        setTimeout(() => void load(), 5000 * (i + 1))
      }
    } catch (e) {
      setVideoError(e instanceof Error ? e.message : "Upload failed")
    } finally {
      setVideoBusy(false)
    }
  }

  const removeVideo = async (id: string) => {
    try {
      await fetch(`/api/seller/shop-page/videos?id=${encodeURIComponent(id)}`, { method: "DELETE" })
      void load()
    } catch {
      /* list refresh shows the true state */
    }
  }

  if (!data && !error) return <SellerLoading />
  if (error && !data) return <SellerLoadError message={error} />
  if (!data) return null

  const liveNow = data.lives.find((l) => l.status === "active")?.n ?? 0

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Shop page"
        description="Your public storefront — how shoppers see your shop, its banner, description, videos and lives."
        actionLabel={data.pagePath ? "View shop page" : undefined}
        actionHref={data.pagePath ?? undefined}
      />

      <section className="rounded-lg border p-5">
        <h2 className="text-base font-semibold">Publishing</h2>
        {data.isPublished ? (
          <p className="mt-1 text-sm text-muted-foreground">
            Your shop page is <strong>live</strong> at{" "}
            <Link href={data.pagePath ?? "#"} className="underline" target="_blank">
              aapawz.com{data.pagePath}
            </Link>
            . Everything you save on this screen appears there.
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            Your shop page publishes automatically when your seller account is approved
            {data.seller.status ? (
              <>
                {" "}
                (current status: <strong>{data.seller.status}</strong>)
              </>
            ) : null}
            . You can set up your banner, description and videos now so the page is ready on
            day one.
          </p>
        )}
      </section>

      <section className="rounded-lg border p-5">
        <h2 className="text-base font-semibold">Banner image</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The wide cover image across your shop page, under your shop name. A landscape image
          (about 1800 × 520) works best.
        </p>
        {data.seller.bannerUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={data.seller.bannerUrl}
            alt="Your current shop banner"
            className="mt-3 aspect-[16/5] w-full rounded-lg object-cover"
          />
        )}
        <div className="mt-3 flex items-center gap-3">
          <input
            ref={bannerInput}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void uploadBanner(f)
              e.target.value = ""
            }}
          />
          <button
            type="button"
            disabled={bannerBusy}
            onClick={() => bannerInput.current?.click()}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
          >
            {bannerBusy ? "Uploading…" : data.seller.bannerUrl ? "Replace banner" : "Upload banner"}
          </button>
          {bannerError && <span className="text-sm text-red-600">{bannerError}</span>}
        </div>
      </section>

      <section className="rounded-lg border p-5">
        <h2 className="text-base font-semibold">Shop description</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The line under your shop name on the public page.
        </p>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          maxLength={600}
          placeholder="Tell shoppers what your shop is about…"
          className="mt-3 w-full rounded-lg border bg-background px-3 py-2 text-sm"
        />
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            disabled={savingDesc}
            onClick={() => void saveDescription()}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
          >
            {savingDesc ? "Saving…" : "Save description"}
          </button>
          {descSaved && <span className="text-sm text-emerald-600">Saved — live on your page.</span>}
        </div>
      </section>

      <section className="rounded-lg border p-5">
        <h2 className="text-base font-semibold">Shop videos</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload product demos and shop videos. When processing finishes they appear on your
          shop page under <strong>Replays &amp; videos</strong>.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            value={videoTitle}
            onChange={(e) => setVideoTitle(e.target.value)}
            placeholder="Video title"
            className="w-64 rounded-lg border bg-background px-3 py-2 text-sm"
          />
          <input
            ref={videoInput}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void uploadVideo(f)
              e.target.value = ""
            }}
          />
          <button
            type="button"
            disabled={videoBusy}
            onClick={() => videoInput.current?.click()}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
          >
            {videoBusy ? "Uploading…" : "Upload a video"}
          </button>
          {videoError && <span className="text-sm text-red-600">{videoError}</span>}
        </div>
        {data.videos.length > 0 ? (
          <ul className="mt-4 divide-y">
            {data.videos.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{v.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(v.created_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusPill status={v.status} />
                  <button
                    type="button"
                    onClick={() => void removeVideo(v.id)}
                    className="text-sm text-red-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No videos yet — your first upload lands here.</p>
        )}
      </section>

      <section className="rounded-lg border p-5">
        <h2 className="text-base font-semibold">Go live</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {liveNow > 0
            ? "You have a live stream running now — it's showing on your shop page."
            : "Start a live stream from the Go Live console; it runs on your shop page, and the replay stays visible for 30 days after it ends."}
        </p>
        <Link
          href="/seller/live"
          className="mt-3 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Open the Go Live console
        </Link>
      </section>
    </div>
  )
}
