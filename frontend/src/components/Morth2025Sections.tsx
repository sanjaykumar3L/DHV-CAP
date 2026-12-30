import { useEffect, useMemo, useState } from "react";
import { fetchMorth2025, type Morth2025Response, type Morth2025SafetyItem } from "../api/client";
import { PlotlyChart } from "../charts/PlotlyChart";
import { ChartCard } from "./ChartCard";
import { useResolvedTheme } from "./ThemeSelect";
import { getSemanticColors } from "../utils/display";
import { morthTopBarTitle } from "../utils/findings";

/** Highlight only the unique maximum bar; mute all others (neutral on ties). */
function highlightPeakColors(
  values: number[],
  accentColor: string,
  mutedColor: string
): string[] {
  if (values.length === 0) return [];
  const maxVal = Math.max(...values);
  const maxCount = values.filter((v) => v === maxVal).length;
  if (maxVal <= 0 || maxCount !== 1) return values.map(() => mutedColor);
  return values.map((v) => (v === maxVal ? accentColor : mutedColor));
}

/** Shared data hook — keeps MoRTH 2025 strictly separate from primary crash filters. */
export function useMorth2025(): {
  data: Morth2025Response | null;
  loading: boolean;
  error: string | null;
} {
  const [data, setData] = useState<Morth2025Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchMorth2025()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load official MoRTH 2025 data.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { data, loading, error };
}

function OfficialBadge({ label = "Official MoRTH 2025" }: { label?: string }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide"
      style={{
        borderColor: "var(--status-ok)",
        backgroundColor: "var(--status-ok-soft)",
        color: "var(--status-ok)",
      }}
    >
      <span aria-hidden="true">●</span> {label}
    </span>
  );
}

function shortViolation(label: string): string {
  return label
    .replace("Drunk driving / alcohol & drug", "Drunk driving")
    .replace("Wrong-side driving / lane indiscipline", "Wrong-side / lane")
    .replace("Use of mobile phone", "Mobile phone");
}

function shortJunction(label: string): string {
  return label
    .replace("Not at junction / Others", "Non-junction / Others")
    .replace(" Junction", "");
}

function factorBars(items: Morth2025SafetyItem[], year: number, shorten?: (s: string) => string) {
  const filtered = items
    .filter((i) => i.year === year)
    .sort((a, b) => b.killed - a.killed);
  const totalKilled = filtered.reduce((s, r) => s + r.killed, 0);
  return {
    labels: filtered.map((r) => (shorten ? shorten(r.category) : r.category)).reverse(),
    killed: filtered.map((r) => r.killed).reverse(),
    accidents: filtered.map((r) => r.accidents ?? 0).reverse(),
    shares: filtered
      .map((r) => (totalKilled > 0 ? Number(((r.killed / totalKilled) * 100).toFixed(1)) : 0))
      .reverse(),
    top: filtered[0],
    totalKilled,
  };
}

/**
 * Separate Official MoRTH 2024–2025 safety factors section for ConditionsPage.
 * Never merges with News Crashes.xlsx; unaffected by global news-report filters.
 */
