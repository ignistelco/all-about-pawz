import { Skeleton } from "@/components/ui/skeleton"

// Shown instantly on every category-page navigation (the shell + header +
// grid resolve server-side from the live taxonomy). The market chrome
// (utility bar / market header / footer) mounts with the skeleton — it's a
// client shell, so the header paints immediately.
export default function CategoryLoading() {
  return (
    <div className="pawz-landing pawz-market">
      <div className="announcement marketplace-utility">
        <span>Shop worldwide</span>
        <span>Secure checkout</span>
        <span>Order tracking</span>
        <span className="utility-locale">
          Deliver to <strong>United States · USD $</strong>⌄
        </span>
      </div>
      <header className="market-header">
        <div className="container head">
          <div className="head-start">
            <span className="market-head-skeleton" aria-hidden="true" />
          </div>
          <span className="market-brand-skeleton" aria-hidden="true">all about pawz.</span>
          <span className="market-search-skeleton" aria-hidden="true" />
          <span className="market-actions-skeleton" aria-hidden="true" />
        </div>
      </header>
      <div className="container" aria-busy="true" role="status" aria-label="Loading category">
        <Skeleton className="mt-8 h-3 w-56 rounded-none" />
        <Skeleton className="mt-4 h-10 w-[420px] max-w-full rounded-none" />
        <Skeleton className="mt-3 h-3 w-72 rounded-none" />
        <div className="mt-10 grid gap-8 lg:grid-cols-[270px_1fr]">
          <div className="hidden space-y-3 lg:block">
            {Array.from({ length: 10 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full rounded-none" />
            ))}
          </div>
          <div>
            <div className="products marketgrid">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="product marketcard" aria-hidden="true">
                  <Skeleton className="aspect-[4/4.7] w-full rounded-none" />
                  <div className="space-y-2 p-3">
                    <Skeleton className="h-2.5 w-1/3 rounded-none" />
                    <Skeleton className="h-4 w-4/5 rounded-none" />
                    <Skeleton className="h-4 w-1/4 rounded-none" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
