import { useEffect, useState } from "react";
import { fetchTrends, type TrendsResponse } from "../api/client";
import { PlotlyChart } from "../charts/PlotlyChart";
import { ChartCard } from "../components/ChartCard";
import { useResolvedTheme } from "../components/ThemeSelect";
import {
  formatMonthName,
  formatYearMonth,
  getSemanticColors,
} from "../utils/display";

export function TimePage() {
  const [data, setData] = useState<TrendsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const theme = useResolvedTheme();
  const colors = getSemanticColors(theme);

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

  const sparseNat = national.series.filter((r) => r.year < 1994);
  const annualNat = national.series.filter((r) => r.year >= 1994);
  const peakBand = [...tod.band_totals].sort((a, b) => b.accidents - a.accidents)[0];

  const fullMonths = primary.monthly_series.filter((r) => !r.is_partial_month);
  const fullMonthMin =
    fullMonths.length > 0
      ? [...fullMonths].sort((a, b) => a.crashes - b.crashes)[0]
      : null;
  const fullMonthMax =
    fullMonths.length > 0
      ? [...fullMonths].sort((a, b) => b.crashes - a.crashes)[0]
      : null;
  const primaryFinding =
    fullMonthMin && fullMonthMax
      ? `Partial months (*) use open diamonds. Full months range ${fullMonthMin.crashes} (${formatYearMonth(fullMonthMin.year_month)}) to ${fullMonthMax.crashes} (${formatYearMonth(fullMonthMax.year_month)}) — uneven news coverage, not safety trends.`
      : "Months marked * are partial (open diamonds); uneven news coverage, not road-safety trends.";

  const vehRateRows = annualNat.filter((r) => r.accidents_per_10k_vehicles !== null);
  const firstVeh = vehRateRows[0];
  const lastVeh = vehRateRows[vehRateRows.length - 1];
  const killedRangeStart = annualNat[0];
  const killedRangeEnd = annualNat[annualNat.length - 1];
  const dualAxisFinding =
    firstVeh && lastVeh && killedRangeStart && killedRangeEnd
      ? `Rate/10k vehicles fell (${firstVeh.accidents_per_10k_vehicles} in ${firstVeh.year} → ${lastVeh.accidents_per_10k_vehicles} in ${lastVeh.year}) as fleets grew; deaths rose (${killedRangeStart.killed.toLocaleString()} → ${killedRangeEnd.killed.toLocaleString()}). 2017 fleet blank.`
      : "2017 registered vehicles and road length are blank in the source file.";

  const primaryLabels = primary.monthly_series.map((r) =>
    formatYearMonth(r.year_month, r.is_partial_month)
  );
  const partialHover = primary.monthly_series.map((r) =>
    r.is_partial_month
      ? r.year_month === "2021-12"
        ? " (partial month: 2 days)"
        : " (partial month: 30 days)"
      : ""
  );

  return (
    <div className="space-y-6">
      <div
        className="rounded-lg border px-4 py-2.5 text-xs leading-relaxed"
        style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}
      >
        <strong>Separate Datasets:</strong> Three historical sources appear in separate sections below and are <strong>never merged</strong> into one trend:
        (1) <em>News Crashes</em> (Dec 2021–Dec 2023, fatal only),
        (2) <em>National Totals</em> (1970, 1980, 1990, 1994–2017 with honest gaps), and
        (3) <em>2001–2014 State Summaries</em> (no separate Telangana; lower than national totals in some years).
      </div>

      {/* SECTION 1: Primary News Crashes */}
      <section aria-labelledby="sec-news-time" className="space-y-3 border-s-4 ps-4" style={{ borderColor: colors.tertiary }}>
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: colors.tertiary }}>
            Dataset A &middot; News Reports (Fatal Only, Dec 2021–Dec 2023)
          </span>
          <h3 id="sec-news-time" className="text-lg font-bold">
            Monthly Reported Fatal Crashes (Derived from Crash Date)
          </h3>
        </div>
        <ChartCard
          title="News Crashes: Monthly Crashes & Persons Killed"
          finding={primaryFinding}
          source={primary.source}
          years={primary.years}
          recordCount={primary.record_count}
        >
          <PlotlyChart
            ariaLabel="Line chart of monthly Times of India reported fatal crashes and killed"
            height={275}
            data={[
              {
                type: "scatter",
                mode: "lines+markers",
                name: "Crashes",
                x: primaryLabels,
                y: primary.monthly_series.map((r) => r.crashes),
                customdata: partialHover,
                line: { color: colors.crashes, width: 2 },
                marker: {
                  size: primary.monthly_series.map((r) => (r.is_partial_month ? 9 : 5)),
                  symbol: primary.monthly_series.map((r) => (r.is_partial_month ? "diamond-open" : "circle")),
                  line: { width: 1.5, color: colors.crashes },
                },
                hovertemplate: "%{x}: %{y:,} crashes%{customdata}<extra></extra>",
              },
              {
                type: "scatter",
                mode: "lines+markers",
                name: "Killed",
                x: primaryLabels,
                y: primary.monthly_series.map((r) => r.killed),
                customdata: partialHover,
                line: { color: colors.tertiary, width: 2 },
                marker: {
                  size: primary.monthly_series.map((r) => (r.is_partial_month ? 9 : 5)),
                  symbol: primary.monthly_series.map((r) => (r.is_partial_month ? "diamond-open" : "circle")),
                  line: { width: 1.5, color: colors.tertiary },
                },
                hovertemplate: "%{x}: %{y:,} killed%{customdata}<extra></extra>",
              },
            ]}
            layout={{
              legend: { orientation: "h", y: 1.15 },
              xaxis: {
                title: { text: "Crash month (* = partial month)" },
                type: "category",
                tickangle: -35,
              },
              yaxis: { title: { text: "Count" } },
              margin: { l: 48, r: 16, t: 36, b: 64 },
            }}
          />
        </ChartCard>
      </section>

      {/* SECTION 2: National Long-Term Totals */}
      <section aria-labelledby="sec-nat-time" className="space-y-3 border-s-4 ps-4" style={{ borderColor: colors.crashes }}>
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: colors.crashes }}>
            Dataset B &middot; Official National Totals (1970–2017, Honest Gaps)
          </span>
          <h3 id="sec-nat-time" className="text-lg font-bold">
            Long-Term National Road Accidents &amp; Deaths (No Interpolation)
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <ChartCard
            title="Total Road Accidents (Sparse 1970–1990; Annual 1994–2017)"
            finding="Recorded years only: 1970, 1980, 1990, and 1994–2017. Missing years are NOT filled in and spacing matches real years."
            source={national.source}
            years={national.years}
            recordCount={national.record_count}
          >
            <PlotlyChart
              ariaLabel="Time series of national total road accidents showing honest gaps before 1994"
              height={255}
              data={[
                {
                  type: "scatter",
                  mode: "markers",
                  name: "Isolated years (no line)",
                  x: sparseNat.map((r) => r.year),
                  y: sparseNat.map((r) => r.accidents),
                  marker: { color: colors.crashes, size: 9, symbol: "circle-open", line: { width: 2, color: colors.crashes } },
                  hovertemplate: "%{x}: %{y:,} accidents (isolated year)<extra></extra>",
                },
                {
                  type: "scatter",
                  mode: "lines+markers",
                  name: "Annual (1994–2017)",
                  x: annualNat.map((r) => r.year),
                  y: annualNat.map((r) => r.accidents),
                  line: { color: colors.crashes, width: 2 },
                  marker: { size: 4 },
                  hovertemplate: "%{x}: %{y:,} accidents<extra></extra>",
                },
              ]}
              layout={{
                legend: { orientation: "h", y: 1.15 },
                xaxis: { title: { text: "Calendar year" }, range: [1968, 2019] },
                yaxis: { title: { text: "Accidents" } },
                margin: { l: 56, r: 16, t: 36, b: 42 },
              }}
            />
          </ChartCard>

          <ChartCard
            title="Persons Killed &amp; Accidents per 10k Vehicles"
            finding={dualAxisFinding}
            source={national.source}
            years={national.years}
            recordCount={national.record_count}
          >
            <PlotlyChart
              ariaLabel="National persons killed showing sparse gap before 1994"
              height={255}
              data={[
                {
                  type: "scatter",
                  mode: "markers",
                  name: "Killed (isolated years)",
                  x: sparseNat.map((r) => r.year),
                  y: sparseNat.map((r) => r.killed),
                  marker: { color: colors.tertiary, size: 9, symbol: "circle-open", line: { width: 2, color: colors.tertiary } },
                  hovertemplate: "%{x}: %{y:,} killed (isolated year)<extra></extra>",
                },
                {
                  type: "scatter",
                  mode: "lines+markers",
                  name: "Killed (1994–2017)",
                  x: annualNat.map((r) => r.year),
                  y: annualNat.map((r) => r.killed),
                  line: { color: colors.tertiary, width: 2 },
                  marker: { size: 4 },
                  hovertemplate: "%{x}: %{y:,} killed<extra></extra>",
                },
                {
                  type: "scatter",
                  mode: "lines+markers",
                  name: "Accidents / 10k vehicles",
                  x: annualNat.filter((r) => r.accidents_per_10k_vehicles !== null).map((r) => r.year),
                  y: annualNat.filter((r) => r.accidents_per_10k_vehicles !== null).map((r) => r.accidents_per_10k_vehicles),
                  yaxis: "y2",
                  line: { color: colors.secondary, width: 2, dash: "dot" },
                  marker: { size: 4 },
                  hovertemplate: "%{x}: %{y} per 10k vehicles<extra></extra>",
                },
              ]}
              layout={{
                legend: { orientation: "h", y: 1.24 },
                xaxis: { title: { text: "Calendar year" }, range: [1968, 2019] },
                yaxis: {
                  title: { text: "Persons killed", font: { color: colors.tertiary } },
                  tickfont: { color: colors.tertiary },
                },
                yaxis2: {
                  title: { text: "Per 10k vehicles", font: { color: colors.secondary } },
                  tickfont: { color: colors.secondary },
                  overlaying: "y",
                  side: "right",
                  showgrid: false,
                },
                margin: { l: 56, r: 56, t: 52, b: 42 },
              }}
            />
          </ChartCard>
        </div>
      </section>

      {/* SECTION 3: 2001-2014 State-Level Seasonality & Time of Day */}
      <section aria-labelledby="sec-2001-time" className="space-y-3 border-s-4 ps-4" style={{ borderColor: colors.secondary }}>
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: colors.secondary }}>
            Dataset C &middot; Historical State Summaries (2001–2014, No Separate Telangana)
          </span>
          <h3 id="sec-2001-time" className="text-lg font-bold">
            Monthly Seasonality, Trend Decomposition &amp; 3-Hour Time-of-Day Bands
          </h3>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
            Kept separate from Datasets A &amp; B: totals are lower than <em>Road_Accidents_India.xls</em> in some years (2001: 323,720 vs 405,637).
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <ChartCard
            title="Time-of-Day Bands (2001–2014 State Aggregate)"
            finding={`Peak band is ${peakBand.band} (${peakBand.share_pct}%). Day (06–18 hrs): ${tod.day_vs_night.day_06_18_share_pct}% · Night (18–06 hrs): ${tod.day_vs_night.night_18_06_share_pct}%.`}
            source={tod.source}
            years={tod.years}
            recordCount={tod.record_count}
          >
            <PlotlyChart
              ariaLabel="Bar chart of 2001-2014 accidents by 3-hour time band"
              height={255}
              data={[
                {
                  type: "bar",
                  x: tod.band_totals.map((b) => b.band),
                  y: tod.band_totals.map((b) => b.accidents),
                  marker: {
                    color: tod.band_totals.map((b) =>
                      b.is_day ? colors.tertiary : colors.crashes
                    ),
                  },
                  hovertemplate: "%{x}: %{y:,} accidents<extra></extra>",
                },
              ]}
              layout={{
                xaxis: { title: { text: "3-hour band (plum = Day, indigo = Night)" }, tickangle: -20 },
                yaxis: { title: { text: "Accidents (2001–2014 sum)" } },
                margin: { l: 56, r: 16, t: 10, b: 56 },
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
              height={255}
              data={[
                {
                  type: "bar",
                  x: stl.monthly_profile.map((m) => formatMonthName(m.month)),
                  y: stl.monthly_profile.map((m) => m.mean_accidents),
                  marker: { color: colors.secondary },
                  hovertemplate: "%{x}: %{y:,.1f} mean accidents<extra></extra>",
                },
              ]}
              layout={{
                xaxis: { title: { text: "Month" }, type: "category" },
                yaxis: { title: { text: "Mean monthly accidents" } },
                margin: { l: 56, r: 16, t: 10, b: 42 },
              }}
            />
          </ChartCard>
        </div>

        <ChartCard
          title="Trend & Seasonal Breakdown (STL, 168 Months, Jan 2001–Dec 2014)"
          finding={`Strong trend (${stl.trend_strength}) and repeating seasonal cycle (${stl.seasonal_strength}). Left axis: Observed & Trend; right axis: Seasonal swing (±).`}
          source={stl.source}
          years={stl.years}
          recordCount={stl.record_count}
        >
          <PlotlyChart
            ariaLabel="STL decomposition of 2001-2014 monthly road accidents into observed, trend, and seasonal components"
            height={285}
            data={[
              {
                type: "scatter",
                mode: "lines",
                name: "Observed",
                x: stl.stl_series.map((r) => r.date),
                y: stl.stl_series.map((r) => r.observed),
                line: { color: colors.muted, width: 1.2 },
                hovertemplate: "%{x|%b %Y}: %{y:,.0f} observed<extra></extra>",
              },
              {
                type: "scatter",
                mode: "lines",
                name: "Trend",
                x: stl.stl_series.map((r) => r.date),
                y: stl.stl_series.map((r) => r.trend),
                line: { color: colors.crashes, width: 2.5 },
                hovertemplate: "%{x|%b %Y}: %{y:,.0f} trend<extra></extra>",
              },
              {
                type: "scatter",
                mode: "lines",
                name: "Seasonal",
                x: stl.stl_series.map((r) => r.date),
                y: stl.stl_series.map((r) => r.seasonal),
                yaxis: "y2",
                line: { color: colors.secondary, width: 1.5 },
                hovertemplate: "%{x|%b %Y}: %{y:+,.0f} seasonal<extra></extra>",
              },
            ]}
            layout={{
              legend: { orientation: "h", y: 1.16 },
              xaxis: { title: { text: "Month (Jan 2001–Dec 2014)" }, tickformat: "%b %Y" },
              yaxis: {
                title: { text: "Observed & Trend", font: { color: colors.crashes } },
                tickfont: { color: colors.crashes },
              },
              yaxis2: {
                title: { text: "Seasonal (±)", font: { color: colors.secondary } },
                tickfont: { color: colors.secondary },
                overlaying: "y",
                side: "right",
                showgrid: false,
              },
              margin: { l: 56, r: 56, t: 32, b: 42 },
            }}
          />
        </ChartCard>
      </section>
    </div>
  );
}
