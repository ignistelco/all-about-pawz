import React from "react"
import { MarketChrome } from "./chrome"

// ---------------------------------------------------------------------------
// MarketCategoryShell — the server wrapper every category/subcategory/merch
// page renders inside (Task 3): the FULL marketplace chrome (utility bar →
// market header → <main>{children}</main> → streamlined white footer →
// mobile bar), identical to /shop's chrome (shared MarketChrome component —
// extracted from Task 2's Marketplace.tsx, zero duplicates).
//
// Server component: the children (server-rendered category body) stream
// straight through the client chrome.
// ---------------------------------------------------------------------------

export function MarketCategoryShell({ children }: { children: React.ReactNode }) {
  return <MarketChrome>{children}</MarketChrome>
}
