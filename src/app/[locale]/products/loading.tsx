function ProductSkeleton() {
  return (
    <div className="rounded-xl overflow-hidden border border-border bg-card">
      <div className="skeleton aspect-[3/4]" />
      <div className="p-2.5 sm:p-4 space-y-2">
        <div className="skeleton h-2.5 rounded w-1/3" />
        <div className="skeleton h-3.5 rounded w-3/4" />
        <div className="skeleton h-4 rounded w-1/3" />
      </div>
    </div>
  );
}

export default function Loading() {
  return (
    <div className="container mx-auto px-3 sm:px-4 py-4 sm:py-8">
      {/* Breadcrumbs skeleton */}
      <div className="skeleton h-4 rounded w-40 mb-4 sm:mb-6" />

      {/* Title + count skeleton */}
      <div className="mb-6 sm:mb-8">
        <div className="skeleton h-8 rounded w-48 mb-2" />
        <div className="skeleton h-4 rounded w-24" />
      </div>

      {/* Filter bar skeleton */}
      <div className="flex flex-col gap-3 sm:gap-4 mb-6 sm:mb-8">
        <div className="skeleton h-12 rounded-lg" />
        <div className="flex gap-2">
          <div className="skeleton h-11 rounded-lg flex-1" />
          <div className="skeleton h-11 rounded-lg flex-1" />
        </div>
      </div>

      {/* Product grid skeleton */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 lg:gap-6">
        {Array.from({ length: 8 }).map((_, i) => (
          <ProductSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}
