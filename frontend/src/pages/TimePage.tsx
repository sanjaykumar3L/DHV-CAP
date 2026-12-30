import { useEffect, useState } from "react";
import { fetchTrends, type TrendsResponse } from "../api/client";
import { PlotlyChart } from "../charts/PlotlyChart";
import { ChartCard } from "../components/ChartCard";
import { MorthTimeSection } from "../components/Morth2025Sections";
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
      <section className="analytics-card p-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
        Loading separate historical time series…
      </section>
    );
  }
  if (error || !data) {
    return (
      <section role="alert" className="analytics-card p-6 text-sm" style={{ borderColor: "var(--status-warn)" }}>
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

  const jumpTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="space-y-5">
      {/* Compact dataset separator + quick-jump pills */}
      <div className="analytics-card flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
        <span style={{ color: "var(--text-muted)" }}>
          <strong style={{ color: "var(--text-primary)" }}>4 separate sources</strong> — never merged into one trend.
        </span>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => jumpTo("sec-news-time")}
            className="rounded-full border px-2.5 py-1 text-[11px] font-medium hover:opacity-85"
            style={{ borderColor: colors.tertiary, color: colors.tertiary }}
          >
            News 2021–23
          </button>
          <button
            type="button"
            onClick={() => jumpTo("sec-nat-time")}
            className="rounded-full border px-2.5 py-1 text-[11px] font-medium hover:opacity-85"
            style={{ borderColor: colors.crashes, color: colors.crashes }}
          >
            National 1970–2017
          </button>
          <button
            type="button"
            onClick={() => jumpTo("sec-2001-time")}
            className="rounded-full border px-2.5 py-1 text-[11px] font-medium hover:opacity-85"
            style={{ borderColor: colors.secondary, color: colors.secondary }}
          >
            State 2001–14
          </button>
          <button
            type="button"
            onClick={() => jumpTo("sec-morth-time")}
            className="rounded-full border px-2.5 py-1 text-[11px] font-medium hover:opacity-85"
            style={{ borderColor: "var(--status-ok)", color: "var(--status-ok)" }}
          >
            Official 1970–2025
          </button>
        </div>
      </div>

      {/* SECTION 1: Primary News Crashes */}
      <section aria-labelledby="sec-news-time" className="scroll-mt-6 space-y-2.5 border-s-4 ps-3.5" style={{ borderColor: colors.tertiary }}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <span className="text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: colors.tertiary }}>
              Dataset A &middot; News Reports (Fatal Only)
            </span>
            <h3 id="sec-news-time" className="text-base font-bold tracking-tight sm:text-lg">
              Monthly Reported Fatal Crashes (Dec 2021–Dec 2023)
            </h3>
          </div>
          {fullMonthMin && fullMonthMax && (
            <span className="rounded-full px-2.5 py-0.5 text-[10.5px] font-medium tabular-nums" style={{ backgroundColor: "var(--surface-card)", border: "1px solid var(--border-color)", color: "var(--text-muted)" }}>
              Full months: {fullMonthMin.crashes}–{fullMonthMax.crashes} crashes
            </span>
          )}
        </div>
        <ChartCard
          title={(() => {
            if (!fullMonthMax) return "Monthly reported fatal crashes and persons killed";
            const mayPeaks = fullMonths.filter((r) => r.year_month.endsWith("-05"));
            const crashPeakPart = `Crash peak: ${formatYearMonth(fullMonthMax.year_month)} (${fullMonthMax.crashes})`;
            if (mayPeaks.length === 0) return crashPeakPart;
            const mayText = mayPeaks
              .map((r) => `${formatYearMonth(r.year_month)}: ${r.killed}`)
              .join(", ");
            return `${crashPeakPart}; May death peaks: ${mayText} killed`;
          })()}
          finding={primaryFinding}
          source={primary.source}
          years={primary.years}
          recordCount={primary.record_count}
          tag="No % change claims"
        >
          {(() => {
            const series = primary.monthly_series;
            const lastIdx = series.length - 1;
            const lastRow = lastIdx >= 0 ? series[lastIdx] : null;
            const partialShadeColor =
              theme === "dark" ? "rgba(148, 163, 184, 0.14)" : "rgba(100, 116, 139, 0.12)";
            const partialShapes: Array<Partial<Plotly.Shape>> = series
              .map((r, i) =>
                r.is_partial_month
                  ? ({
                      type: "rect",
                      xref: "x",
                      yref: "paper",
                      x0: i - 0.48,
                      x1: i + 0.48,
                      y0: 0,
                      y1: 1,
                      fillcolor: partialShadeColor,
                      line: { width: 0 },
                      layer: "below",
                    } as Partial<Plotly.Shape>)
                  : null
              )
              .filter((s): s is Partial<Plotly.Shape> => s !== null);

            const mayAnnotations: Array<Partial<Plotly.Annotation>> = series
              .map((r, i) =>
                r.year_month.endsWith("-05") && !r.is_partial_month
                  ? ({
                      x: primaryLabels[i],
                      y: r.killed,
                      xref: "x",
                      yref: "y",
                      text: `May peak: ${r.killed}`,
                      showarrow: true,
                      arrowhead: 2,
                      arrowsize: 0.8,
                      arrowwidth: 1.2,
                      arrowcolor: colors.tertiary,
                      ax: 0,
                      ay: -24,
                      font: { size: 10.5, color: colors.tertiary },
                      bgcolor: theme === "dark" ? "#131c2e" : "#ffffff",
                      bordercolor: colors.tertiary,
                      borderwidth: 1,
                      borderpad: 2,
                    } as Partial<Plotly.Annotation>)
                  : null
              )
              .filter((a): a is Partial<Plotly.Annotation> => a !== null);

            const directLineLabels: Array<Partial<Plotly.Annotation>> = lastRow
              ? [
                  {
                    x: primaryLabels[lastIdx],
                    y: lastRow.killed,
                    xref: "x",
                    yref: "y",
                    text: `<b>Killed</b> (${lastRow.killed})`,
                    showarrow: false,
                    xanchor: "left",
                    xshift: 10,
                    font: { size: 11, color: colors.tertiary },
                  },
                  {
                    x: primaryLabels[lastIdx],
                    y: lastRow.crashes,
                    xref: "x",
                    yref: "y",
                    text: `<b>Crashes</b> (${lastRow.crashes})`,
                    showarrow: false,
                    xanchor: "left",
                    xshift: 10,
                    font: { size: 11, color: colors.crashes },
                  },
                ]
              : [];

            const partialNote: Array<Partial<Plotly.Annotation>> = series
              .filter((r) => r.is_partial_month)
              .map((r) => ({
                x: formatYearMonth(r.year_month, true),
                y: 0.98,
                xref: "x",
                yref: "paper",
                text: "Partial",
                showarrow: false,
                yanchor: "top",
                font: { size: 9.5, color: colors.muted },
              }));

            const maxY = Math.max(...series.map((r) => Math.max(r.killed, r.crashes)), 100);

            return (
              <PlotlyChart
                ariaLabel="Line chart of monthly Times of India reported fatal crashes and killed with shaded partial months and May peak annotations"
                height={290}
                data={[
                  {
                    type: "scatter",
                    mode: "lines+markers",
                    name: "Crashes",
                    x: primaryLabels,
                    y: series.map((r) => r.crashes),
                    customdata: partialHover,
                    line: { color: colors.crashes, width: 2.3 },
                    marker: {
                      size: series.map((r) => (r.is_partial_month ? 9 : 5)),
                      symbol: series.map((r) => (r.is_partial_month ? "diamond-open" : "circle")),
                      line: { width: 1.5, color: colors.crashes },
                    },
                    hovertemplate: "%{x}: %{y:,} crashes%{customdata}<extra></extra>",
                  },
                  {
                    type: "scatter",
                    mode: "lines+markers",
                    name: "Killed",
                    x: primaryLabels,
                    y: series.map((r) => r.killed),
                    customdata: partialHover,
                    line: { color: colors.tertiary, width: 2.3 },
                    marker: {
                      size: series.map((r) => (r.is_partial_month ? 9 : 5)),
                      symbol: series.map((r) => (r.is_partial_month ? "diamond-open" : "circle")),
                      line: { width: 1.5, color: colors.tertiary },
                    },
                    hovertemplate: "%{x}: %{y:,} killed%{customdata}<extra></extra>",
                  },
                ]}
                layout={{
                  showlegend: false,
                  shapes: partialShapes,
                  annotations: [...mayAnnotations, ...directLineLabels, ...partialNote],
                  xaxis: {
                    title: { text: "Crash month (shaded / * = partial month)" },
                    type: "category",
                    tickangle: -35,
                    showgrid: false,
                  },
                  yaxis: {
                    title: { text: "Count" },
                    range: [0, Math.ceil(maxY * 1.18)],
                  },
                  margin: { l: 48, r: 96, t: 20, b: 64 },
                }}
              />
            );
          })()}
        </ChartCard>
      </section>

      {/* SECTION 2: National Long-Term Totals */}
      <section aria-labelledby="sec-nat-time" className="scroll-mt-4 space-y-2.5 border-s-4 ps-3.5" style={{ borderColor: colors.crashes }}>
        <div>
          <span className="text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: colors.crashes }}>
            Dataset B &middot; Official National Totals
          </span>
          <h3 id="sec-nat-time" className="text-base font-bold tracking-tight sm:text-lg">
            Long-Term National Road Accidents &amp; Deaths (1970–2017)
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <ChartCard
            title="Total Road Accidents (Sparse 1970–1990; Annual 1994–2017)"
            finding="Recorded years only (1970, 1980, 1990, 1994–2017). Gaps are kept unjoined."
            source={national.source}
            years={national.years}
            recordCount={national.record_count}
            tag="Honest gaps"
          >
            <PlotlyChart
              ariaLabel="Time series of national total road accidents showing honest gaps before 1994"
              height={250}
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
                  line: { color: colors.crashes, width: 2.2 },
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
            title={
              firstVeh && lastVeh
                ? `Accidents per 10k vehicles fell (${firstVeh.accidents_per_10k_vehicles} → ${lastVeh.accidents_per_10k_vehicles}) as deaths rose`
                : "Persons killed and accidents per 10k vehicles"
            }
            finding={dualAxisFinding}
            source={national.source}
            years={national.years}
            recordCount={national.record_count}
            tag="Stacked panels · shared year axis"
          >
            <PlotlyChart
              ariaLabel="Two stacked panels sharing calendar year axis showing national persons killed and accidents per 10,000 vehicles"
              height={310}
              data={[
                {
                  type: "scatter",
                  mode: "markers",
                  name: "Killed (isolated years)",
                  x: sparseNat.map((r) => r.year),
                  y: sparseNat.map((r) => r.killed),
                  xaxis: "x",
                  yaxis: "y",
                  marker: { color: colors.tertiary, size: 8, symbol: "circle-open", line: { width: 2, color: colors.tertiary } },
                  hovertemplate: "%{x}: %{y:,} killed (isolated year)<extra></extra>",
                },
                {
                  type: "scatter",
                  mode: "lines+markers",
                  name: "Killed (1994–2017)",
                  x: annualNat.map((r) => r.year),
                  y: annualNat.map((r) => r.killed),
                  xaxis: "x",
                  yaxis: "y",
                  line: { color: colors.tertiary, width: 2.2 },
                  marker: { size: 4 },
                  hovertemplate: "%{x}: %{y:,} killed<extra></extra>",
                },
                {
                  type: "scatter",
                  mode: "lines+markers",
                  name: "Accidents / 10k vehicles",
                  x: annualNat.map((r) => r.year),
                  y: annualNat.map((r) => r.accidents_per_10k_vehicles),
                  xaxis: "x",
                  yaxis: "y2",
                  connectgaps: false,
                  line: { color: colors.secondary, width: 2.2 },
                  marker: { size: 4 },
                  hovertemplate: "%{x}: %{y} per 10k vehicles<extra></extra>",
                },
              ]}
              layout={{
                showlegend: false,
                annotations: [
                  {
                    text: "<b>Persons killed</b> (sparse 1970–90 unjoined)",
                    xref: "paper",
                    yref: "paper",
                    x: 0,
                    y: 1.03,
                    showarrow: false,
                    xanchor: "left",
                    font: { size: 10.5, color: colors.tertiary },
                  },
                  {
                    text: "<b>Accidents per 10k vehicles</b> (2017 blank)",
                    xref: "paper",
                    yref: "paper",
                    x: 0,
                    y: 0.46,
                    showarrow: false,
                    xanchor: "left",
                    font: { size: 10.5, color: colors.secondary },
                  },
                ],
                xaxis: { title: { text: "Calendar year" }, range: [1968, 2019], anchor: "y2" },
                yaxis: {
                  domain: [0.56, 0.96],
                  title: { text: "Killed" },
                  rangemode: "tozero",
                },
                yaxis2: {
                  domain: [0, 0.40],
                  title: { text: "/ 10k veh." },
                  rangemode: "tozero",
                  anchor: "x",
                },
                margin: { l: 58, r: 16, t: 22, b: 42 },
              }}
            />
          </ChartCard>
        </div>
      </section>

      {/* SECTION 3: 2001-2014 State-Level Seasonality & Time of Day */}
      <section aria-labelledby="sec-2001-time" className="scroll-mt-6 space-y-2.5 border-s-4 ps-3.5" style={{ borderColor: colors.secondary }}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <span className="text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: colors.secondary }}>
              Dataset C &middot; Historical State Summaries (2001–2014)
            </span>
            <h3 id="sec-2001-time" className="text-base font-bold tracking-tight sm:text-lg">
              Seasonality, Trend Decomposition &amp; 3-Hour Bands
            </h3>
          </div>
          <span className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>
            No separate Telangana · 2001 sum differs from national file (323,720 vs 405,637)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <ChartCard
            title={`${peakBand.band} peaks at ${peakBand.share_pct}% of 2001–2014 accidents`}
            finding={`Peak band is ${peakBand.band} (${peakBand.share_pct}%). Day (06–18 hrs): ${tod.day_vs_night.day_06_18_share_pct}% · Night (18–06 hrs): ${tod.day_vs_night.night_18_06_share_pct}%.`}
            source={tod.source}
            years={tod.years}
            recordCount={tod.record_count}
          >
            <PlotlyChart
              ariaLabel="Bar chart of 2001-2014 accidents by 3-hour time band"
              height={250}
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
                xaxis: { title: { text: "3-hour band (plum = Day, indigo = Night)" }, tickangle: -20, showgrid: false },
                yaxis: { title: { text: "Accidents (2001–2014 sum)" } },
                margin: { l: 56, r: 16, t: 10, b: 56 },
              }}
            />
          </ChartCard>

          <ChartCard
            title={`${stl.peak_month_by_mean.month} averages highest monthly accidents (2001–2014)`}
            finding={`Peak: ${stl.peak_month_by_mean.month} (${stl.peak_month_by_mean.mean_accidents.toLocaleString()}, idx ${stl.peak_month_by_mean.seasonal_index}) · Trough: ${stl.trough_month_by_mean.month} (${stl.trough_month_by_mean.mean_accidents.toLocaleString()}).`}
            source={stl.source}
            years={stl.years}
            recordCount={stl.record_count}
          >
            <PlotlyChart
              ariaLabel="Bar chart of average monthly road accidents from 2001 to 2014"
              height={250}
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
                xaxis: { title: { text: "Month" }, type: "category", showgrid: false },
                yaxis: { title: { text: "Mean monthly accidents" } },
                margin: { l: 56, r: 16, t: 10, b: 42 },
              }}
            />
          </ChartCard>
        </div>

        <ChartCard
          title="Trend & Seasonal Breakdown (STL, 168 Months, Jan 2001–Dec 2014)"
          finding={`Strong trend (${stl.trend_strength}) and repeating seasonal cycle (${stl.seasonal_strength}). Left: Observed & Trend; right: Seasonal swing (±).`}
          source={stl.source}
          years={stl.years}
          recordCount={stl.record_count}
          tag="Dual axis"
        >
          <PlotlyChart
            ariaLabel="STL decomposition of 2001-2014 monthly road accidents into observed, trend, and seasonal components"
            height={280}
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

      {/* SECTION 4: Official MoRTH 2025 */}
      <MorthTimeSection />
    </div>
  );
}
