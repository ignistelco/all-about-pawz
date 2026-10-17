import Link from "next/link"
import { Plus, Zap, ScanSearch, FileSpreadsheet, Truck, ArrowRight } from "lucide-react"

const METHODS = [
  {
    id: "single",
    label: "Single listing",
    description: "Add one product at a time with the full listing form — name, description, price, brand, and SKU.",
    href: "/seller/catalog/listings/new/single",
    icon: Plus,
  },
  {
    id: "express",
    label: "Express",
    description: "Quick-add a product with just a name and price. Add the rest of the details later.",
    href: "/seller/catalog/listings/new/express",
    icon: Zap,
  },
  {
    id: "match-catalog",
    label: "Match catalog",
    description: "Search the platform catalog and match your product to an existing listing.",
    href: "/seller/catalog/listings/new/match-catalog",
    icon: ScanSearch,
  },
  {
    id: "spreadsheet",
    label: "Spreadsheet upload",
    description: "Upload a CSV file to create many listings at once from a template.",
    href: "/seller/catalog/listings/new/spreadsheet",
    icon: FileSpreadsheet,
  },
  {
    id: "supplier-import",
    label: "Supplier import",
    description: "Import products directly from a connected supplier's catalog.",
    href: "/seller/catalog/listings/new/supplier-import",
    icon: Truck,
  },
]

export default function NewListingChooserPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Add a listing</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose how you want to create your listing. Your seller approval is the only gate — new listings publish immediately, in your storefront and the main shop.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {METHODS.map((m) => (
          <Link
            key={m.id}
            href={m.href}
            className="group rounded-xl border bg-card p-5 transition hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                <m.icon className="h-5 w-5 text-primary" />
              </span>
              <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
            </div>
            <h3 className="mt-3 font-semibold">{m.label}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{m.description}</p>
          </Link>
        ))}
      </div>
    </div>
  )
}
