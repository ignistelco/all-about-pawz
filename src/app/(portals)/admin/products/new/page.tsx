'use client';

// ============================================================================
// Admin → Products → New (/admin/products/new)
//
// The canonical "create a product" URL. The products UI is a modal over the
// list (see ../page.tsx), but anything that routes here — nav links,
// bookmarks, the address bar — must land on the create form, not a 404.
// Renders the products page with the New Product form already open.
// ============================================================================

import ProductsPage from '../page';

export default function NewProductPage() {
  return <ProductsPage initialShowForm />;
}
