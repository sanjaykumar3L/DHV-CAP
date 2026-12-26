import { useEffect, useMemo, useState } from "react";
import {
  fetchCrashes,
  fetchDistributions,
  fetchSummary,
  type CrashFeatureProperties,
  type DistributionsResponse,
  type PrimaryFilters,
  type SummaryResponse,
} from "../api/client";
import { PlotlyChart } from "../charts/PlotlyChart";
import { ChartCard } from "../components/ChartCard";
import { KpiIcon } from "../components/Icons";
import { useResolvedTheme } from "../components/ThemeSelect";
import {
  formatFatalityBand,
  formatRoadType,
  getSemanticColors,
  roadTypeCodeFromLabel,
} from "../utils/display";
import {
  fatalityBandFinding,
  roadTypeFinding,
  stateReportsFinding,
  topCategoryFinding,
  weekdayFinding,
} from "../utils/findings";

interface SummaryBadgeMeta {
  source?: string;
  years?: string;
  recordCount?: number;
  flagged2021?: number;
  possibleDuplicates?: number;
  hospitalPoliceLocations?: number;
  stateMismatches?: number;
}

interface OverviewPageProps {
  filters: PrimaryFilters;
  onUpdateFilters: (next: PrimaryFilters) => void;
  onResetFilters: () => void;
  onSummaryMeta?: (meta: SummaryBadgeMeta) => void;
  onNavigate?: (pageId: string) => void;
}

