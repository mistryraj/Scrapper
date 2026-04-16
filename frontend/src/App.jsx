import { useMemo, useRef, useState } from "react";
import ProductGrid from "./components/ProductGrid";

const API_BASE_URL = "http://127.0.0.1:8000";

function App() {
  const [query, setQuery] = useState("iphone");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastFetchMs, setLastFetchMs] = useState(null);
  const [data, setData] = useState({
    query: "",
    total_results: 0,
    results: [],
    trending_products: [],
    best_selling_products: [],
    warnings: [],
  });
  const abortRef = useRef(null);

  const hasData = useMemo(() => data.results.length > 0, [data.results.length]);
  const visibleWarnings = useMemo(() => {
    if (!data.warnings) return [];
    if (hasData) {
      return data.warnings.filter((w) => !w.includes("timed out while scraping"));
    }
    return data.warnings;
  }, [data.warnings, hasData]);
  const quickSearches = ["iphone", "samsung tv", "washing machine", "laptop"];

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
      const response = await fetch(
        `${API_BASE_URL}/search?q=${encodeURIComponent(trimmed)}&limit=5`,
        { signal: abortRef.current.signal }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.detail || "Failed to fetch products.");
      }
      setData(result);
      setLastFetchMs(Math.round(performance.now() - startedAt));
    } catch (err) {
      if (err.name === "AbortError") {
        return;
      }
      setError(err.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="page">
      <header className="hero">
        <div>
          <p className="eyebrow">Realtime Price Intelligence</p>
          <h1>Product Scraper Dashboard</h1>
          <p>Live data from Amazon + Flipkart with trending and best-selling picks.</p>
        </div>
        <div className="hero-stats">
          <div className="stat-card">
            <span>Total Results</span>
            <strong>{data.total_results || 0}</strong>
          </div>
          <div className="stat-card">
            <span>Response Time</span>
            <strong>{lastFetchMs ? `${lastFetchMs} ms` : "--"}</strong>
          </div>
        </div>
      </header>

      <section className="search-panel">
        <form className="search-form" onSubmit={handleSearch}>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search products: iPhone, TV, washing machine..."
          />
          <button type="submit" disabled={loading}>
            {loading ? "Searching..." : "Search"}
          </button>
        </form>
        <div className="quick-searches">
          {quickSearches.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => setQuery(term)}
              className="chip"
              disabled={loading}
            >
              {term}
            </button>
          ))}
        </div>
      </section>

      {error && <p className="error">{error}</p>}
      {visibleWarnings.length > 0 && (
        <div className="warning-box">
          {visibleWarnings.map((warning, index) => (
            <p key={`${warning}-${index}`}>Warning: {warning}</p>
          ))}
        </div>
      )}

      {(hasData || loading) && (
        <>
          <section>
            <h2>Results ({data.total_results})</h2>
            <ProductGrid items={loading ? [] : data.results} emptyText="No products found." loading={loading} />
          </section>

          <section>
            <h2>Trending Products</h2>
            <ProductGrid
              items={loading ? [] : data.trending_products}
              emptyText="No trending products yet."
              loading={loading}
            />
          </section>

          <section>
            <h2>Best-Selling Products</h2>
            <ProductGrid
              items={loading ? [] : data.best_selling_products}
              emptyText="No best-selling products yet."
              loading={loading}
            />
          </section>
        </>
      )}
    </div>
  );
}

export default App;
