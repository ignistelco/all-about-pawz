"use client";

// Product grid for the invite landing. Each card's button records the
// click (§06.08 invite performance) and then navigates to the product
// page; the attribution cookie /r set on the way in does the rest.

export interface InviteProduct {
  id: string;
  name: string;
  brand: string | null;
  slug: string | null;
  price: number | null;
  image: string | null;
}

export default function InviteGrid({
  code,
  products,
}: {
  code: string;
  products: InviteProduct[];
}) {
  const go = (p: InviteProduct) => {
    const href = p.slug ? `/products/${p.slug}` : "/shop";
    try {
      void fetch(`/api/invites/${encodeURIComponent(code)}/event`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "click" }),
        keepalive: true,
      }).catch(() => undefined);
    } catch {
      /* navigation proceeds regardless */
    }
    window.location.assign(href);
  };

  return (
    <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {products.map((p) => (
        <div
          key={p.id}
          className="overflow-hidden rounded-2xl border border-black/10 bg-white shadow-sm"
        >
          {p.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={p.image}
              alt={p.name}
              className="h-52 w-full object-cover"
              loading="lazy"
            />
          ) : (
            <div className="flex h-52 w-full items-center justify-center bg-[#eef2ed] text-[13px] opacity-60">
              {p.brand || "All About Pawz"}
            </div>
          )}
          <div className="p-5">
            {p.brand ? (
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] opacity-60">
                {p.brand}
              </p>
            ) : null}
            <p className="mt-1 text-[15px] font-medium leading-snug">{p.name}</p>
            {p.price !== null ? (
              <p className="mt-2 text-[15px] font-semibold">${p.price.toFixed(2)}</p>
            ) : null}
            <button
              type="button"
              onClick={() => go(p)}
              className="mt-4 w-full rounded-full border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-5 py-2.5 text-sm font-semibold"
            >
              View product
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
