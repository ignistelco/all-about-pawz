import { redirect } from "next/navigation"

// Legacy route — the listing editor now lives under /seller/catalog/listings/[id].
export default async function LegacyProductDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  redirect(`/seller/catalog/listings/${id}`)
}
