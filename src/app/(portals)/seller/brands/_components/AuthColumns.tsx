'use client'

// Shared authorization table columns for the Brands surfaces.

import { StatusPill, field, fmtDate } from "@/components/pawz/seller/SellerData"

export const AUTH_COLUMNS = [
  { key: "brand_name", label: "Brand", render: (r: Record<string, unknown>) => field(r, "brand_name") || "Brand" },
  { key: "authorization_type", label: "Type", render: (r: Record<string, unknown>) => (field(r, "authorization_type") || "—").replace(/_/g, " ") },
  { key: "status", label: "Status", render: (r: Record<string, unknown>) => <StatusPill status={field(r, "status")} /> },
  {
    key: "validity",
    label: "Validity",
    render: (r: Record<string, unknown>) =>
      `${fmtDate(r.valid_from)} – ${r.valid_until ? fmtDate(r.valid_until) : "open"}`,
  },
  { key: "reviewed_at", label: "Reviewed", render: (r: Record<string, unknown>) => fmtDate(r.reviewed_at) },
]
