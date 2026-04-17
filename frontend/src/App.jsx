import { useEffect, useMemo, useRef, useState } from "react";
import ProductGrid from "./components/ProductGrid";
import DashboardCharts from "./components/DashboardCharts";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";
const API_PORT_CANDIDATES = [8000, 8001, 8002, 8003, 8010];
const REQUIRED_API_VERSION = "0.2.0";
const quickSearches = ["iphone 15", "samsung tv", "gaming laptop", "washing machine"];

async function checkBackendHealth(baseUrl, timeoutMs = 1200) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}/health`, { signal: controller.signal });
    if (!response.ok) return false;
    const payload = await response.json();
    return (
      payload?.status === "ok" &&
      payload?.service === "Product Scraper API" &&
      payload?.api_version === REQUIRED_API_VERSION
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

async function discoverBackendBaseUrl() {
  if (API_BASE_URL) return API_BASE_URL;

  const host = window.location.hostname || "127.0.0.1";
  const candidates = API_PORT_CANDIDATES.flatMap((port) => [
    `http://${host}:${port}`,
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
  ]);
  const uniqueCandidates = [...new Set(candidates)];

  for (const baseUrl of uniqueCandidates) {
    // Probe known backend ports and use the first healthy one.
    // This avoids frontend breakage when one port is already occupied.
    // eslint-disable-next-line no-await-in-loop
    const isHealthy = await checkBackendHealth(baseUrl);
    if (isHealthy) return baseUrl;
  }

  throw new Error(
    `Compatible backend is not reachable (expected api_version ${REQUIRED_API_VERSION}). Start backend with: cd backend && .venv\\Scripts\\activate && python run_server.py`
  );
}

function normalizeNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[^\d.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function computeDashboardStats(data) {
  const merged = [
    ...(data.results || []),
    ...(data.trending_products || []),
    ...(data.best_selling_products || []),
  ];

  const unique = [];
  const seen = new Set();
  for (const product of merged) {
    const key = product.product_url || `${product.name}-${product.source}-${product.price}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(product);
    }
  }

  const prices = unique.map((item) => normalizeNumber(item.price)).filter((price) => price !== null);
  const ratings = unique
    .map((item) => normalizeNumber(item.rating))
    .filter((rating) => rating !== null && rating >= 0);

  const avgPrice = prices.length
    ? Math.round(prices.reduce((sum, value) => sum + value, 0) / prices.length)
    : null;
  const avgRating = ratings.length
    ? (ratings.reduce((sum, value) => sum + value, 0) / ratings.length).toFixed(1)
    : null;

  return {
    total: unique.length,
    avgPrice,
    avgRating,
  };
}

function App() {
  const [query, setQuery] = useState("iphone");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastFetchMs, setLastFetchMs] = useState(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [data, setData] = useState({
    query: "",
    total_results: 0,
    results: [],
    trending_products: [],
    best_selling_products: [],
    warnings: [],
  });
  const abortRef = useRef(null);
  const apiBaseRef = useRef(API_BASE_URL);
  const [apiBase, setApiBase] = useState(API_BASE_URL);

  const hasData = useMemo(
    () => data.results.length > 0 || data.trending_products.length > 0 || data.best_selling_products.length > 0,
    [data.results.length, data.trending_products.length, data.best_selling_products.length]
  );

  const visibleWarnings = useMemo(() => {
    if (!data.warnings) return [];
    if (hasData) {
      return data.warnings.filter((w) => !w.includes("timed out while scraping"));
    }
    return data.warnings;
  }, [data.warnings, hasData]);

  const stats = useMemo(() => computeDashboardStats(data), [data]);

  useEffect(() => {
    let cancelled = false;
    async function bootstrapBackend() {
      if (API_BASE_URL) {
        apiBaseRef.current = API_BASE_URL;
        return;
      }
      try {
        const baseUrl = await discoverBackendBaseUrl();
        if (cancelled) return;
        apiBaseRef.current = baseUrl;
        setApiBase(baseUrl);
      } catch (err) {
        if (cancelled) return;
        setError(err.message || "Backend is not reachable.");
      }
    }
    bootstrapBackend();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSearch(event) {
    event.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setError("Please enter at least 2 characters.");
      return;
    }

    setLoading(true);
    setError("");
    const startedAt = performance.now();

    if (abortRef.current) {
      abortRef.current.abort();
    }
    abortRef.current = new AbortController();

    try {
      let baseUrl = apiBaseRef.current;
      if (!baseUrl) {
        baseUrl = await discoverBackendBaseUrl();
        apiBaseRef.current = baseUrl;
        setApiBase(baseUrl);
      }

      const response = await fetch(
        `${baseUrl}/search?q=${encodeURIComponent(trimmed)}&limit=5`,
        { signal: abortRef.current.signal }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.detail || "Failed to fetch products.");
      }
      setData(result);
      setHasSearched(true);
      setLastFetchMs(Math.round(performance.now() - startedAt));
    } catch (err) {
      if (err.name === "AbortError") return;
      setError(err.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(circle_at_top_right,_rgba(56,189,248,0.15),_transparent_35%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(circle_at_top_left,_rgba(129,140,248,0.15),_transparent_30%)]" />

      <main className="relative mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <header className="grid gap-4 lg:grid-cols-[1fr_420px]">
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-6 shadow-2xl shadow-slate-950/40 backdrop-blur-md">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-300">Product Intelligence Suite</p>
            <h1 className="mt-3 text-3xl font-bold leading-tight sm:text-4xl">Premium Scraper Analytics Dashboard</h1>
            <p className="mt-3 max-w-2xl text-sm text-slate-300 sm:text-base">
              Compare Amazon and Flipkart products with clean cards, visual insights, and realtime search analytics.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <article className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-900 to-slate-800 p-4 shadow-lg">
              <p className="text-xs text-slate-400">Total Products</p>
              <p className="mt-2 text-2xl font-semibold">{stats.total}</p>
            </article>
            <article className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-900 to-slate-800 p-4 shadow-lg">
              <p className="text-xs text-slate-400">Avg Price</p>
              <p className="mt-2 text-2xl font-semibold">
                {stats.avgPrice ? `Rs ${stats.avgPrice.toLocaleString("en-IN")}` : "--"}
              </p>
            </article>
            <article className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-900 to-slate-800 p-4 shadow-lg">
              <p className="text-xs text-slate-400">Avg Rating</p>
              <p className="mt-2 text-2xl font-semibold">{stats.avgRating ?? "--"}</p>
            </article>
            <article className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-900 to-slate-800 p-4 shadow-lg">
              <p className="text-xs text-slate-400">Response Time</p>
              <p className="mt-2 text-2xl font-semibold">{lastFetchMs ? `${lastFetchMs} ms` : "--"}</p>
            </article>
          </div>
        </header>

        <section className="mt-5 rounded-2xl border border-white/10 bg-slate-900/70 p-4 shadow-xl backdrop-blur-md sm:p-5">
          <form className="grid gap-3 sm:grid-cols-[1fr_auto]" onSubmit={handleSearch}>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search products: iPhone, TV, washing machine..."
              className="h-12 rounded-xl border border-slate-700 bg-slate-950/80 px-4 text-slate-100 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-500/20"
            />
            <button
              type="submit"
              disabled={loading}
              className="h-12 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 px-6 font-semibold text-white shadow-lg shadow-sky-900/30 transition hover:-translate-y-0.5 hover:shadow-xl disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0"
            >
              {loading ? "Analyzing..." : "Search"}
            </button>
          </form>

          <div className="mt-3 flex flex-wrap gap-2">
            {quickSearches.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setQuery(term)}
                disabled={loading}
                className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:-translate-y-0.5 hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {term}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-400">
            Backend: {apiBase || "Auto-detecting..."}
          </p>
        </section>

        {!!error && (
          <div className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            <p className="font-semibold">Search failed</p>
            <p className="mt-1">{error}</p>
          </div>
        )}

        {visibleWarnings.length > 0 && (
          <div className="mt-4 rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm text-amber-200">
            {visibleWarnings.map((warning, index) => (
              <p key={`${warning}-${index}`} className="mt-1 first:mt-0">
                {warning}
              </p>
            ))}
          </div>
        )}

        <DashboardCharts
          loading={loading}
          products={data.results}
          trendingProducts={data.trending_products}
          bestSellingProducts={data.best_selling_products}
        />

        {(hasData || loading || hasSearched) && (
          <div className="mt-6 space-y-8">
            <section>
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                <h2 className="text-xl font-semibold text-white">Search Results</h2>
                <p className="text-sm text-slate-400">{data.total_results || 0} matching products</p>
              </div>
              <ProductGrid items={loading ? [] : data.results} loading={loading} emptyText="No products found for this search." />
            </section>

            <section>
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                <h2 className="text-xl font-semibold text-white">Trending Products</h2>
                <p className="text-sm text-slate-400">Current market momentum</p>
              </div>
              <ProductGrid
                items={loading ? [] : data.trending_products}
                loading={loading}
                emptyText="Trending products are not available right now."
              />
            </section>

            <section>
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                <h2 className="text-xl font-semibold text-white">Best-Selling Products</h2>
                <p className="text-sm text-slate-400">High-performing picks</p>
              </div>
              <ProductGrid
                items={loading ? [] : data.best_selling_products}
                loading={loading}
                emptyText="Best-selling products are not available right now."
              />
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
