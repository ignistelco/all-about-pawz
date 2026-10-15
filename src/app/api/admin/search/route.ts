// ---------------------------------------------------------------------------
// /api/admin/search/route.ts
//
// Global admin search — queries across customers, pets, appointments,
// invoices, payments, messages, and documents.
//
// GET ?q=query&type=customers|pets|appointments|invoices|payments|messages|documents|all
// Returns: { data: [...], type, total }
//
// Uses adminList from @/lib/admin-api — missing tables return honest empty.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { adminList, resolveTenantId} from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SEARCH_CONFIG: Record<
  string,
  { table: string; searchCols: string[]; order: string }
> = {
  customers: {
    table: "crm_customers",
    searchCols: ["first_name", "last_name", "email", "phone"],
    order: "created_at.desc",
  },
  pets: {
    table: "crm_pets",
    searchCols: ["name", "breed"],
    order: "created_at.desc",
  },
  // Column names verified against the live schema. The previous config
  // searched columns that don't exist (crm_appointments.customer_name /
  // pet_name / service_name / notes, acct_ar_receipts.customer_name, …) —
  // PostgREST errors the whole type query on one bad column, the fan-out
  // catch swallowed it, and five of seven entity types silently returned
  // nothing, forever.
  //   invoices → the single invoice record (public.acct_ar_invoices)
  //   payments → commerce_payments (acct_ar_receipts holds 0 rows and has
  //              no customer name/email columns at all)
  appointments: {
    table: "crm_appointments",
    searchCols: ["appointment_number", "internal_notes", "customer_notes"],
    order: "starts_at.desc",
  },
  invoices: {
    table: "acct_ar_invoices",
    searchCols: ["invoice_number", "external_id"],
    order: "created_at.desc",
  },
  payments: {
    table: "commerce_payments",
    searchCols: ["payment_number", "processor_transaction_id", "external_reference"],
    order: "created_at.desc",
  },
  messages: {
    table: "crm_messages",
    searchCols: ["subject", "body", "from_address", "to_address"],
    order: "created_at.desc",
  },
  documents: {
    table: "crm_documents",
    searchCols: ["name"],
    order: "created_at.desc",
  },
};

export async function GET(req: NextRequest) {
  // Module gate — this route previously had NONE while every sibling
  // admin route gates. The dashboard-family contract is analytics/read
  // (same gate as /api/admin/dashboard, /kpis, /widgets): global search
  // is a dashboard surface, and it fans out over customers, invoices,
  // payments and messages — it must not answer unauthenticated or
  // ungranted callers.
  const gate = await requireModuleApi("analytics", "read");
  if (gate) return gate;

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") || "").trim();
  const type = (searchParams.get("type") || "all").toLowerCase();
  const limit = Math.min(parseInt(searchParams.get("limit") || "10", 10) || 10, 50);

  if (!q) {
    return NextResponse.json({ data: [], type, total: 0 });
  }

  // Single type search
  if (type !== "all" && SEARCH_CONFIG[type]) {
    const cfg = SEARCH_CONFIG[type];
    const res = await adminList(cfg.table, { tenantId: resolveTenantId(req), 
      search: q,
      searchCols: cfg.searchCols,
      limit,
      order: cfg.order,
    });
    const j = await res.json();
    return NextResponse.json({ ...j, type });
  }

  // All types — fan out in parallel
  const types = Object.keys(SEARCH_CONFIG);
  const results = await Promise.all(
    types.map(async (t) => {
      const cfg = SEARCH_CONFIG[t];
      try {
        const res = await adminList(cfg.table, { tenantId: resolveTenantId(req), 
          search: q,
          searchCols: cfg.searchCols,
          limit: 5,
          order: cfg.order,
        });
        const j = await res.json();
        return { type: t, data: j.data || [], total: j.total || 0 };
      } catch {
        return { type: t, data: [], total: 0 };
      }
    }),
  );

  const total = results.reduce((sum, r) => sum + r.total, 0);
  return NextResponse.json({ results, type: "all", total });
}
