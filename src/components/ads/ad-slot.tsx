"use client";

// AdSlot — renders one served Ad Center creative for a placement.
// Fetches /api/ads/serve?placement=... and renders NOTHING when the
// response is empty or unavailable, so it is always safe to mount.
// The card is clearly labeled "Ad" and its CTA routes through the
// click endpoint (/api/ads/click/:id), which records the click before
// redirecting to the advertiser's destination. Self-contained inline
// styles in the ads design language (neutral card, neutral-900 CTA).

import { useEffect, useState } from "react";

type ServedAd = {
  creative_id: string;
  campaign_id: string;
  headline: string | null;
  body: string | null;
  cta: string;
  image_url: string | null;
  link_url: string | null;
  click_url: string;
};

export function AdSlot({ placement }: { placement: string }) {
  const [ad, setAd] = useState<ServedAd | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/ads/serve?placement=${encodeURIComponent(placement)}`)
      .then((res) => (res.ok ? res.json() : { ads: [] }))
      .then((data: { ads?: ServedAd[] }) => {
        if (!cancelled && data.ads && data.ads.length > 0) {
          setAd(data.ads[0]);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [placement]);

  if (!ad) return null;

  return (
    <aside
      aria-label="Sponsored"
      style={{
        border: "1px solid #e5e5e5",
        borderRadius: 12,
        background: "#ffffff",
        padding: 16,
        margin: "16px 0",
        display: "flex",
        gap: 16,
        alignItems: "center",
        flexWrap: "wrap",
      }}
    >
      {ad.image_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={ad.image_url}
          alt=""
          style={{
            width: 96,
            height: 96,
            objectFit: "cover",
            borderRadius: 8,
            flexShrink: 0,
          }}
        />
      )}
      <div style={{ flex: "1 1 260px", minWidth: 0 }}>
        <span
          style={{
            display: "inline-block",
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "#737373",
            border: "1px solid #e5e5e5",
            borderRadius: 999,
            padding: "2px 8px",
            marginBottom: 8,
          }}
        >
          Ad
        </span>
        {ad.headline && (
          <div
            style={{
              fontSize: 17,
              fontWeight: 600,
              color: "#171717",
              lineHeight: 1.3,
            }}
          >
            {ad.headline}
          </div>
        )}
        {ad.body && (
          <p
            style={{
              fontSize: 14,
              color: "#525252",
              lineHeight: 1.55,
              margin: "6px 0 0",
            }}
          >
            {ad.body}
          </p>
        )}
      </div>
      <a
        href={ad.click_url}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          borderRadius: 8,
          padding: "8px 16px",
          fontSize: 14,
          fontWeight: 500,
          background: "#171717",
          color: "#ffffff",
          textDecoration: "none",
          flexShrink: 0,
        }}
      >
        {ad.cta || "Learn more"}
      </a>
    </aside>
  );
}

export default AdSlot;
