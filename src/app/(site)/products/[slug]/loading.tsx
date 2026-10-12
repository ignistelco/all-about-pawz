// Product page loading skeleton — shows while ISR renders on first request.
// "One moment" UX: buy box, image, and description placeholders.

export default function ProductLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 lg:px-12">
      <div className="animate-pulse">
        {/* Breadcrumb */}
        <div className="h-4 w-64 rounded bg-neutral-200" />

        <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_400px]">
          {/* Gallery */}
          <div>
            <div className="aspect-square rounded-lg bg-neutral-200" />
            <div className="mt-4 grid grid-cols-4 gap-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="aspect-square rounded bg-neutral-200" />
              ))}
            </div>
          </div>

          {/* Buy box */}
          <div className="space-y-4">
            <div className="h-8 w-3/4 rounded bg-neutral-200" />
            <div className="h-4 w-1/2 rounded bg-neutral-200" />
            <div className="h-12 w-full rounded bg-neutral-200" />
            <div className="h-10 w-full rounded-md bg-[#002B5C]/20" />
            <div className="flex items-center justify-center gap-2 py-4">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#002B5C] border-t-transparent" />
              <p className="text-sm font-medium text-[#002B5C]">
                One moment — loading product details…
              </p>
            </div>
          </div>
        </div>

        {/* Description */}
        <div className="mt-12 space-y-3">
          <div className="h-6 w-48 rounded bg-neutral-200" />
          <div className="h-4 w-full rounded bg-neutral-200" />
          <div className="h-4 w-5/6 rounded bg-neutral-200" />
          <div className="h-4 w-4/6 rounded bg-neutral-200" />
        </div>
      </div>
    </div>
  );
}
