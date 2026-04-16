import ProductCard from "./ProductCard";

function ProductGrid({ items, emptyText, loading = false }) {
  if (loading && (!items || items.length === 0)) {
    return (
      <div className="grid">
        {Array.from({ length: 6 }).map((_, idx) => (
          <ProductCard key={`skeleton-${idx}`} loading />
        ))}
      </div>
    );
  }

  if (!items || items.length === 0) {
    return <p className="empty">{emptyText}</p>;
  }

  return (
    <div className="grid">
      {items.map((item, index) => (
        <ProductCard key={`${item.source}-${item.product_url}-${index}`} item={item} />
      ))}
    </div>
  );
}

export default ProductGrid;
