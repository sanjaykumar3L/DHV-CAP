import { useEffect, useState } from "react";
import {
  fetchAssociations,
  fetchDistributions,
  type AssociationsResponse,
  type DistributionsResponse,
  type PrimaryFilters,
} from "../api/client";
import { PlotlyChart } from "../charts/PlotlyChart";
import { ChartCard } from "../components/ChartCard";
import { useResolvedTheme } from "../components/ThemeSelect";
import { topCategoryFinding } from "../utils/findings";

interface ConditionsPageProps {
  filters: PrimaryFilters;
}

const MISSING_PARAMS = [
  { param: "Road type (NH / SH / OR)", status: "Available in primary data" },
  { param: "Vehicle category (Vehicle 1 & 2)", status: "Available in primary data" },
  { param: "Crash type", status: "Available in primary data" },
  { param: "Time of day", status: "Not available in primary (use 2001–2014 bands on Time page)" },
  { param: "Junction type", status: "Not available" },
  { param: "Lighting condition", status: "Not available" },
  { param: "Weather", status: "Not recorded (no bulk Open-Meteo fetch run)" },
  { param: "Severity class", status: "Not available (every crash is fatal; use fatality band)" },
];

export function ConditionsPage({ filters }: ConditionsPageProps) {
  const [dist, setDist] = useState<DistributionsResponse | null>(null);
  const [assoc, setAssoc] = useState<AssociationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const theme = useResolvedTheme();

  const blue = theme === "dark" ? "#56b4e9" : "#0072b2";
  const teal = theme === "dark" ? "#22c5a6" : "#009e73";
  const orange = theme === "dark" ? "#e69f00" : "#d55e00";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([fetchDistributions(filters), fetchAssociations()])
      .then(([dRes, aRes]) => {
        if (!cancelled) {
          setDist(dRes);
          setAssoc(aRes);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load conditions.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filters]);

  if (loading) {
    return (
      <section className="rounded-lg border p-8 text-center text-sm" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)", color: "var(--text-muted)" }}>
        Loading conditions and association tests...
      </section>
    );
  }
  if (error || !dist || !assoc) {
    return (
      <section role="alert" className="rounded-lg border p-6 text-sm" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--status-warn)" }}>
        {error ?? "Unable to load conditions data."}
      </section>
    );
  }

  const d = dist.distributions;
  const src = dist.source;
  const yrs = dist.years;
  const n = dist.record_count;

  const v1 = (d.vehicle_1 ?? []).slice(0, 8);
  const v2 = (d.vehicle_object_2_top12 ?? []).slice(0, 8);
  const gender = d.gender ?? [];
  const city = d.million_plus_city_flag ?? [];

  const a = assoc.associations;
  const assocRows = [
    {
      label: "Road type × Fatality band",
      method: "Chi-square",
      stat: `χ² = ${a.road_type_vs_fatality_band.chi2} (dof=${a.road_type_vs_fatality_band.dof})`,
      p: a.road_type_vs_fatality_band.p_display,
      effect: `Cramér's V = ${a.road_type_vs_fatality_band.cramers_v}`,
      note: a.road_type_vs_fatality_band.interpretation ?? "",
    },
    {
      label: "Crash type (top 8) × Fatality band",
      method: "Chi-square",
      stat: `χ² = ${a.crash_type_top8_vs_fatality_band.chi2} (dof=${a.crash_type_top8_vs_fatality_band.dof})`,
      p: a.crash_type_top8_vs_fatality_band.p_display,
      effect: `Cramér's V = ${a.crash_type_top8_vs_fatality_band.cramers_v}`,
      note: a.crash_type_top8_vs_fatality_band.interpretation ?? "",
    },
    {
      label: "Million-plus cities vs all other places × Fatality band",
      method: "Chi-square",
      stat: `χ² = ${a.million_plus_vs_fatality_band.chi2} (dof=${a.million_plus_vs_fatality_band.dof})`,
      p: a.million_plus_vs_fatality_band.p_display,
      effect: `Cramér's V = ${a.million_plus_vs_fatality_band.cramers_v}`,
      note: a.million_plus_vs_fatality_band.interpretation ?? "",
    },
    {
      label: "Road type × Killed count",
      method: "Kruskal-Wallis H",
      stat: `H = ${a.road_type_vs_killed_kruskal.h_stat}`,
      p: a.road_type_vs_killed_kruskal.p_display,
      effect: (a.road_type_vs_killed_kruskal.groups ?? []).map((g) => `${g.group}: med ${g.median}`).join(", "),
      note: a.road_type_vs_killed_kruskal.note ?? "",
    },
    {
      label: "Day type (Weekday vs Weekend) × Killed count",
      method: "Mann-Whitney U",
      stat: `U = ${a.day_type_vs_killed_mannwhitney.u_stat}`,
      p: a.day_type_vs_killed_mannwhitney.p_display,
      effect: (a.day_type_vs_killed_mannwhitney.groups ?? []).map((g) => `${g.group}: med ${g.median}`).join(", "),
      note: a.day_type_vs_killed_mannwhitney.note ?? "",
    },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="Primary Vehicle Category (Vehicle 1)" finding={topCategoryFinding(v1, "vehicle")} source={src} years={yrs} recordCount={n}>
          <PlotlyChart
            ariaLabel="Horizontal bar chart of Vehicle 1 categories"
            height={270}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: [...v1].reverse().map((i) => i.label),
                x: [...v1].reverse().map((i) => i.count),
                marker: { color: blue },
              },
            ]}
            layout={{ margin: { l: 130, r: 16, t: 12, b: 40 }, xaxis: { title: { text: "Crashes" } } }}
          />
        </ChartCard>

        <ChartCard title="Striking Vehicle / Object (Vehicle/Object 2)" finding={topCategoryFinding(v2, "striking object")} source={src} years={yrs} recordCount={n}>
          <PlotlyChart
            ariaLabel="Horizontal bar chart of Vehicle or Object 2 categories"
            height={270}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: [...v2].reverse().map((i) => i.label),
                x: [...v2].reverse().map((i) => i.count),
                marker: { color: teal },
              },
            ]}
            layout={{ margin: { l: 130, r: 16, t: 12, b: 40 }, xaxis: { title: { text: "Crashes" } } }}
          />
        </ChartCard>

        <ChartCard title="Million-Plus Cities vs All Other Places" finding="Possible media/reporting bias: smaller-fatality crashes appear more often in metro editions." source={src} years={yrs} recordCount={n}>
          <PlotlyChart
            ariaLabel="Bar chart comparing million-plus cities with all other places"
            height={230}
            data={[
              {
                type: "bar",
                x: city.map((i) => i.label),
                y: city.map((i) => i.count),
                marker: { color: [orange, blue] },
              },
            ]}
            layout={{ yaxis: { title: { text: "Crashes" } } }}
          />
        </ChartCard>

        <ChartCard title="Victim Gender (Missing Values Preserved)" finding={topCategoryFinding(gender, "gender")} source={src} years={yrs} recordCount={n}>
          <PlotlyChart
            ariaLabel="Bar chart of reported victim gender including missing category"
            height={230}
            data={[
              {
                type: "bar",
                x: gender.map((i) => i.label),
                y: gender.map((i) => i.count),
                marker: { color: teal },
              },
            ]}
            layout={{ yaxis: { title: { text: "Crashes" } } }}
          />
        </ChartCard>
      </div>

      {/* CO3 Association tests table (full unfiltered primary dataset) */}
      <section className="rounded-lg border p-4" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
        <h3 className="text-sm font-semibold">Statistical Associations (CO3 — Full Primary Dataset, n = {assoc.record_count.toLocaleString()})</h3>
        <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
          All tests describe statistical <strong>associations, never causes</strong>. Very small p-values are shown as <code>p &lt; 0.001</code>. Source: {assoc.source} ({assoc.years}).
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-start text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                <th className="py-2 pe-3 text-start font-semibold">Comparison</th>
                <th className="py-2 pe-3 text-start font-semibold">Test</th>
                <th className="py-2 pe-3 text-start font-semibold">Statistic</th>
                <th className="py-2 pe-3 text-start font-semibold">p-value</th>
                <th className="py-2 text-start font-semibold">Effect / Medians</th>
              </tr>
            </thead>
            <tbody>
              {assocRows.map((row) => (
                <tr key={row.label} className="border-b align-top" style={{ borderColor: "var(--border-color)" }}>
                  <td className="py-2 pe-3">
                    <div className="font-medium">{row.label}</div>
                    <div className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>{row.note}</div>
                  </td>
                  <td className="py-2 pe-3 whitespace-nowrap">{row.method}</td>
                  <td className="py-2 pe-3 whitespace-nowrap">{row.stat}</td>
                  <td className="py-2 pe-3 whitespace-nowrap font-medium">{row.p}</td>
                  <td className="py-2">{row.effect}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Parameter availability */}
      <section className="rounded-lg border p-4" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
        <h3 className="text-sm font-semibold">Parameter Availability in Primary Data</h3>
        <div className="mt-2 grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2">
          {MISSING_PARAMS.map((item) => (
            <div key={item.param} className="rounded border px-3 py-2" style={{ borderColor: "var(--border-color)" }}>
              <strong>{item.param}:</strong>{" "}
              <span style={{ color: item.status.startsWith("Not ") ? "var(--status-warn)" : "var(--text-muted)" }}>
                {item.status}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
