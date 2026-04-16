import { useState } from "react";

function formatPrice(price) {
  if (price === null || price === undefined) {
    return "Price not available";
  }
  return `Rs. ${price.toLocaleString("en-IN")}`;
}

function ProductCard({ item, loading = false }) {
  const [imageFailed, setImageFailed] = useState(false);

  if (loading) {
    return (
      <article className="card skeleton-card">
        <div className="card-image skeleton-block" />
        <div className="card-content">
          <div className="skeleton-line short" />
          <div className="skeleton-line" />
          <div className="skeleton-line medium" />
          <div className="skeleton-line short" />
        </div>
      </article>
    );
  }

  return (
    <article className="card">
      {item.image_url && !imageFailed ? (
        <img
          className="card-image"
          src={item.image_url}
          alt={item.name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <div className="card-image empty-image">No image</div>
      )}

      <div className="card-content">
        <p className={`source source-${item.source}`}>{item.source.toUpperCase()}</p>
        <h3>{item.name}</h3>
        <p className="price">{formatPrice(item.price)}</p>
        <div className="meta-row">
          <span>Rating: {item.rating ?? "N/A"}</span>
          <span>Reviews: {item.reviews_count ?? "N/A"}</span>
        </div>
        <a href={item.product_url} target="_blank" rel="noreferrer">
          View Product
        </a>
      </div>
    </article>
  );
}

export default ProductCard;
