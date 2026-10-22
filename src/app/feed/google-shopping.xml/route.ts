import { buildGoogleShoppingFeedXml } from "@/lib/shop/google-feed"

// ---------------------------------------------------------------------------
// GET /feed/google-shopping.xml — the Google Merchant Center product feed.
// Point Merchant Center's scheduled fetch at this URL. The item set is
// shared-cached for an hour in the data layer (see google-feed.ts), so
// crawler fetches stay cheap. A failed catalog read yields an empty (but
// valid) feed rather than an error page.
// ---------------------------------------------------------------------------

export const maxDuration = 300

export async function GET() {
  let xml: string
  try {
    xml = await buildGoogleShoppingFeedXml()
  } catch {
    xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
      "  <channel>",
      "    <title>All About Pawz</title>",
      "    <link>https://www.aapawz.com</link>",
      "    <description>All About Pawz product catalog.</description>",
      "  </channel>",
      "</rss>",
      "",
    ].join("\n")
  }
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  })
}