export function MorthConditionsSection() {
  const { data, loading, error } = useMorth2025();
  const [year, setYear] = useState<2025 | 2024>(2025);
  const theme = useResolvedTheme();
  const colors = getSemanticColors(theme);

  if (loading) {
    return (
      <section className="analytics-card p-5 text-xs" style={{ color: "var(--text-muted)" }}>
        Loading official MoRTH 2025 safety factors…
      </section>
    );
  }
  if (error || !data) {
    return (
      <section className="analytics-card p-4 text-xs" style={{ borderColor: "var(--status-warn)" }}>
        Official MoRTH 2025 safety factors unavailable: {error ?? "not loaded"}.
      </section>
    );
  }

  const vio = factorBars(data.safety.traffic_violation, year, shortViolation);
  const jct = factorBars(data.safety.junction_type, year, shortJunction);
  const wx = factorBars(data.safety.weather_condition, year);

  const helmetDriver = data.safety.safety_devices.find(
    (r) => r.factor_group === "safety_device_helmet" && r.category === "Driver"
  );
  const helmetPass = data.safety.safety_devices.find(
    (r) => r.factor_group === "safety_device_helmet" && r.category === "Passenger"
  );
  const beltDriver = data.safety.safety_devices.find(
    (r) => r.factor_group === "safety_device_seatbelt" && r.category === "Driver"
  );
  const beltPass = data.safety.safety_devices.find(
    (r) => r.factor_group === "safety_device_seatbelt" && r.category === "Passenger"
  );
  const helmetTotal = (helmetDriver?.killed ?? 0) + (helmetPass?.killed ?? 0);
  const beltTotal = (beltDriver?.killed ?? 0) + (beltPass?.killed ?? 0);
  const deviceMax = Math.max(
    helmetDriver?.killed ?? 0,
    helmetPass?.killed ?? 0,
    beltDriver?.killed ?? 0,
    beltPass?.killed ?? 0,
    1
  );
  const vioMax = Math.max(...vio.killed, 1);
  const wxMax = Math.max(...wx.killed, 1);
  const jctMax = Math.max(...jct.killed, 1);

  const src = "MoRTH Road Accidents in India 2025 (official police-reported)";
  const mutedBar = theme === "dark" ? "#475569" : "#cbd5e1";

  const deviceDriverValues = [helmetDriver?.killed ?? 0, beltDriver?.killed ?? 0];
  const devicePassValues = [helmetPass?.killed ?? 0, beltPass?.killed ?? 0];
  const allDeviceVals = [...deviceDriverValues, ...devicePassValues];
  const devicePeak = Math.max(...allDeviceVals, 0);
  const devicePeakUnique = devicePeak > 0 && allDeviceVals.filter((v) => v === devicePeak).length === 1;

  return (
    <section
      id="sec-morth-conditions"
      aria-labelledby="morth-conditions-heading"
      className="scroll-mt-28 space-y-3 border-s-4 ps-3.5 sm:scroll-mt-20"
      style={{ borderColor: "var(--status-ok)" }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <OfficialBadge label="Official MoRTH 2025 · Separate Source" />
            <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              All-India police records (not affected by news filters above)
            </span>
          </div>
          <h3 id="morth-conditions-heading" className="mt-1 text-base font-bold tracking-tight sm:text-lg">
            Official Safety Factors, Weather &amp; Junctions ({year})
          </h3>
        </div>
        <div
          className="inline-flex overflow-hidden rounded-lg border text-xs"
          style={{ borderColor: "var(--border-color)", backgroundColor: "var(--surface-card)" }}
          role="group"
          aria-label="MoRTH safety factor year"
        >
          {([2025, 2024] as const).map((yr) => (
            <button
              key={yr}
              type="button"
              onClick={() => setYear(yr)}
              aria-pressed={year === yr}
              className="px-3 py-1.5 font-medium transition-colors"
              style={{
                backgroundColor: year === yr ? "var(--status-ok-soft)" : "transparent",
                color: year === yr ? "var(--status-ok)" : "var(--text-primary)",
              }}
            >
              {yr}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ChartCard
          title={morthTopBarTitle(
            vio.labels.map((label, i) => ({ label, value: vio.killed[i] })),
            String(year),
            "deaths",
            `Traffic rule violations — killed (${year})`
          )}
          finding={
            vio.top
              ? `${vio.top.category}: ${vio.top.killed.toLocaleString()} killed (${((vio.top.killed / vio.totalKilled) * 100).toFixed(1)}% of ${vio.totalKilled.toLocaleString()}). Police-reported involvement, not sole cause.`
              : "Police-reported involvement."
          }
          source={`${src}, Table 3.1`}
          years={String(year)}
          recordCount={vio.totalKilled}
          tag="Killed"
        >
          <PlotlyChart
            ariaLabel={`Horizontal bar chart of MoRTH ${year} persons killed by traffic rule violation`}
            height={235}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: vio.labels,
                x: vio.killed,
                customdata: vio.shares,
                text: vio.killed.map((v, i) => `${v.toLocaleString()} (${vio.shares[i]}%)`),
                textposition: "outside",
                cliponaxis: false,
                marker: { color: highlightPeakColors(vio.killed, colors.crashes, mutedBar) },
                hovertemplate: "%{y}: %{x:,} killed (%{customdata}%)<extra></extra>",
              },
            ]}
            layout={{
              xaxis: {
                title: { text: "Persons killed" },
                range: [0, Math.ceil(vioMax * 1.56)],
              },
              yaxis: { automargin: true },
              margin: { l: 112, r: 18, t: 8, b: 40 },
            }}
          />
        </ChartCard>

        <ChartCard
          title={
            helmetTotal + beltTotal > 0 && helmetTotal !== beltTotal
              ? `${helmetTotal > beltTotal ? "Helmet" : "Seatbelt"} non-use accounts for ${((Math.max(helmetTotal, beltTotal) / (helmetTotal + beltTotal)) * 100).toFixed(1)}% of device-related deaths (2025)`
              : "Non-use of helmets & seatbelts — killed (2025)"
          }
          finding={`Helmet non-use: ${helmetTotal.toLocaleString()} killed (incl. ${(helmetDriver?.killed ?? 0).toLocaleString()} drivers). Seatbelt non-use: ${beltTotal.toLocaleString()} killed.`}
          source={`${src}, Table 3.3`}
          years="2025"
          recordCount={helmetTotal + beltTotal}
          tag="2025 only"
        >
          <PlotlyChart
            ariaLabel="Grouped bar chart of MoRTH 2025 persons killed without helmet or seatbelt"
            height={245}
            data={[
              {
                type: "bar",
                name: "Driver / Rider",
                x: ["Helmet not worn", "Seatbelt not worn"],
                y: deviceDriverValues,
                text: deviceDriverValues.map((v) => v.toLocaleString()),
                textposition: "outside",
                cliponaxis: false,
                marker: {
                  color: deviceDriverValues.map((v) =>
                    devicePeakUnique && v === devicePeak ? colors.crashes : mutedBar
                  ),
                },
                hovertemplate: "%{x} — Driver/Rider: %{y:,} killed<extra></extra>",
              },
              {
                type: "bar",
                name: "Passenger / Pillion",
                x: ["Helmet not worn", "Seatbelt not worn"],
                y: devicePassValues,
                text: devicePassValues.map((v) => v.toLocaleString()),
                textposition: "outside",
                cliponaxis: false,
                marker: {
                  color: devicePassValues.map((v) =>
                    devicePeakUnique && v === devicePeak ? colors.crashes : colors.muted
                  ),
                  opacity: 0.65,
                },
                hovertemplate: "%{x} — Passenger: %{y:,} killed<extra></extra>",
              },
            ]}
            layout={{
              barmode: "group",
              legend: { orientation: "h", y: 1.06, yanchor: "bottom", x: 0 },
              xaxis: { showgrid: false },
              yaxis: {
                title: { text: "Persons killed" },
                range: [0, Math.ceil(deviceMax * 1.24)],
              },
              margin: { l: 54, r: 16, t: 54, b: 40 },
            }}
          />
        </ChartCard>

        <ChartCard
          title={morthTopBarTitle(
            wx.labels.map((label, i) => ({ label, value: wx.killed[i] })),
            String(year),
            "deaths",
            `Weather conditions — killed (${year})`
          )}
          finding={
            wx.top
              ? `${wx.top.category}: ${wx.top.killed.toLocaleString()} killed (${((wx.top.killed / wx.totalKilled) * 100).toFixed(1)}%). Missing in News Crashes.xlsx; clear weather has highest exposure.`
              : "Weather exposure context."
          }
          source={`${src}, Table 3.8`}
          years={String(year)}
          recordCount={wx.totalKilled}
        >
          <PlotlyChart
            ariaLabel={`Horizontal bar chart of MoRTH ${year} persons killed by weather condition`}
            height={220}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: wx.labels,
                x: wx.killed,
                customdata: wx.shares,
                text: wx.killed.map((v, i) => `${v.toLocaleString()} (${wx.shares[i]}%)`),
                textposition: "outside",
                cliponaxis: false,
                marker: { color: highlightPeakColors(wx.killed, colors.secondary, mutedBar) },
                hovertemplate: "%{y}: %{x:,} killed (%{customdata}%)<extra></extra>",
              },
            ]}
            layout={{
              xaxis: {
                title: { text: "Persons killed" },
                range: [0, Math.ceil(wxMax * 1.56)],
              },
              yaxis: { automargin: true },
              margin: { l: 100, r: 18, t: 8, b: 40 },
            }}
          />
        </ChartCard>

        <ChartCard
          title={morthTopBarTitle(
            jct.labels.map((label, i) => ({ label, value: jct.killed[i] })),
            String(year),
            "deaths",
            `Road junction types — killed (${year})`
          )}
          finding={
            jct.top
              ? `${jct.top.category}: ${jct.top.killed.toLocaleString()} killed (${((jct.top.killed / jct.totalKilled) * 100).toFixed(1)}%). Missing in News Crashes.xlsx.`
              : "Junction breakdown."
          }
          source={`${src}, Table 3.6`}
          years={String(year)}
          recordCount={jct.totalKilled}
        >
          <PlotlyChart
            ariaLabel={`Horizontal bar chart of MoRTH ${year} persons killed by road junction type`}
            height={220}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: jct.labels,
                x: jct.killed,
                customdata: jct.shares,
                text: jct.killed.map((v, i) => `${v.toLocaleString()} (${jct.shares[i]}%)`),
                textposition: "outside",
                cliponaxis: false,
                marker: { color: highlightPeakColors(jct.killed, colors.tertiary, mutedBar) },
                hovertemplate: "%{y}: %{x:,} killed (%{customdata}%)<extra></extra>",
              },
            ]}
            layout={{
              xaxis: {
                title: { text: "Persons killed" },
                range: [0, Math.ceil(jctMax * 1.56)],
              },
              yaxis: { automargin: true },
              margin: { l: 120, r: 18, t: 8, b: 40 },
            }}
          />
        </ChartCard>
      </div>
    </section>
  );
}

