import { useMemo } from "react";
import {
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";

function normalizeNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[^\d.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function shortTitle(text) {
  if (!text) return "Untitled";
  return text.length > 22 ? `${text.slice(0, 22)}...` : text;
}

function DashboardCharts({ products = [], trendingProducts = [], bestSellingProducts = [], loading = false }) {
  const chartData = useMemo(() => {
    const combined = [...products, ...trendingProducts, ...bestSellingProducts];
    const unique = [];
    const seen = new Set();

    for (const item of combined) {
      const key = item.product_url || `${item.name}-${item.source}-${item.price}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(item);
      }
    }

    const priceComparison = (products || [])
      .map((item) => ({
        name: shortTitle(item.name),
        price: normalizeNumber(item.price),
        source: item.source,
      }))
      .filter((item) => item.price !== null)
      .sort((a, b) => b.price - a.price)
      .slice(0, 7);

    const ratingBuckets = [
      { bucket: "0-1", count: 0 },
      { bucket: "1-2", count: 0 },
      { bucket: "2-3", count: 0 },
      { bucket: "3-4", count: 0 },
      { bucket: "4-5", count: 0 },
    ];

    for (const item of unique) {
      const rating = normalizeNumber(item.rating);
      if (rating === null || rating < 0) continue;
      if (rating < 1) ratingBuckets[0].count += 1;
      else if (rating < 2) ratingBuckets[1].count += 1;
      else if (rating < 3) ratingBuckets[2].count += 1;
      else if (rating < 4) ratingBuckets[3].count += 1;
      else ratingBuckets[4].count += 1;
    }

    const topOverview = unique
      .map((item) => {
        const rating = normalizeNumber(item.rating);
        const reviews = normalizeNumber(item.reviews_count) ?? 0;
        const price = normalizeNumber(item.price) ?? 0;
        const score = rating ? Number((rating * Math.log10(reviews + 10)).toFixed(2)) : 0;
        return {
          name: shortTitle(item.name),
          score,
          price,
          source: item.source,
        };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    return { priceComparison, ratingBuckets, topOverview };
  }, [products, trendingProducts, bestSellingProducts]);

  if (loading) {
    return (
      <section className="mt-6 grid gap-4 xl:grid-cols-3">
        <article className="h-80 animate-pulse rounded-2xl border border-white/10 bg-slate-900/70" />
        <article className="h-80 animate-pulse rounded-2xl border border-white/10 bg-slate-900/70" />
        <article className="h-80 animate-pulse rounded-2xl border border-white/10 bg-slate-900/70" />
      </section>
    );
  }

  if (!chartData.priceComparison.length && !chartData.topOverview.length) return null;

  return (
    <section className="mt-6 grid gap-4 xl:grid-cols-3">
      <article className="rounded-2xl border border-white/10 bg-slate-900/75 p-4 shadow-xl">
        <div>
          <h3 className="text-base font-semibold text-white">Price Comparison</h3>
          <p className="mt-1 text-xs text-slate-400">Top searched products by price</p>
        </div>
        <div className="mt-3 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData.priceComparison} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
              <CartesianGrid stroke="#334155" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" stroke="#94a3b8" tickLine={false} axisLine={false} />
              <YAxis stroke="#94a3b8" tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: "10px" }}
                labelStyle={{ color: "#e2e8f0" }}
              />
              <Bar dataKey="price" fill="#60a5fa" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </article>

      <article className="rounded-2xl border border-white/10 bg-slate-900/75 p-4 shadow-xl">
        <div>
          <h3 className="text-base font-semibold text-white">Rating Distribution</h3>
          <p className="mt-1 text-xs text-slate-400">All products grouped by rating ranges</p>
        </div>
        <div className="mt-3 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={chartData.ratingBuckets}
                dataKey="count"
                nameKey="bucket"
                cx="50%"
                cy="50%"
                innerRadius={58}
                outerRadius={96}
                paddingAngle={4}
              >
                {chartData.ratingBuckets.map((entry) => (
                  <Cell
                    key={entry.bucket}
                    fill={
                      {
                        "0-1": "#ef4444",
                        "1-2": "#f97316",
                        "2-3": "#eab308",
                        "3-4": "#22c55e",
                        "4-5": "#3b82f6",
                      }[entry.bucket]
                    }
                  />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: "10px" }}
                labelStyle={{ color: "#e2e8f0" }}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </article>

      <article className="rounded-2xl border border-white/10 bg-slate-900/75 p-4 shadow-xl">
        <div>
          <h3 className="text-base font-semibold text-white">Top Products Overview</h3>
          <p className="mt-1 text-xs text-slate-400">Score from ratings and review volume</p>
        </div>
        <div className="mt-3 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData.topOverview} layout="vertical" margin={{ top: 8, right: 12, left: 8, bottom: 8 }}>
              <CartesianGrid stroke="#334155" strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" stroke="#94a3b8" tickLine={false} axisLine={false} />
              <YAxis dataKey="name" type="category" stroke="#94a3b8" tickLine={false} axisLine={false} width={110} />
              <Tooltip
                contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: "10px" }}
                labelStyle={{ color: "#e2e8f0" }}
              />
              <Bar dataKey="score" fill="#a78bfa" radius={[0, 8, 8, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </article>
    </section>
  );
}

export default DashboardCharts;
