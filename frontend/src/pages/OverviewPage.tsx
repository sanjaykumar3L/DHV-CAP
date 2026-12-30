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
  fatalityShareTitle,
  rankedTopTitle,
  roadTypeFinding,
  stateReportsFinding,
  stateShareTitle,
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

  const fatalityShares = useMemo(() => {
    const bands: Array<"1" | "2-3" | "4+"> = ["1", "2-3", "4+"];
    const totalCrashes = crashRows.length;
    const totalKilled = crashRows.reduce((sum, r) => sum + (Number(r.killed) || 0), 0);
    return bands.map((band) => {
      const subset = crashRows.filter((r) => r.fatality_band === band);
      const crashes = subset.length;
      const killed = subset.reduce((sum, r) => sum + (Number(r.killed) || 0), 0);
      const crashPct = totalCrashes > 0 ? Number(((crashes / totalCrashes) * 100).toFixed(1)) : 0;
      const deathPct = totalKilled > 0 ? Number(((killed / totalKilled) * 100).toFixed(1)) : 0;
      return { band, label: formatFatalityBand(band), crashes, killed, crashPct, deathPct };
    });
  }, [crashRows]);

  const stateTop10 = useMemo(() => {
    const counts = new Map<string, { crashes: number; killed: number }>();
    for (const r of crashRows) {
      const prev = counts.get(r.state) ?? { crashes: 0, killed: 0 };
      prev.crashes += 1;
      prev.killed += Number(r.killed) || 0;
      counts.set(r.state, prev);
    }
    const ordered = [...counts.entries()].sort((a, b) => b[1].crashes - a[1].crashes);
    const top10 = ordered.slice(0, 10).map(([label, v]) => ({
      label,
      crashes: v.crashes,
      killed: v.killed,
      isOthers: false,
    }));
    const rest = ordered.slice(10);
    if (rest.length > 0) {
      top10.push({
        label: `Others (${rest.length} states/UTs)`,
        crashes: rest.reduce((s, [, v]) => s + v.crashes, 0),
        killed: rest.reduce((s, [, v]) => s + v.killed, 0),
        isOthers: true,
      });
    }
    return { items: top10, totalStates: ordered.length };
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
  const crashItems = (d.crash_type ?? []).slice(0, 8);
  const wdItems = d.crash_weekday ?? [];

  const toggleFilter = (key: "state" | "road_type" | "fatality_band", label: string) => {
    if (key === "state" && label.startsWith("Others (")) return;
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

      {/* First row: Fatality Band 100% Stacked Shares + Road Type */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ChartCard
          title={fatalityShareTitle(crashRows)}
          finding={fatalityBandFinding(fbItems, crashRows)}
          source={src}
          years={yrs}
          recordCount={n}
          tag="Fatal only · 100% share"
          hint="Click segment"
        >
          <PlotlyChart
            ariaLabel="Horizontal 100% stacked bar chart comparing fatality band shares of crashes and deaths"
            height={215}
            onSegmentClick={(seriesName) => toggleFilter("fatality_band", seriesName)}
            data={fatalityShares.map((fb) => {
              const isDimmed = Boolean(filters.fatality_band && filters.fatality_band !== fb.band);
              const segTextColor =
                theme === "dark"
                  ? "#0f172a"
                  : fb.band === "2-3"
                  ? "#0f172a"
                  : "#ffffff";
              return {
                type: "bar",
                orientation: "h",
                name: fb.label,
                y: ["Share of deaths", "Share of crashes"],
                x: [fb.deathPct, fb.crashPct],
                customdata: [fb.killed, fb.crashes],
                text: [
                  fb.deathPct >= 5 ? `${fb.deathPct.toFixed(1)}%` : "",
                  fb.crashPct >= 5 ? `${fb.crashPct.toFixed(1)}%` : "",
                ],
                textposition: "inside",
                insidetextanchor: "middle",
                textfont: {
                  color: isDimmed ? (theme === "dark" ? "#0f172a" : "#ffffff") : segTextColor,
                  size: 11.5,
                },
                marker: {
                  color: isDimmed ? colors.muted : colors.fatalityBand[fb.band],
                  line: { width: 1, color: theme === "dark" ? "#131c2e" : "#ffffff" },
                },
                hovertemplate: `%{y} · ${fb.label}: %{x:.1f}% (%{customdata:,})<extra></extra>`,
              } as Plotly.Data;
            })}
            layout={{
              barmode: "stack",
              legend: { orientation: "h", y: 1.18, yanchor: "bottom", x: 0, traceorder: "normal" },
              margin: { l: 110, r: 14, t: 38, b: 36 },
              xaxis: {
                title: { text: "Share (%)" },
                range: [0, 100],
                ticksuffix: "%",
              },
              yaxis: { type: "category", automargin: true },
            }}
          />
        </ChartCard>

        <ChartCard
          title={rankedTopTitle(rtReadableItems, "Reported fatal crashes by road type", "reports", n)}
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
              xaxis: { type: "category", showgrid: false },
              yaxis: { title: { text: "Crashes" } },
            }}
          />
        </ChartCard>
      </div>

      {/* Secondary row: Top 10 States + Others (replaces Treemap & duplicate Top 10 card) + Top Crash Types */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ChartCard
          title={stateShareTitle(crashRows)}
          finding={stateReportsFinding(crashRows, "top10")}
          source={src}
          years={yrs}
          recordCount={n}
          tag="Not road risk"
          hint="Click state"
          action={mapLink}
        >
          <PlotlyChart
            ariaLabel="Horizontal bar chart of top 10 states and UTs plus Others by reported fatal crashes"
            height={285}
            onBarClick={(lbl) => toggleFilter("state", lbl)}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: [...stateTop10.items].reverse().map((i) => i.label),
                x: [...stateTop10.items].reverse().map((i) => i.crashes),
                customdata: [...stateTop10.items].reverse().map((i) => i.killed),
                marker: {
                  color: [...stateTop10.items].reverse().map((i) => {
                    if (i.isOthers) return colors.muted;
                    if (filters.state && filters.state !== i.label) return colors.muted;
                    return colors.crashes;
                  }),
                },
                hovertemplate:
                  "<b>%{y}</b><br>Reported fatal crashes: %{x:,}<br>Killed: %{customdata:,}<extra></extra>",
              },
            ]}
            layout={{
              margin: { l: 132, r: 16, t: 8, b: 36 },
              xaxis: { title: { text: "Reported fatal crashes" }, rangemode: "tozero" },
              yaxis: { type: "category", automargin: true },
            }}
          />
        </ChartCard>

        <ChartCard
          title={rankedTopTitle(crashItems, "Reported fatal crashes by crash type", "crashes", n)}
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
            height={285}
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
              xaxis: { title: { text: "Crashes" }, rangemode: "tozero" },
              yaxis: { type: "category", automargin: true },
            }}
          />
        </ChartCard>
      </div>

      <ChartCard
        title={rankedTopTitle(wdItems, "Reported fatal crashes by day of week", "crashes", n)}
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
            xaxis: { showgrid: false },
            yaxis: { title: { text: "Crashes" }, rangemode: "tozero" },
          }}
        />
      </ChartCard>
    </div>
  );
}