/**
 * Separate Official MoRTH 1970–2025 section for TimePage.
 * Never merges with News Crashes.xlsx or the legacy 1970–2017 / 2001–2014 files.
 */
export function MorthTimeSection() {
  const { data, loading, error } = useMorth2025();
  const theme = useResolvedTheme();
  const colors = getSemanticColors(theme);

  if (loading) {
    return (
      <section className="analytics-card p-5 text-xs" style={{ color: "var(--text-muted)" }}>
        Loading official MoRTH 2021–2025 time series…
      </section>
    );
  }
  if (error || !data) {
    return (
      <section className="analytics-card p-4 text-xs" style={{ borderColor: "var(--status-warn)" }}>
        Official MoRTH 2025 time series unavailable: {error ?? "not loaded"}.
      </section>
    );
  }

  const tod = data.time_of_day;
  const peakTod = [...tod].sort((a, b) => b.accidents_2025 - a.accidents_2025)[0];
  const monthly = data.monthly;
  const peakMonth2025 = [...monthly].sort((a, b) => b.accidents_2025 - a.accidents_2025)[0];
  const lowMonth2025 = [...monthly].sort((a, b) => a.accidents_2025 - b.accidents_2025)[0];

  const annualTrends = data.trends.filter((r) => r.year >= 1994);
  const sparseTrends = data.trends.filter((r) => r.year < 1994);
  const src = "MoRTH Road Accidents in India 2025 (official; separate from legacy files)";
  const mutedBar = theme === "dark" ? "#475569" : "#cbd5e1";

  const tod2025Values = tod.map((r) => r.accidents_2025);
  const tod2025Total = tod2025Values.reduce((s, v) => s + v, 0);
  const popStart = annualTrends[0];
  const popEnd = annualTrends[annualTrends.length - 1];
  const vehRows = annualTrends.filter((r) => r.killed_per_10k_vehicles !== null);
  const vehStart = vehRows[0];
  const vehEnd = vehRows[vehRows.length - 1];

  return (
    <section
      id="sec-morth-time"
      aria-labelledby="morth-time-heading"
      className="scroll-mt-6 space-y-3 border-s-4 ps-3.5"
      style={{ borderColor: "var(--status-ok)" }}
    >
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <OfficialBadge label="Dataset D · Official MoRTH 2025" />
          <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Published 11 Dec 2026 · kept separate from Datasets A, B &amp; C
          </span>
        </div>
        <h3 id="morth-time-heading" className="mt-1 text-base font-bold tracking-tight sm:text-lg">
          Official Time of Day, Monthly Pattern &amp; Long-Term Risk (1970–2025)
        </h3>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ChartCard
          title={morthTopBarTitle(
            tod.map((r) => ({
              label: r.time_interval.replace("Unknown Time", "Unknown"),
              value: r.accidents_2025,
            })),
            "2025",
            "accidents",
            "3-hour time-of-day accidents (2021 vs 2025)"
          )}
          finding={
            peakTod && tod2025Total > 0
              ? `Peak band in 2025: ${peakTod.time_interval} (${peakTod.accidents_2025.toLocaleString()} accidents, ${((peakTod.accidents_2025 / tod2025Total) * 100).toFixed(1)}% of total). 2021 shown muted for comparison.`
              : "Eight 3-hour bands plus Unknown Time."
          }
          source={`${src}, Table 7.3`}
          years="2021 & 2025"
          recordCount={tod2025Total || 503945}
          tag="Peak highlighted"
        >
          <PlotlyChart
            ariaLabel="Grouped bar chart of MoRTH 3-hour time-of-day road accidents in 2021 and 2025 highlighting peak band"
            height={250}
            data={[
              {
                type: "bar",
                name: "2021",
                x: tod.map((r) => r.time_interval.replace("Unknown Time", "Unknown")),
                y: tod.map((r) => r.accidents_2021),
                marker: { color: mutedBar, opacity: 0.7 },
                hovertemplate: "%{x} (2021): %{y:,} accidents<extra></extra>",
              },
              {
                type: "bar",
                name: "2025",
                x: tod.map((r) => r.time_interval.replace("Unknown Time", "Unknown")),
                y: tod2025Values,
                marker: { color: highlightPeakColors(tod2025Values, colors.crashes, colors.muted) },
                hovertemplate: "%{x} (2025): %{y:,} accidents<extra></extra>",
              },
            ]}
            layout={{
              barmode: "group",
              legend: { orientation: "h", y: 1.15 },
              xaxis: { tickangle: -28, showgrid: false },
              yaxis: { title: { text: "Accidents" }, rangemode: "tozero" },
              margin: { l: 56, r: 16, t: 36, b: 62 },
            }}
          />
        </ChartCard>

        <ChartCard
          title={
            peakMonth2025 && lowMonth2025
              ? `${peakMonth2025.month} leads 2025 official monthly accidents (${peakMonth2025.accidents_2025.toLocaleString()})`
              : "Monthly accidents & deaths (2025, with 2022 baseline)"
          }
          finding={
            peakMonth2025 && lowMonth2025
              ? `2025 peaks in ${peakMonth2025.month} (${peakMonth2025.accidents_2025.toLocaleString()}) and dips in ${lowMonth2025.month} (${lowMonth2025.accidents_2025.toLocaleString()}).`
              : "Monthly national accidents and deaths."
          }
          source={`${src}, Table 7.2`}
          years="2022 & 2025"
          recordCount={tod2025Total || 503945}
        >
          <PlotlyChart
            ariaLabel="Line chart of MoRTH monthly road accidents in 2025 and 2022 with 2025 killed"
            height={250}
            data={[
              {
                type: "scatter",
                mode: "lines+markers",
                name: "2025 Accidents",
                x: monthly.map((m) => m.month.slice(0, 3)),
                y: monthly.map((m) => m.accidents_2025),
                line: { color: colors.crashes, width: 2.3 },
                marker: { size: 5 },
                hovertemplate: "%{x} 2025: %{y:,} accidents<extra></extra>",
              },
              {
                type: "scatter",
                mode: "lines",
                name: "2022 Accidents",
                x: monthly.map((m) => m.month.slice(0, 3)),
                y: monthly.map((m) => m.accidents_2022),
                line: { color: colors.muted, width: 1.6, dash: "dot" },
                hovertemplate: "%{x} 2022: %{y:,} accidents<extra></extra>",
              },
              {
                type: "scatter",
                mode: "lines+markers",
                name: "2025 Killed",
                x: monthly.map((m) => m.month.slice(0, 3)),
                y: monthly.map((m) => m.killed_2025),
                line: { color: colors.tertiary, width: 2 },
                marker: { size: 4 },
                hovertemplate: "%{x} 2025: %{y:,} killed<extra></extra>",
              },
            ]}
            layout={{
              legend: { orientation: "h", y: 1.15 },
              xaxis: { type: "category", showgrid: false },
              yaxis: { title: { text: "Count" }, rangemode: "tozero" },
              margin: { l: 56, r: 16, t: 36, b: 42 },
            }}
          />
        </ChartCard>
      </div>

      <ChartCard
        title={
          popStart && popEnd && vehStart && vehEnd
            ? `Deaths per lakh pop rose (${popStart.killed_per_lakh_pop} → ${popEnd.killed_per_lakh_pop}) while deaths per 10k vehicles fell (${vehStart.killed_per_10k_vehicles} → ${vehEnd.killed_per_10k_vehicles})`
            : "Deaths per lakh population and per 10k vehicles (1970–2025)"
        }
        finding="Two stacked panels share the calendar-year axis. Sparse years (1970, 1980, 1990) stay unjoined; 2023–2025 vehicle counts are marked 'Data not available' in Table 1.8 and stay blank."
        source={`${src}, Table 1.8`}
        years="1970, 1980, 1990, 1994–2025"
        recordCount={data.trends.length}
        tag="Stacked panels · honest blanks"
      >
        <PlotlyChart
          ariaLabel="Two stacked panels sharing calendar year axis showing deaths per lakh population from 1970 to 2025 and deaths per 10,000 vehicles from 1970 to 2022 with blank 2023-2025 gap"
          height={340}
          data={[
            {
              type: "scatter",
              mode: "markers",
              name: "Killed / lakh pop (sparse)",
              x: sparseTrends.map((r) => r.year),
              y: sparseTrends.map((r) => r.killed_per_lakh_pop),
              xaxis: "x",
              yaxis: "y",
              marker: { color: colors.tertiary, size: 8, symbol: "circle-open", line: { width: 2, color: colors.tertiary } },
              hovertemplate: "%{x}: %{y} killed / lakh pop (isolated year)<extra></extra>",
            },
            {
              type: "scatter",
              mode: "lines+markers",
              name: "Killed / lakh pop (1994–2025)",
              x: annualTrends.map((r) => r.year),
              y: annualTrends.map((r) => r.killed_per_lakh_pop),
              xaxis: "x",
              yaxis: "y",
              connectgaps: false,
              line: { color: colors.tertiary, width: 2.3 },
              marker: { size: 4 },
              hovertemplate: "%{x}: %{y} killed / lakh pop<extra></extra>",
            },
            {
              type: "scatter",
              mode: "markers",
              name: "Killed / 10k vehicles (sparse)",
              x: sparseTrends.map((r) => r.year),
              y: sparseTrends.map((r) => r.killed_per_10k_vehicles),
              xaxis: "x",
              yaxis: "y2",
              marker: { color: colors.secondary, size: 8, symbol: "circle-open", line: { width: 2, color: colors.secondary } },
              hovertemplate: "%{x}: %{y} killed / 10k vehicles (isolated year)<extra></extra>",
            },
            {
              type: "scatter",
              mode: "lines+markers",
              name: "Killed / 10k vehicles (1994–2022)",
              x: annualTrends.map((r) => r.year),
              y: annualTrends.map((r) => r.killed_per_10k_vehicles),
              xaxis: "x",
              yaxis: "y2",
              connectgaps: false,
              line: { color: colors.secondary, width: 2.3 },
              marker: { size: 4 },
              hovertemplate: "%{x}: %{y} killed / 10k vehicles<extra></extra>",
            },
          ]}
          layout={{
            showlegend: false,
            annotations: [
              {
                text: "<b>Deaths per lakh population</b> (sparse 1970–90 unjoined)",
                xref: "paper",
                yref: "paper",
                x: 0,
                y: 1.03,
                showarrow: false,
                xanchor: "left",
                font: { size: 11, color: colors.tertiary },
              },
              {
                text: "<b>Deaths per 10,000 registered vehicles</b> (2023–25 blank — data not available)",
                xref: "paper",
                yref: "paper",
                x: 0,
                y: 0.46,
                showarrow: false,
                xanchor: "left",
                font: { size: 11, color: colors.secondary },
              },
            ],
            shapes: [
              {
                type: "rect",
                xref: "x",
                yref: "y2 domain",
                x0: 2022.5,
                x1: 2025.8,
                y0: 0,
                y1: 1,
                fillcolor: theme === "dark" ? "rgba(148, 163, 184, 0.12)" : "rgba(100, 116, 139, 0.10)",
                line: { width: 0 },
                layer: "below",
              },
            ],
            xaxis: { title: { text: "Calendar year" }, range: [1968, 2026.5], anchor: "y2" },
            yaxis: {
              domain: [0.56, 0.96],
              title: { text: "/ lakh pop" },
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
    </section>
  );
}

type StateSortKey = "state_ut" | "accidents_2025" | "killed_2025" | "severity_2025";

/**
 * Official MoRTH 2025 tab content for DataMethodsPage:
 * - Reporting-bias benchmark (News Crashes.xlsx vs Official Table 6.1, 2022–2023)
 * - Million-plus cities summary (2021–2025)
 * - All 36 States/UTs table (2021–2025, sortable)
 */
export function MorthDataMethodsTab() {
  const { data, loading, error } = useMorth2025();
  const [sortKey, setSortKey] = useState<StateSortKey>("killed_2025");
  const [sortDesc, setSortDesc] = useState(true);

  const sortedStates = useMemo(() => {
    if (!data) return [];
    const copy = [...data.states];
    copy.sort((a, b) => {
      if (sortKey === "state_ut") {
        return sortDesc ? b.state_ut.localeCompare(a.state_ut) : a.state_ut.localeCompare(b.state_ut);
      }
      return sortDesc ? b[sortKey] - a[sortKey] : a[sortKey] - b[sortKey];
    });
    return copy;
  }, [data, sortKey, sortDesc]);

  if (loading) {
    return (
      <p className="mt-3 text-xs" style={{ color: "var(--text-muted)" }}>
        Loading official MoRTH 2025 tables…
      </p>
    );
  }
  if (error || !data) {
    return (
      <p className="mt-3 text-xs" style={{ color: "var(--status-warn)" }}>
        Unable to load MoRTH 2025 tables: {error ?? "not loaded"}.
      </p>
    );
  }

  const toggleSort = (key: StateSortKey) => {
    if (key === sortKey) {
      setSortDesc((d) => !d);
    } else {
      setSortKey(key);
      setSortDesc(key !== "state_ut");
    }
  };

  const bm = data.reporting_bias_benchmark;
  const tot2025 = data.national_totals_5yr.find((r) => r.year === 2025);

  return (
    <div className="mt-3 space-y-4 text-xs">
      {/* Header & attribution */}
      <div
        className="rounded-lg border p-3"
        style={{ borderColor: "var(--status-ok)", backgroundColor: "var(--status-ok-soft)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <OfficialBadge label="Road Accidents in India 2025" />
            <span className="text-[11px]" style={{ color: "var(--text-primary)" }}>
              Published {data.metadata.published_date} ·{" "}
              <a
                href={data.metadata.source_url}
                target="_blank"
                rel="noreferrer"
                className="underline hover:opacity-80"
              >
                Official PDF (morth.gov.in)
              </a>
            </span>
          </div>
          {tot2025 && (
            <span className="font-semibold tabular-nums">
              2025 All-India: {tot2025.accidents.toLocaleString()} accidents · {tot2025.killed.toLocaleString()} killed
            </span>
          )}
        </div>
        <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
          {data.metadata.publisher}. Kept strictly separate from <em>News Crashes.xlsx</em> and legacy supporting files. PDF SHA-256: <code className="break-all">{data.metadata.pdf_sha256.slice(0, 16)}…</code>
        </p>
      </div>

      {/* Reporting-Bias Benchmark: News vs Official Million-Plus Share */}
      {bm.available && bm.by_year && bm.by_year.length > 0 && (
        <div className="space-y-1.5">
          <h4 className="text-[13px] font-semibold">
            Million-Plus Cities Death Share: News Reports vs Official MoRTH (2022–2023)
          </h4>
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Side-by-side comparison only (never merged). Definitions may differ slightly; reporting bias is a possible explanation for the gap.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                  <th className="py-1.5 pe-3 text-start">Year</th>
                  <th className="py-1.5 pe-3 text-end">News Crashes MPC Share</th>
                  <th className="py-1.5 pe-3 text-end">Official MoRTH Share (Tbl 6.1)</th>
                  <th className="py-1.5 pe-3 text-end">Difference</th>
                  <th className="py-1.5 text-end">Ratio</th>
                </tr>
              </thead>
              <tbody>
                {bm.by_year.map((row) => (
                  <tr key={row.year} className="border-b" style={{ borderColor: "var(--border-color)" }}>
                    <td className="py-1.5 pe-3 font-medium tabular-nums">{row.year}</td>
                    <td className="py-1.5 pe-3 text-end tabular-nums">
                      <strong>{row.news_killed_mpc_share_pct}%</strong>{" "}
                      <span style={{ color: "var(--text-muted)" }}>
                        ({row.news_killed_mpc.toLocaleString()}/{row.news_killed_total.toLocaleString()})
                      </span>
                    </td>
                    <td className="py-1.5 pe-3 text-end tabular-nums">
                      <strong>{row.official_killed_mpc_share_pct}%</strong>{" "}
                      <span style={{ color: "var(--text-muted)" }}>
                        ({row.official_killed_mpc.toLocaleString()}/{row.official_killed_total.toLocaleString()})
                      </span>
                    </td>
                    <td className="py-1.5 pe-3 text-end font-semibold tabular-nums" style={{ color: "var(--status-warn)" }}>
                      {row.share_diff_pp > 0 ? `+${row.share_diff_pp}` : row.share_diff_pp} pp
                    </td>
                    <td className="py-1.5 text-end font-semibold tabular-nums">
                      {row.ratio_news_to_official != null ? `${row.ratio_news_to_official}×` : "n/a"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Million-Plus Cities 5-year Official Summary */}
      <div className="space-y-1.5">
        <h4 className="text-[13px] font-semibold">Million-Plus Cities Summary (Official Table 6.1, 2021–2025)</h4>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                <th className="py-1.5 pe-3 text-start">Year</th>
                <th className="py-1.5 pe-3 text-end">MPC Accidents (Share)</th>
                <th className="py-1.5 pe-3 text-end">MPC Killed (Share)</th>
                <th className="py-1.5 pe-3 text-end">MPC Severity</th>
                <th className="py-1.5 text-end">All-India Severity</th>
              </tr>
            </thead>
            <tbody>
              {data.cities.map((c) => (
                <tr key={c.year} className="border-b" style={{ borderColor: "var(--border-color)" }}>
                  <td className="py-1.5 pe-3 font-medium tabular-nums">{c.year}</td>
                  <td className="py-1.5 pe-3 text-end tabular-nums">
                    {c.mpc_accidents.toLocaleString()} ({c.mpc_accidents_share_pct}%)
                  </td>
                  <td className="py-1.5 pe-3 text-end tabular-nums">
                    {c.mpc_killed.toLocaleString()} ({c.mpc_killed_share_pct}%)
                  </td>
                  <td className="py-1.5 pe-3 text-end tabular-nums">{c.mpc_severity.toFixed(1)}</td>
                  <td className="py-1.5 text-end tabular-nums">{c.all_india_severity.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 36 States / UTs Official Table */}
      <div className="space-y-1.5">
        <h4 className="text-[13px] font-semibold">
          All 36 States &amp; UTs (Tables 5.1 &amp; 5.6, Post-2019 Boundaries)
        </h4>
        <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
          Severity = persons killed per 100 reported accidents. Large differences (e.g., Kerala 7.6 vs Mizoram 85.6) reflect non-fatal reporting completeness as well as crash severity. Click column headers to sort.
        </p>
        <div className="max-h-96 overflow-auto rounded-lg border" style={{ borderColor: "var(--border-color)" }}>
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0" style={{ backgroundColor: "var(--surface-subtle)" }}>
              <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                {(
                  [
                    ["state_ut", "State / UT", "text-start"],
                    ["accidents_2025", "2025 Accidents", "text-end"],
                    ["killed_2025", "2025 Killed", "text-end"],
                    ["severity_2025", "2025 Severity", "text-end"],
                  ] as Array<[StateSortKey, string, string]>
                ).map(([key, label, align]) => (
                  <th key={key} className={`px-2.5 py-2 font-semibold ${align}`}>
                    <button
                      type="button"
                      onClick={() => toggleSort(key)}
                      className="inline-flex items-center gap-1 hover:underline"
                    >
                      {label}
                      <span aria-hidden="true" style={{ color: "var(--text-muted)" }}>
                        {sortKey === key ? (sortDesc ? "↓" : "↑") : ""}
                      </span>
                    </button>
                  </th>
                ))}
                <th className="px-2.5 py-2 text-end font-semibold">2021 Killed</th>
                <th className="px-2.5 py-2 text-end font-semibold">2022–24 Avg Killed</th>
              </tr>
            </thead>
            <tbody>
              {sortedStates.map((s) => {
                const avg2224 = Math.round((s.killed_2022 + s.killed_2023 + s.killed_2024) / 3);
                return (
                  <tr key={s.state_ut} className="border-b" style={{ borderColor: "var(--border-color)" }}>
                    <td className="px-2.5 py-1.5 font-medium">{s.state_ut}</td>
                    <td className="px-2.5 py-1.5 text-end tabular-nums">{s.accidents_2025.toLocaleString()}</td>
                    <td className="px-2.5 py-1.5 text-end font-semibold tabular-nums">{s.killed_2025.toLocaleString()}</td>
                    <td className="px-2.5 py-1.5 text-end tabular-nums">{s.severity_2025.toFixed(1)}</td>
                    <td className="px-2.5 py-1.5 text-end tabular-nums" style={{ color: "var(--text-muted)" }}>
                      {s.killed_2021.toLocaleString()}
                    </td>
                    <td className="px-2.5 py-1.5 text-end tabular-nums" style={{ color: "var(--text-muted)" }}>
                      {avg2224.toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
