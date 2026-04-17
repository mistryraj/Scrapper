import { useState } from "react";

function formatPrice(price) {
  if (price === null || price === undefined) {
    return "Price not available";
  }
  const value = typeof price === "number" ? price : Number(String(price).replace(/[^\d.-]/g, ""));
  if (!Number.isFinite(value)) return "Price not available";
  return `Rs ${value.toLocaleString("en-IN")}`;
}

function ProductCard({ item, loading = false }) {
  const [imageFailed, setImageFailed] = useState(false);
  const safeRating = item?.rating ?? "N/A";
  const safeReviews = item?.reviews_count ?? "N/A";
  const source = item?.source ? item.source.toLowerCase() : "unknown";

  if (loading) {
    return (
      <article className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900/70 shadow-xl">
        <div className="aspect-[4/3] animate-pulse bg-slate-800" />
        <div className="space-y-3 p-4">
          <div className="h-5 w-1/3 animate-pulse rounded-full bg-slate-800" />
          <div className="h-4 w-11/12 animate-pulse rounded bg-slate-800" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-slate-800" />
          <div className="h-8 w-28 animate-pulse rounded-lg bg-slate-800" />
        </div>
      </article>
    );
  }

  return (
    <article className="group overflow-hidden rounded-2xl border border-white/10 bg-slate-900/75 shadow-lg shadow-slate-950/35 transition duration-300 hover:-translate-y-1 hover:border-sky-400/60 hover:shadow-2xl">
      <div className="relative aspect-[4/3] overflow-hidden bg-slate-900">
        {item.image_url && !imageFailed ? (
          <img
            className="h-full w-full object-cover object-center transition duration-500 group-hover:scale-105"
            src={item.image_url}
            alt={item.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-800 to-slate-900 text-sm text-slate-400">
            No image available
          </div>
        )}
      </div>

      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${
              source === "amazon"
                ? "border-orange-300/30 bg-orange-500/10 text-orange-300"
                : source === "flipkart"
                  ? "border-sky-300/30 bg-sky-500/10 text-sky-300"
                  : "border-slate-400/30 bg-slate-500/10 text-slate-300"
            }`}
          >
            {source}
          </span>
          <span className="rounded-full border border-amber-300/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200">
            {safeRating} ★
          </span>
        </div>

        <h3
          title={item.name}
          className="min-h-[44px] overflow-hidden text-sm font-semibold leading-5 text-slate-100"
          style={{
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
          }}
        >
          {item.name}
        </h3>

        <p className="text-xl font-bold tracking-tight text-white">{formatPrice(item.price)}</p>

        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>{safeReviews} reviews</span>
          <span>{item.price ? "Live price" : "Unavailable"}</span>
        </div>

        <a
          href={item.product_url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-9 items-center justify-center rounded-lg border border-sky-400/40 px-3 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/10 hover:text-white"
        >
          View Product
        </a>
      </div>
    </article>
  );
}

export default ProductCard;
