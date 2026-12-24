import { useEffect, useState } from "react";
import {
  fetchDistributions,
  fetchSummary,
  type DistributionsResponse,
  type PrimaryFilters,
  type SummaryResponse,
} from "../api/client";
import { PlotlyChart } from "../charts/PlotlyChart";
import { ChartCard } from "../components/ChartCard";
import { useResolvedTheme } from "../components/ThemeSelect";
import {
  fatalityBandFinding,
  topCategoryFinding,
  weekdayFinding,
} from "../utils/findings";

interface OverviewPageProps {
  filters: PrimaryFilters;
  onUpdateFilters: (next: PrimaryFilters) => void;
  onResetFilters: () => void;
}

export function OverviewPage({
  filters,
  onUpdateFilters,
  onResetFilters,
}: OverviewPageProps) {
  const [summaryData, setSummaryData] = useState<SummaryResponse | null>(null);
  const [distData, setDistData] = useState<DistributionsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const theme = useResolvedTheme();

  // Colour-blind-safe Okabe-Ito palette adapted for light/dark contrast.
  const barBlue = theme === "dark" ? "#56b4e9" : "#0072b2";
  const barTeal = theme === "dark" ? "#22c5a6" : "#009e73";
  const barOrange = theme === "dark" ? "#e69f00" : "#d55e00";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([fetchSummary(filters), fetchDistributions(filters)])
      .then(([sumRes, distRes]) => {
        if (!cancelled) {
          setSummaryData(sumRes);
          setDistData(distRes);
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
  }, [filters]);

  if (loading) {
    return (
      <section
        aria-live="polite"
        className="rounded-lg border p-8 text-center text-sm"
        style={{
          backgroundColor: "var(--surface-card)",
          borderColor: "var(--border-color)",
          color: "var(--text-muted)",
        }}
      >
        Loading overview metrics and charts...
      </section>
    );
  }

  if (error) {
    return (
      <section
        role="alert"
        className="rounded-lg border p-6"
        style={{
          backgroundColor: "var(--surface-card)",
          borderColor: "var(--status-warn)",
        }}
      >
        <h3 className="text-sm font-semibold" style={{ color: "var(--status-warn)" }}>
          Unable to load Overview data
        </h3>
        <p className="mt-1 text-sm">{error}</p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-3 rounded border px-3 py-1.5 text-xs font-medium"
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

  // Empty-result state (no crash!)
  if (n === 0) {
    return (
      <section
        className="rounded-lg border p-8 text-center"
        style={{
          backgroundColor: "var(--surface-card)",
          borderColor: "var(--border-color)",
        }}
      >
        <h3 className="text-base font-semibold">No matching crashes</h3>
        <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
          0 records match the current filters in {src} ({yrs}).
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-4 rounded border px-3 py-1.5 text-sm font-medium"
          style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
        >
          Reset filters
        </button>
      </section>
    );
  }

  const fbItems = d.fatality_band ?? [];
  const rtItems = d.road_type ?? [];
  const stateItems = (d.state_top15 ?? []).slice(0, 10);
  const crashItems = (d.crash_type ?? []).slice(0, 8);
  const wdItems = d.crash_weekday ?? [];

  const toggleFilter = (key: "state" | "road_type" | "fatality_band", label: string) => {
    const nextVal = filters[key] === label ? "" : label;
    onUpdateFilters({ ...filters, [key]: nextVal });
  };

  return (
    <div className="space-y-5">
      {/* Explicit dataset provenance banner */}
      <section
        aria-label="Dataset provenance"
        className="rounded-lg border px-4 py-3 text-xs leading-relaxed"
        style={{
          backgroundColor: "var(--surface-card)",
          borderColor: "var(--border-color)",
        }}
      >
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          <span>
            <strong>Source:</strong> {src}
          </span>
          <span>
            <strong>Years:</strong> {yrs}
          </span>
          <span>
            <strong>Records shown:</strong> {n.toLocaleString()}
          </span>
        </div>
        <p className="mt-1" style={{ color: "var(--text-muted)" }}>
          Fatal crashes only, shaped by media coverage. Missing parameters (time of day, junction type, lighting, weather) are reported as <em>not available</em>. Associations do not imply causation.
        </p>
      </section>

      {/* Headline KPI cards */}
      <section aria-label="Headline figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div
          className="rounded-lg border p-4"
          style={{
            backgroundColor: "var(--surface-card)",
            borderColor: "var(--border-color)",
          }}
        >
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>Reported fatal crashes</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{s.crashes.toLocaleString()}</p>
        </div>
        <div
          className="rounded-lg border p-4"
          style={{
            backgroundColor: "var(--surface-card)",
            borderColor: "var(--border-color)",
          }}
        >
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>Total killed</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{s.total_killed.toLocaleString()}</p>
        </div>
        <div
          className="rounded-lg border p-4"
          style={{
            backgroundColor: "var(--surface-card)",
            borderColor: "var(--border-color)",
          }}
        >
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>Total injured</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{s.total_injured.toLocaleString()}</p>
        </div>
        <div
          className="rounded-lg border p-4"
          style={{
            backgroundColor: "var(--surface-card)",
            borderColor: "var(--border-color)",
          }}
        >
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>Median killed / crash</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">
            {s.median_killed_per_crash ?? "n/a"}
          </p>
          <p className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
            Mean {s.mean_killed_per_crash ?? "n/a"} &middot; Max {s.max_killed_single_crash ?? "n/a"}
          </p>
        </div>
      </section>

      {/* Flag counts visible in current view */}
      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
        Flags in current view: <strong>{s.flagged_2021_in_view}</strong> dated 2021 &middot;{" "}
        <strong>{s.possible_duplicates_in_view}</strong> possible duplicate rows &middot;{" "}
        <strong>{s.proxy_locations_in_view}</strong> hospital/police proxy locations &middot;{" "}
        <strong>{s.state_mismatches_in_view}</strong> spatial state mismatches (original state unchanged).
      </p>

      {/* Primary Overview Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="Fatality Band (Not Severity Class)"
          finding={fatalityBandFinding(fbItems)}
          source={src}
          years={yrs}
          recordCount={n}
          hint="Click a bar to filter"
        >
          <PlotlyChart
            ariaLabel="Bar chart of fatal crashes by fatality band"
            onBarClick={(lbl) => toggleFilter("fatality_band", lbl)}
            data={[
              {
                type: "bar",
                x: fbItems.map((i) => i.label),
                y: fbItems.map((i) => i.count),
                marker: {
                  color: fbItems.map((i) =>
                    filters.fatality_band && filters.fatality_band !== i.label
                      ? "#94a3b8"
                      : barOrange
                  ),
                },
                hovertemplate: "%{x} killed: %{y:,} crashes<extra></extra>",
              },
            ]}
            layout={{
              xaxis: {
                title: { text: "Persons killed per crash (magnitude)" },
                type: "category",
                categoryorder: "array",
                categoryarray: ["1", "2-3", "4+"],
              },
              yaxis: { title: { text: "Crashes" } },
            }}
          />
        </ChartCard>

        <ChartCard
          title="Road Type"
          finding={topCategoryFinding(rtItems, "road type")}
          source={src}
          years={yrs}
          recordCount={n}
          hint="Click a bar to filter"
        >
          <PlotlyChart
            ariaLabel="Bar chart of fatal crashes by road type"
            onBarClick={(lbl) => toggleFilter("road_type", lbl)}
            data={[
              {
                type: "bar",
                x: rtItems.map((i) => i.label),
                y: rtItems.map((i) => i.count),
                marker: {
                  color: rtItems.map((i) =>
                    filters.road_type && filters.road_type !== i.label
                      ? "#94a3b8"
                      : barBlue
                  ),
                },
                hovertemplate: "%{x}: %{y:,} crashes<extra></extra>",
              },
            ]}
            layout={{
              xaxis: { title: { text: "NH / SH / OR" } },
              yaxis: { title: { text: "Crashes" } },
            }}
          />
        </ChartCard>

        <ChartCard
          title="Top States (Reported Fatal Crashes)"
          finding={topCategoryFinding(stateItems, "state")}
          source={src}
          years={yrs}
          recordCount={n}
          hint="Click a bar to filter"
        >
          <PlotlyChart
            ariaLabel="Horizontal bar chart of top states by reported fatal crashes"
            height={280}
            onBarClick={(lbl) => toggleFilter("state", lbl)}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: [...stateItems].reverse().map((i) => i.label),
                x: [...stateItems].reverse().map((i) => i.count),
                marker: { color: barBlue },
                hovertemplate: "%{y}: %{x:,} crashes<extra></extra>",
              },
            ]}
            layout={{
              margin: { l: 120, r: 16, t: 12, b: 40 },
              xaxis: { title: { text: "Crashes" } },
            }}
          />
        </ChartCard>

        <ChartCard
          title="Top Crash Types"
          finding={topCategoryFinding(crashItems, "crash type")}
          source={src}
          years={yrs}
          recordCount={n}
        >
          <PlotlyChart
            ariaLabel="Horizontal bar chart of top crash types"
            height={280}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: [...crashItems].reverse().map((i) => i.label),
                x: [...crashItems].reverse().map((i) => i.count),
                marker: { color: barTeal },
                hovertemplate: "%{y}: %{x:,} crashes<extra></extra>",
              },
            ]}
            layout={{
              margin: { l: 140, r: 16, t: 12, b: 40 },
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
      >
        <PlotlyChart
          ariaLabel="Bar chart of reported fatal crashes by weekday"
          height={240}
          data={[
            {
              type: "bar",
              x: wdItems.map((i) => i.label),
              y: wdItems.map((i) => i.count),
              marker: { color: barBlue },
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
