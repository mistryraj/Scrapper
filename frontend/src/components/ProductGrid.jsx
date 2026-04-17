import ProductCard from "./ProductCard";

function ProductGrid({ items, emptyText, loading = false }) {
  if (loading && (!items || items.length === 0)) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 6 }).map((_, idx) => (
          <ProductCard key={`skeleton-${idx}`} loading />
        ))}
      </div>
    );
  }

  if (!items || items.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/45 px-6 py-10 text-center">
        <p className="text-sm font-medium text-slate-300">{emptyText}</p>
        <p className="mt-1 text-xs text-slate-500">Try another search term to load more products.</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {items.map((item, index) => (
        <ProductCard key={`${item.source}-${item.product_url}-${index}`} item={item} />
      ))}
    </div>
  );
}

export default ProductGrid;
