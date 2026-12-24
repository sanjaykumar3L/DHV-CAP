import { useEffect, useState } from "react";
import { fetchTrends, type TrendsResponse } from "../api/client";
import { PlotlyChart } from "../charts/PlotlyChart";
import { ChartCard } from "../components/ChartCard";
import { useResolvedTheme } from "../components/ThemeSelect";

export function TimePage() {
  const [data, setData] = useState<TrendsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const theme = useResolvedTheme();

  const blue = theme === "dark" ? "#56b4e9" : "#0072b2";
  const orange = theme === "dark" ? "#e69f00" : "#d55e00";
  const teal = theme === "dark" ? "#22c5a6" : "#009e73";
  const muted = theme === "dark" ? "#94a3b8" : "#64748b";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchTrends()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load trends.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <section className="rounded-lg border p-8 text-center text-sm" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)", color: "var(--text-muted)" }}>
        Loading separate historical time series...
      </section>
    );
  }
  if (error || !data) {
    return (
      <section role="alert" className="rounded-lg border p-6 text-sm" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--status-warn)" }}>
        {error ?? "Unable to load time series data."}
      </section>
    );
  }

  const { primary, national, time_of_day: tod, monthly_stl: stl } = data.datasets;

  // Build non-interpolated national series:
  // Sparse points (1970, 1980, 1990) are plotted as markers only;
  // Annual span (1994-2017) gets a continuous line so gaps are shown honestly!
  const sparseNat = national.series.filter((r) => r.year < 1994);
  const annualNat = national.series.filter((r) => r.year >= 1994);
  const peakBand = [...tod.band_totals].sort((a, b) => b.accidents - a.accidents)[0];

  return (
    <div className="space-y-8">
      <div
        className="rounded-lg border px-4 py-3 text-xs leading-relaxed"
        style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}
      >
        <strong>Strict Dataset Separation:</strong> Three different datasets are shown in separate bands below and are <strong>never merged</strong> into one trend:
        (1) <em>News Crashes</em> (2021-12-30 to 2023-12-30, fatal only),
        (2) <em>National Totals</em> (1970, 1980, 1990, 1994–2017 with honest gaps), and
        (3) <em>2001–2014 State Aggregates</em> (no separate Telangana; lower than national totals in some years).
      </div>

      {/* SECTION 1: Primary News Crashes (2021-12-30 to 2023-12-30) */}
      <section aria-labelledby="sec-news-time" className="space-y-3 border-s-4 ps-4" style={{ borderColor: orange }}>
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: orange }}>
            Dataset A &middot; News Reports (Fatal Only, 2021–2023)
          </span>
          <h3 id="sec-news-time" className="text-lg font-bold">
            Monthly Reported Fatal Crashes (Derived from Crash Date)
          </h3>
        </div>
        <ChartCard
          title="News Crashes: Monthly Crashes & Persons Killed"
          finding={`Covers 2021-12-30 to 2023-12-30 (n = ${primary.record_count.toLocaleString()}). Partial edge months (2021-12: 2 days; 2023-12: 30 days) are marked with open diamond points.`}
          source={primary.source}
          years={primary.years}
          recordCount={primary.record_count}
        >
          <PlotlyChart
            ariaLabel="Line chart of monthly Times of India reported fatal crashes and killed"
            height={270}
            data={[
              {
                type: "scatter",
                mode: "lines+markers",
                name: "Crashes",
                x: primary.monthly_series.map((r) => r.year_month),
                y: primary.monthly_series.map((r) => r.crashes),
                line: { color: orange, width: 2 },
                marker: {
                  size: primary.monthly_series.map((r) => (r.is_partial_month ? 8 : 5)),
                  symbol: primary.monthly_series.map((r) => (r.is_partial_month ? "diamond-open" : "circle")),
                },
                hovertemplate: "%{x}: %{y} crashes<extra></extra>",
              },
              {
                type: "scatter",
                mode: "lines+markers",
                name: "Killed",
                x: primary.monthly_series.map((r) => r.year_month),
                y: primary.monthly_series.map((r) => r.killed),
                line: { color: blue, width: 2 },
                marker: {
                  size: primary.monthly_series.map((r) => (r.is_partial_month ? 8 : 5)),
                  symbol: primary.monthly_series.map((r) => (r.is_partial_month ? "diamond-open" : "circle")),
                },
                hovertemplate: "%{x}: %{y} killed<extra></extra>",
              },
            ]}
            layout={{
              legend: { orientation: "h", y: 1.15 },
              xaxis: { title: { text: "Crash month (YYYY-MM)" }, type: "category" },
              yaxis: { title: { text: "Count" } },
            }}
          />
        </ChartCard>
      </section>

      {/* SECTION 2: National Long-Term Totals (1970, 1980, 1990, 1994-2017) */}
      <section aria-labelledby="sec-nat-time" className="space-y-3 border-s-4 ps-4" style={{ borderColor: blue }}>
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: blue }}>
            Dataset B &middot; Official National Totals (1970–2017, Non-Uniform Gaps)
          </span>
          <h3 id="sec-nat-time" className="text-lg font-bold">
            Long-Term National Road Accidents &amp; Deaths (No Interpolation)
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ChartCard
            title="Total Road Accidents (Sparse 1970–1990; Annual 1994–2017)"
            finding="Recorded years only: 1970, 1980, 1990, and 1994–2017. Missing years are NOT interpolated and the x-axis uses true calendar spacing."
            source={national.source}
            years={national.years}
            recordCount={national.record_count}
          >
            <PlotlyChart
              ariaLabel="Time series of national total road accidents showing honest gaps before 1994"
              height={260}
              data={[
                {
                  type: "scatter",
                  mode: "markers",
                  name: "Sparse years (no line)",
                  x: sparseNat.map((r) => r.year),
                  y: sparseNat.map((r) => r.accidents),
                  marker: { color: blue, size: 9, symbol: "circle-open", line: { width: 2, color: blue } },
                  hovertemplate: "%{x}: %{y:,} accidents (isolated year)<extra></extra>",
                },
                {
                  type: "scatter",
                  mode: "lines+markers",
                  name: "Annual (1994–2017)",
                  x: annualNat.map((r) => r.year),
                  y: annualNat.map((r) => r.accidents),
                  line: { color: blue, width: 2 },
                  marker: { size: 4 },
                  hovertemplate: "%{x}: %{y:,} accidents<extra></extra>",
                },
              ]}
              layout={{
                legend: { orientation: "h", y: 1.15 },
                xaxis: { title: { text: "Calendar year (true numeric scale)" }, range: [1968, 2019] },
                yaxis: { title: { text: "Accidents" } },
              }}
            />
          </ChartCard>

          <ChartCard
            title="Persons Killed &amp; Accidents per 10k Vehicles"
            finding="2017 registered vehicles and road length are not available (blank in source file); no values are filled."
            source={national.source}
            years={national.years}
            recordCount={national.record_count}
          >
            <PlotlyChart
              ariaLabel="National persons killed showing sparse gap before 1994"
              height={260}
              data={[
                {
                  type: "scatter",
                  mode: "markers",
                  name: "Killed (sparse years)",
                  x: sparseNat.map((r) => r.year),
                  y: sparseNat.map((r) => r.killed),
                  marker: { color: orange, size: 9, symbol: "circle-open", line: { width: 2, color: orange } },
                  hovertemplate: "%{x}: %{y:,} killed (isolated year)<extra></extra>",
                },
                {
                  type: "scatter",
                  mode: "lines+markers",
                  name: "Killed (1994–2017)",
                  x: annualNat.map((r) => r.year),
                  y: annualNat.map((r) => r.killed),
                  line: { color: orange, width: 2 },
                  marker: { size: 4 },
                  hovertemplate: "%{x}: %{y:,} killed<extra></extra>",
                },
                {
                  type: "scatter",
                  mode: "lines+markers",
                  name: "Accidents / 10k vehicles (1994–2016)",
                  x: annualNat.filter((r) => r.accidents_per_10k_vehicles !== null).map((r) => r.year),
                  y: annualNat.filter((r) => r.accidents_per_10k_vehicles !== null).map((r) => r.accidents_per_10k_vehicles),
                  yaxis: "y2",
                  line: { color: teal, width: 2, dash: "dot" },
                  marker: { size: 4 },
                  hovertemplate: "%{x}: %{y} per 10k vehicles<extra></extra>",
                },
              ]}
              layout={{
                legend: { orientation: "h", y: 1.24 },
                xaxis: { title: { text: "Calendar year (true numeric scale)" }, range: [1968, 2019] },
                yaxis: { title: { text: "Persons killed" } },
                yaxis2: { title: { text: "Per 10k vehicles" }, overlaying: "y", side: "right", showgrid: false },
                margin: { l: 56, r: 56, t: 52, b: 44 },
              }}
            />
          </ChartCard>
        </div>
      </section>

      {/* SECTION 3: 2001-2014 State-Level Seasonality & Time of Day */}
      <section aria-labelledby="sec-2001-time" className="space-y-3 border-s-4 ps-4" style={{ borderColor: teal }}>
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: teal }}>
            Dataset C &middot; Historical State Summaries (2001–2014, No Separate Telangana)
          </span>
          <h3 id="sec-2001-time" className="text-lg font-bold">
            Monthly Seasonality, STL Decomposition &amp; 3-Hour Time-of-Day Bands
          </h3>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
            Kept separate from Dataset A &amp; B: totals are lower than <em>Road_Accidents_India.xls</em> in some years (2001: 323,720 vs 405,637).
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ChartCard
            title="Time-of-Day Bands (2001–2014 State Aggregate)"
            finding={`Peak band is ${peakBand.band} (${peakBand.share_pct}%). Day (06–18 hrs): ${tod.day_vs_night.day_06_18_share_pct}% · Night (18–06 hrs): ${tod.day_vs_night.night_18_06_share_pct}%.`}
            source={tod.source}
            years={tod.years}
            recordCount={tod.record_count}
          >
            <PlotlyChart
              ariaLabel="Bar chart of 2001-2014 accidents by 3-hour time band"
              height={260}
              data={[
                {
                  type: "bar",
                  x: tod.band_totals.map((b) => b.band),
                  y: tod.band_totals.map((b) => b.accidents),
                  marker: { color: tod.band_totals.map((b) => (b.is_day ? orange : blue)) },
                  hovertemplate: "%{x}: %{y:,} accidents<extra></extra>",
                },
              ]}
              layout={{
                xaxis: { title: { text: "3-hour band (orange = Day, blue = Night)" }, tickangle: -20 },
                yaxis: { title: { text: "Accidents (2001–2014 sum)" } },
              }}
            />
          </ChartCard>

          <ChartCard
            title="Monthly Seasonal Profile (Mean, 2001–2014)"
            finding={`Peak month: ${stl.peak_month_by_mean.month} (${stl.peak_month_by_mean.mean_accidents.toLocaleString()}, index ${stl.peak_month_by_mean.seasonal_index}); trough: ${stl.trough_month_by_mean.month} (${stl.trough_month_by_mean.mean_accidents.toLocaleString()}).`}
            source={stl.source}
            years={stl.years}
            recordCount={stl.record_count}
          >
            <PlotlyChart
              ariaLabel="Bar chart of average monthly road accidents from 2001 to 2014"
              height={260}
              data={[
                {
                  type: "bar",
                  x: stl.monthly_profile.map((m) => m.month.slice(0, 3)),
                  y: stl.monthly_profile.map((m) => m.mean_accidents),
                  marker: { color: teal },
                  hovertemplate: "%{x}: %{y:,.1f} mean accidents<extra></extra>",
                },
              ]}
              layout={{
                xaxis: { title: { text: "Month" } },
                yaxis: { title: { text: "Mean monthly accidents" } },
              }}
            />
          </ChartCard>
        </div>

        <ChartCard
          title="STL Decomposition (168 Months, period = 12, robust)"
          finding={`Trend strength = ${stl.trend_strength}, seasonal strength = ${stl.seasonal_strength}.`}
          source={stl.source}
          years={stl.years}
          recordCount={stl.record_count}
        >
          <PlotlyChart
            ariaLabel="STL decomposition of 2001-2014 monthly road accidents into observed, trend, seasonal, and residual components"
            height={300}
            data={[
              {
                type: "scatter",
                mode: "lines",
                name: "Observed",
                x: stl.stl_series.map((r) => r.date),
                y: stl.stl_series.map((r) => r.observed),
                line: { color: muted, width: 1.2 },
              },
              {
                type: "scatter",
                mode: "lines",
                name: "Trend",
                x: stl.stl_series.map((r) => r.date),
                y: stl.stl_series.map((r) => r.trend),
                line: { color: blue, width: 2.5 },
              },
              {
                type: "scatter",
                mode: "lines",
                name: "Seasonal",
                x: stl.stl_series.map((r) => r.date),
                y: stl.stl_series.map((r) => r.seasonal),
                yaxis: "y2",
                line: { color: teal, width: 1.5 },
              },
            ]}
            layout={{
              legend: { orientation: "h", y: 1.15 },
              xaxis: { title: { text: "Month (2001-01 to 2014-12)" } },
              yaxis: { title: { text: "Observed & Trend" } },
              yaxis2: { title: { text: "Seasonal (±)" }, overlaying: "y", side: "right", showgrid: false },
              margin: { l: 56, r: 56, t: 24, b: 44 },
            }}
          />
        </ChartCard>
      </section>
    </div>
  );
}
