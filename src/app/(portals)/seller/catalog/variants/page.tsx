'use client'

// Variant groups — create, edit, and delete over
// /api/seller/catalog/variants (seller_variant_groups without the
// bundle flag; bundles are the separate surface). A variant group links
// the seller's own listings/items that differ by axes (size, color,
// flavor…); every member carries a value for every axis, verified
// server-side along with member ownership. The page this replaces
// could only read groups from /api/seller/catalog — and that payload
// includes bundle groups — so nothing could ever be created here and
// bundles leaked into the list.

import { useState } from "react"
import { Layers, Pencil, Plus, Trash2, X } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  fmtDate,
  field,
  sellerPost,
  sellerSend,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface VariantAxis {
  name: string
  values: string[]
}
interface VariantMember {
  kind: "item" | "listing"
  id: string
  values: Record<string, string>
  name?: string | null
}
interface VariantGroup {
  id: string
  name: string
  axes: VariantAxis[]
  members: VariantMember[]
  created_at?: string
  updated_at?: string
}
interface VariantsData {
  variantGroups: VariantGroup[]
}
interface ProductsData {
  products: Record<string, unknown>[]
}
interface CatalogData {
  listings: Record<string, unknown>[]
}

interface AxisDraft {
  name: string
  valuesText: string
}
interface MemberDraft {
  kind: "item" | "listing"
  id: string
  values: Record<string, string>
}

const parseValues = (text: string) =>
  [...new Set(text.split(",").map((v) => v.trim()).filter(Boolean))]