export function OverviewPage({
  filters,
  onUpdateFilters,
  onResetFilters,
  onSummaryMeta,
  onNavigate,
}: OverviewPageProps) {
  const [summaryData, setSummaryData] = useState<SummaryResponse | null>(null);
  const [distData, setDistData] = useState<DistributionsResponse | null>(null);
  const [crashRows, setCrashRows] = useState<CrashFeatureProperties[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const theme = useResolvedTheme();
  const colors = getSemanticColors(theme);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      fetchSummary(filters),
      fetchDistributions(filters),
      fetchCrashes(filters, 3000),
    ])
      .then(([sumRes, distRes, crashRes]) => {
        if (!cancelled) {
          setSummaryData(sumRes);
          setDistData(distRes);
          setCrashRows(crashRes.features.map((f) => f.properties));
          onSummaryMeta?.({
            source: sumRes.source,
            years: sumRes.years,
            recordCount: sumRes.record_count,
            flagged2021: sumRes.summary.flagged_2021_in_view,
            possibleDuplicates: sumRes.summary.possible_duplicates_in_view,
            hospitalPoliceLocations: sumRes.summary.proxy_locations_in_view,
            stateMismatches: sumRes.summary.state_mismatches_in_view,
          });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load overview data.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [filters, onSummaryMeta]);

  const stateTreemap = useMemo(() => {
    const counts = new Map<string, { crashes: number; killed: number }>();
    for (const r of crashRows) {
      const prev = counts.get(r.state) ?? { crashes: 0, killed: 0 };
      prev.crashes += 1;
      prev.killed += Number(r.killed) || 0;
      counts.set(r.state, prev);
    }
    const ordered = [...counts.entries()].sort((a, b) => b[1].crashes - a[1].crashes);
    return {
      labels: ordered.map(([st]) => st),
      values: ordered.map(([, v]) => v.crashes),
      killed: ordered.map(([, v]) => v.killed),
      totalStates: ordered.length,
    };
  }, [crashRows]);

  if (loading) {
    return (
      <section aria-live="polite" className="analytics-card p-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
        Loading overview metrics and charts…
      </section>
    );
  }

  if (error) {
    return (
      <section role="alert" className="analytics-card p-6" style={{ borderColor: "var(--status-warn)" }}>
        <h3 className="text-sm font-semibold" style={{ color: "var(--status-warn)" }}>
          Unable to load Overview data
        </h3>
        <p className="mt-1 text-sm">{error}</p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-3 rounded-lg border px-3 py-1.5 text-xs font-medium"
          style={{ borderColor: "var(--border-color)" }}
        >
          Reset filters and retry
        </button>
      </section>
    );
  }

  if (!summaryData || !distData) {
    return null;
  }

  const s = summaryData.summary;
  const d = distData.distributions;
  const src = summaryData.source;
  const yrs = summaryData.years;
  const n = summaryData.record_count;

  if (n === 0) {
    return (
      <section className="analytics-card p-8 text-center">
        <h3 className="text-base font-semibold">No matching crashes</h3>
        <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
          0 records match the current filters ({yrs}).
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-4 rounded-lg border px-3 py-1.5 text-sm font-medium"
          style={{ borderColor: "var(--accent)", backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
        >
          Reset filters
        </button>
      </section>
    );
  }

  const fbItems = d.fatality_band ?? [];
  const rtItems = d.road_type ?? [];
  const rtReadableItems = rtItems.map((i) => ({ ...i, label: formatRoadType(i.label) }));
  const stateItems = (d.state_top15 ?? []).slice(0, 10);
  const crashItems = (d.crash_type ?? []).slice(0, 8);
  const wdItems = d.crash_weekday ?? [];

  const toggleFilter = (key: "state" | "road_type" | "fatality_band", label: string) => {
    const val =
      key === "road_type"
        ? roadTypeCodeFromLabel(label)
        : key === "fatality_band"
        ? label.replace(" killed", "").replace("–", "-")
        : label;
    const nextVal = filters[key] === val ? "" : val;
    onUpdateFilters({ ...filters, [key]: nextVal });
  };

  const singleDeathPct = s.crashes > 0
    ? ((crashRows.filter((r) => r.fatality_band === "1").length / s.crashes) * 100).toFixed(1)
    : "0.0";
  const injuredRatio = s.total_killed > 0 ? (s.total_injured / s.total_killed).toFixed(2) : "n/a";

  const kpiCards = [
    {
      label: "Reported fatal crashes",
      value: s.crashes.toLocaleString(),
      sub: `${singleDeathPct}% single-death`,
      accent: colors.crashes,
      icon: "crashes" as const,
    },
    {
      label: "Total killed",
      value: s.total_killed.toLocaleString(),
      sub: `Avg ${s.mean_killed_per_crash ?? "n/a"} / crash`,
      accent: colors.tertiary,
      icon: "killed" as const,
    },
    {
      label: "Total injured",
      value: s.total_injured.toLocaleString(),
      sub: `${injuredRatio}× killed`,
      accent: colors.secondary,
      icon: "injured" as const,
    },
    {
      label: "Median killed / crash",
      value: String(s.median_killed_per_crash ?? "n/a"),
      sub: `Max ${s.max_killed_single_crash ?? "n/a"} in one crash`,
      accent: colors.tertiary,
      icon: "median" as const,
    },
  ];

  const mapLink = onNavigate ? (
    <button
      type="button"
      onClick={() => onNavigate("map")}
      className="rounded-md px-2 py-0.5 text-[10.5px] font-semibold hover:underline"
      style={{ color: "var(--accent)", backgroundColor: "var(--accent-soft)" }}
    >
      Explore map →
    </button>
  ) : undefined;

  return (
    <div className="space-y-3">
      {/* Upgraded KPI strip — fits above the fold with first 2 charts at 1366x768 */}
      <section aria-label="Headline figures" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {kpiCards.map((kpi) => (
          <div key={kpi.label} className="analytics-card flex items-start justify-between gap-2 px-3 py-2.5 sm:px-3.5">
            <div className="min-w-0">
              <p className="text-[11px] font-medium leading-tight" style={{ color: "var(--text-muted)" }}>
                {kpi.label}
              </p>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                <p className="text-xl font-bold tabular-nums leading-tight tracking-tight sm:text-2xl">
                  {kpi.value}
                </p>
              </div>
              <p className="mt-0.5 text-[10.5px] tabular-nums" style={{ color: "var(--text-muted)" }}>
                {kpi.sub}
              </p>
            </div>
            <span
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:flex"
              style={{
                backgroundColor: `color-mix(in srgb, ${kpi.accent} 14%, transparent)`,
                color: kpi.accent,
              }}
            >
              <KpiIcon kind={kpi.icon} />
            </span>
          </div>
        ))}
      </section>

      {/* First row: Fatality Band + Road Type */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ChartCard
          title="Fatality Band (Magnitude, Not Severity Class)"
          finding={fatalityBandFinding(fbItems, crashRows)}
          source={src}
          years={yrs}
          recordCount={n}
          tag="Fatal only"
          hint="Click bar"
        >
          <PlotlyChart
            ariaLabel="Bar chart of fatal crashes by fatality band"
            height={215}
            onBarClick={(lbl) => toggleFilter("fatality_band", lbl)}
            data={[
              {
                type: "bar",
                x: fbItems.map((i) => formatFatalityBand(i.label)),
                y: fbItems.map((i) => i.count),
                marker: {
                  color: fbItems.map((i) => {
                    if (filters.fatality_band && filters.fatality_band !== i.label) {
                      return colors.muted;
                    }
                    return (
                      colors.fatalityBand[i.label as "1" | "2-3" | "4+"] ?? colors.fatalityBand["4+"]
                    );
                  }),
                },
                hovertemplate: "%{x}: %{y:,} crashes<extra></extra>",
              },
            ]}
            layout={{
              margin: { l: 46, r: 12, t: 8, b: 36 },
              xaxis: {
                type: "category",
                categoryorder: "array",
                categoryarray: ["1 killed", "2–3 killed", "4+ killed"],
              },
              yaxis: { title: { text: "Crashes" } },
            }}
          />
        </ChartCard>

        <ChartCard
          title="Road Type"
          finding={roadTypeFinding(crashRows, rtReadableItems)}
          source={src}
          years={yrs}
          recordCount={n}
          tag="No exposure data"
          hint="Click bar"
        >
          <PlotlyChart
            ariaLabel="Bar chart of fatal crashes by road type"
            height={215}
            onBarClick={(lbl) => toggleFilter("road_type", lbl)}
            data={[
              {
                type: "bar",
                x: rtItems.map((i) => formatRoadType(i.label)),
                y: rtItems.map((i) => i.count),
                marker: {
                  color: rtItems.map((i) => {
                    if (filters.road_type && filters.road_type !== i.label) {
                      return colors.muted;
                    }
                    return colors.road[i.label as "NH" | "SH" | "OR"] ?? colors.crashes;
                  }),
                },
                hovertemplate: "%{x}: %{y:,} crashes<extra></extra>",
              },
            ]}
            layout={{
              margin: { l: 46, r: 12, t: 8, b: 36 },
              xaxis: { type: "category" },
              yaxis: { title: { text: "Crashes" } },
            }}
          />
        </ChartCard>
      </div>

      {/* State Treemap */}
      <ChartCard
        title="State Share Treemap — All States & UTs (Reported Crashes, Not Risk)"
        finding={stateReportsFinding(crashRows, "treemap")}
        source={src}
        years={yrs}
        recordCount={n}
        tag="Not road risk"
        action={mapLink}
      >
        <PlotlyChart
          ariaLabel="Treemap of reported fatal crashes across all states and union territories"
          height={285}
          onBarClick={(lbl) => toggleFilter("state", lbl)}
          data={[
            {
              type: "treemap",
              labels: stateTreemap.labels,
              parents: stateTreemap.labels.map(() => ""),
              values: stateTreemap.values,
              branchvalues: "total",
              customdata: stateTreemap.killed,
              texttemplate: "<b>%{label}</b><br>%{value:,}",
              hovertemplate:
                "<b>%{label}</b><br>Crashes: %{value:,} (%{percentRoot:.1%})<br>Killed: %{customdata:,}<extra></extra>",
              pathbar: { visible: false },
              root: { color: "rgba(0,0,0,0)" },
              tiling: { pad: 0 },
              marker: {
                pad: { t: 0, l: 0, r: 0, b: 0 },
                colors: stateTreemap.values,
                colorscale: theme === "dark" ? "Viridis" : "YlGnBu",
                reversescale: theme !== "dark",
                showscale: false,
                line: { width: 1, color: theme === "dark" ? "#0f172a" : "#ffffff" },
              },
            } as unknown as Plotly.Data,
          ]}
          layout={{ margin: { l: 0, r: 0, t: 0, b: 0 } }}
        />
      </ChartCard>

      {/* Secondary row: Top 10 States + Top Crash Types */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ChartCard
          title="Top 10 States — Ranked Count (Reported Crashes, Not Risk)"
          finding={stateReportsFinding(crashRows, "top10")}
          source={src}
          years={yrs}
          recordCount={n}
          tag="Ranked count"
          hint="Click bar"
        >
          <PlotlyChart
            ariaLabel="Horizontal bar chart of top states by reported fatal crashes"
            height={255}
            onBarClick={(lbl) => toggleFilter("state", lbl)}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: [...stateItems].reverse().map((i) => i.label),
                x: [...stateItems].reverse().map((i) => i.count),
                marker: {
                  color: [...stateItems].reverse().map((i) => {
                    if (filters.state && filters.state !== i.label) return colors.muted;
                    return colors.crashes;
                  }),
                },
                hovertemplate: "%{y}: %{x:,} reported fatal crashes<extra></extra>",
              },
            ]}
            layout={{
              margin: { l: 120, r: 16, t: 8, b: 36 },
              xaxis: { title: { text: "Reported fatal crashes" } },
            }}
          />
        </ChartCard>

        <ChartCard
          title="Top Crash Types"
          finding={topCategoryFinding(
            crashItems,
            "crash type",
            "Article descriptions, not police codes."
          )}
          source={src}
          years={yrs}
          recordCount={n}
          action={
            onNavigate ? (
              <button
                type="button"
                onClick={() => onNavigate("conditions")}
                className="rounded-md px-2 py-0.5 text-[10.5px] font-semibold hover:underline"
                style={{ color: "var(--accent)", backgroundColor: "var(--accent-soft)" }}
              >
                Conditions →
              </button>
            ) : undefined
          }
        >
          <PlotlyChart
            ariaLabel="Horizontal bar chart of top crash types"
            height={255}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: [...crashItems].reverse().map((i) => i.label),
                x: [...crashItems].reverse().map((i) => i.count),
                marker: { color: colors.secondary },
                hovertemplate: "%{y}: %{x:,} crashes<extra></extra>",
              },
            ]}
            layout={{
              margin: { l: 140, r: 16, t: 8, b: 36 },
              xaxis: { title: { text: "Crashes" } },
            }}
          />
        </ChartCard>
      </div>

      <ChartCard
        title="Day of Week (Derived from Crash Date)"
        finding={weekdayFinding(wdItems)}
        source={src}
        years={yrs}
        recordCount={n}
        tag="Not traffic-adjusted"
      >
        <PlotlyChart
          ariaLabel="Bar chart of reported fatal crashes by weekday"
          height={225}
          data={[
            {
              type: "bar",
              x: wdItems.map((i) => i.label),
              y: wdItems.map((i) => i.count),
              marker: { color: colors.crashes },
              hovertemplate: "%{x}: %{y:,} crashes<extra></extra>",
            },
          ]}
          layout={{
            yaxis: { title: { text: "Crashes" } },
          }}
        />
      </ChartCard>
    </div>
  );
}
