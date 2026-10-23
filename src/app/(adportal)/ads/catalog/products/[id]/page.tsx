import { redirect } from "next/navigation";

// Catalog products ride the platform commerce catalog; the catalog
// manager is where ad catalogs and their sources are managed.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await params;
  redirect("/ads/catalog");
}