export default function CatalogVariantsPage() {
  const { data, loading, error, reload } = useSellerApi<VariantsData>("/api/seller/catalog/variants")
  const { data: productsData } = useSellerApi<ProductsData>("/api/seller/products")
  const { data: catalogData } = useSellerApi<CatalogData>("/api/seller/catalog")

  const [editing, setEditing] = useState<VariantGroup | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState("")
  const [axes, setAxes] = useState<AxisDraft[]>([])
  const [members, setMembers] = useState<MemberDraft[]>([])
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  if (loading) return <SellerLoading label="Loading variant groups…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const groups = Array.isArray(data.variantGroups) ? data.variantGroups : []
  const products = Array.isArray(productsData?.products) ? productsData.products : []
  const listings = Array.isArray(catalogData?.listings) ? catalogData.listings : []
  const formOpen = creating || editing !== null
  const draftAxes: VariantAxis[] = axes
    .filter((a) => a.name.trim())
    .map((a) => ({ name: a.name.trim(), values: parseValues(a.valuesText) }))

  const openCreate = () => {
    setCreating(true)
    setEditing(null)
    setName("")
    setAxes([{ name: "", valuesText: "" }])
    setMembers([])
    setFormError(null)
  }
  const openEdit = (g: VariantGroup) => {
    setEditing(g)
    setCreating(false)
    setName(g.name)
    setAxes(g.axes.map((a) => ({ name: a.name, valuesText: a.values.join(", ") })))
    setMembers(g.members.map((m) => ({ kind: m.kind, id: m.id, values: { ...m.values } })))
    setFormError(null)
  }
  const closeForm = () => {
    setCreating(false)
    setEditing(null)
    setFormError(null)
  }

  const save = async () => {
    setSaving(true)
    setFormError(null)
    try {
      const payload = {
        name: name.trim(),
        axes: draftAxes,
        members: members.map((m) => ({
          kind: m.kind,
          id: m.id,
          values: Object.fromEntries(draftAxes.map((a) => [a.name, m.values[a.name] || ""])),
        })),
      }
      if (editing) {
        await sellerSend("PATCH", "/api/seller/catalog/variants", { id: editing.id, ...payload })
      } else {
        await sellerPost("/api/seller/catalog/variants", payload)
      }
      closeForm()
      reload()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Failed to save variant group")
    } finally {
      setSaving(false)
    }
  }

  const remove = async (g: VariantGroup) => {
    if (!window.confirm(`Delete the variant group "${g.name}"? This removes the grouping only — the products themselves are untouched.`)) return
    try {
      await sellerSend("DELETE", "/api/seller/catalog/variants", { id: g.id })
      reload()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Failed to delete variant group")
    }
  }

  const memberOptions = (kind: "item" | "listing") =>
    kind === "item"
      ? products.map((p) => ({ id: String(p.id), label: field(p, "name") }))
      : listings.map((l) => ({ id: String(l.id), label: field(l, "title") }))

  const saveDisabled =
    saving ||
    !name.trim() ||
    draftAxes.length < 1 ||
    draftAxes.some((a) => a.values.length === 0) ||
    members.length < 2 ||
    members.some((m) => !m.id) ||
    members.some((m) => draftAxes.some((a) => !m.values[a.name]))

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Link listings that differ by size, color, flavor, or other attributes so shoppers can switch between them.
        </p>
        {!formOpen && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" /> Create variant group
          </button>
        )}
      </div>

      {formError && !formOpen && (
        <p className="rounded-lg bg-destructive/10 px-4 py-2 text-sm text-destructive">{formError}</p>
      )}

      {formOpen && (
        <div className="rounded-xl border bg-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold">{editing ? "Edit variant group" : "Create variant group"}</h3>
            <button onClick={closeForm} className="text-muted-foreground hover:text-foreground" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>

          <label className="block max-w-md">
            <span className="mb-1 block text-sm font-medium">Group name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
              placeholder="e.g. Calming Chews — by size"
            />
          </label>

          <div className="mt-5">
            <span className="mb-2 block text-sm font-medium">Axes</span>
            <div className="space-y-2">
              {axes.map((a, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <input
                    value={a.name}
                    onChange={(e) =>
                      setAxes((prev) => prev.map((x, xi) => (xi === i ? { ...x, name: e.target.value } : x)))
                    }
                    className="w-40 rounded-lg border bg-background px-2 py-2 text-sm"
                    placeholder="Axis name (e.g. Size)"
                  />
                  <input
                    value={a.valuesText}
                    onChange={(e) =>
                      setAxes((prev) => prev.map((x, xi) => (xi === i ? { ...x, valuesText: e.target.value } : x)))
                    }
                    className="min-w-56 flex-1 rounded-lg border bg-background px-2 py-2 text-sm"
                    placeholder="Values, comma separated (e.g. Small, Medium, Large)"
                  />
                  <button
                    onClick={() => setAxes((prev) => prev.filter((_, xi) => xi !== i))}
                    className="text-muted-foreground hover:text-destructive"
                    aria-label="Remove axis"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <button
              onClick={() => setAxes((prev) => [...prev, { name: "", valuesText: "" }])}
              className="mt-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <Plus className="h-4 w-4" /> Add an axis
            </button>
          </div>

          <div className="mt-5">
            <span className="mb-2 block text-sm font-medium">Members</span>
            {members.length === 0 && (
              <p className="text-sm text-muted-foreground">No products added yet — a variant group needs at least two.</p>
            )}
            <div className="space-y-2">
              {members.map((m, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <select
                    value={m.kind}
                    onChange={(e) =>
                      setMembers((prev) =>
                        prev.map((x, xi) => (xi === i ? { ...x, kind: e.target.value as MemberDraft["kind"], id: "" } : x)),
                      )
                    }
                    className="rounded-lg border bg-background px-2 py-2 text-sm"
                  >
                    <option value="item">Product</option>
                    <option value="listing">Listing</option>
                  </select>
                  <select
                    value={m.id}
                    onChange={(e) =>
                      setMembers((prev) => prev.map((x, xi) => (xi === i ? { ...x, id: e.target.value } : x)))
                    }
                    className="min-w-48 flex-1 rounded-lg border bg-background px-2 py-2 text-sm"
                  >
                    <option value="">Select…</option>
                    {memberOptions(m.kind).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  {draftAxes.map((a) => (
                    <select
                      key={a.name}
                      value={m.values[a.name] || ""}
                      onChange={(e) =>
                        setMembers((prev) =>
                          prev.map((x, xi) =>
                            xi === i ? { ...x, values: { ...x.values, [a.name]: e.target.value } } : x,
                          ),
                        )
                      }
                      className="rounded-lg border bg-background px-2 py-2 text-sm"
                      aria-label={`${a.name} value`}
                    >
                      <option value="">{a.name}…</option>
                      {a.values.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  ))}
                  <button
                    onClick={() => setMembers((prev) => prev.filter((_, xi) => xi !== i))}
                    className="text-muted-foreground hover:text-destructive"
                    aria-label="Remove member"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <button
              onClick={() => setMembers((prev) => [...prev, { kind: "item", id: "", values: {} }])}
              className="mt-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <Plus className="h-4 w-4" /> Add a product
            </button>
            {products.length === 0 && listings.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">
                You have no products or listings yet — add products first, then build variant groups from them.
              </p>
            )}
          </div>

          {formError && <p className="mt-4 rounded-lg bg-destructive/10 px-4 py-2 text-sm text-destructive">{formError}</p>}
          <div className="mt-5 flex gap-3">
            <button
              onClick={save}
              disabled={saveDisabled}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {saving ? "Saving…" : editing ? "Save changes" : "Create variant group"}
            </button>
            <button onClick={closeForm} className="rounded-lg border px-4 py-2 text-sm hover:bg-muted">
              Cancel
            </button>
          </div>
        </div>
      )}

      {groups.length === 0 && !formOpen ? (
        <SellerLeafEmpty
          icon={Layers}
          title="No variant groups yet"
          description="Variant groups let you link listings that differ by size, color, flavor, or other attributes so shoppers can switch between them. Use “Create variant group” above to make your first one."
        />
      ) : (
        groups.length > 0 && (
          <SellerTable
            rows={groups as unknown as Record<string, unknown>[]}
            empty={<></>}
            columns={[
              { header: "Group", cell: (g) => <span className="font-medium">{field(g, "name")}</span> },
              {
                header: "Axes",
                cell: (g) => {
                  const ax = (g as unknown as VariantGroup).axes || []
                  return (
                    <span className="text-muted-foreground">
                      {ax.length === 0 ? "—" : ax.map((a) => `${a.name}: ${a.values.join(", ")}`).join(" · ")}
                    </span>
                  )
                },
              },
              {
                header: "Members",
                cell: (g) => {
                  const grp = g as unknown as VariantGroup
                  const ms = grp.members || []
                  return (
                    <span className="text-muted-foreground">
                      {ms.length === 0
                        ? "—"
                        : ms
                            .map((m) => {
                              const vals = grp.axes
                                .map((a) => m.values?.[a.name])
                                .filter(Boolean)
                                .join(" / ")
                              return vals ? `${m.name || m.id} (${vals})` : m.name || m.id
                            })
                            .join(", ")}
                    </span>
                  )
                },
              },
              { header: "Updated", cell: (g) => fmtDate(g.updated_at || g.created_at) },
              {
                header: "",
                cell: (g) => (
                  <span className="flex gap-3">
                    <button
                      onClick={() => openEdit(g as unknown as VariantGroup)}
                      className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      onClick={() => remove(g as unknown as VariantGroup)}
                      className="inline-flex items-center gap-1 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  </span>
                ),
              },
            ]}
          />
        )
      )}
    </div>
  )
}
