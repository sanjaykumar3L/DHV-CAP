import { useEffect, useMemo, useState } from "react";
import { fetchCrashes, type CrashFeatureProperties, type PrimaryFilters } from "../api/client";
import { PlotlyChart } from "../charts/PlotlyChart";
import { ChartCard } from "../components/ChartCard";
import { useResolvedTheme } from "../components/ThemeSelect";
import {
  formatFatalityBand,
  formatRoadType,
  formatVictimMode,
  getSemanticColors,
} from "../utils/display";
import { categoryShareTitle, groupSecondVarCategories, rankedTopTitle } from "../utils/findings";

interface ExplorePageProps {
  filters: PrimaryFilters;
}

type VarType = "categorical" | "numeric";
interface VariableSpec {
  id: keyof CrashFeatureProperties;
  label: string;
  type: VarType;
}

const VARIABLES: VariableSpec[] = [
  { id: "road_type", label: "Road type", type: "categorical" },
  { id: "fatality_band", label: "Fatality band (1, 2–3, 4+)", type: "categorical" },
  { id: "crash_type", label: "Crash type", type: "categorical" },
  { id: "vehicle_1", label: "Victim's mode / road user (incl. Pedestrians)", type: "categorical" },
  { id: "crash_weekday", label: "Weekday (from crash date)", type: "categorical" },
  { id: "state", label: "State (reported, not risk)", type: "categorical" },
  { id: "killed", label: "Killed (count)", type: "numeric" },
  { id: "injured", label: "Injured (count)", type: "numeric" },
];

type ChartType = "bar" | "histogram" | "box" | "stacked_pct" | "grouped_bar" | "heatmap" | "scatter";

const PRESETS: Array<{ label: string; x: string; y: string; chart: ChartType }> = [
  { label: "Road × Fatality", x: "road_type", y: "fatality_band", chart: "stacked_pct" },
  { label: "Mode × Killed", x: "vehicle_1", y: "killed", chart: "box" },
  { label: "Crash × Weekday", x: "crash_type", y: "crash_weekday", chart: "heatmap" },
  { label: "Killed vs Injured", x: "killed", y: "injured", chart: "scatter" },
];

function getSuitableCharts(x: VariableSpec, y: VariableSpec | null): Array<{ id: ChartType; label: string; why: string }> {
  if (!y) {
    return x.type === "categorical"
      ? [{ id: "bar", label: "Bar chart", why: "Best for discrete counts on a shared baseline." }]
      : [
          { id: "histogram", label: "Histogram", why: "Shows distribution shape and skew." },
          { id: "box", label: "Box plot", why: "Highlights median, spread, and outliers." },
        ];
  }
  if (x.type === "categorical" && y.type === "categorical") {
    return [
      { id: "stacked_pct", label: "100% stacked bar chart", why: "Compares composition (%) within each group regardless of sample size (n shown per group)." },
      { id: "grouped_bar", label: "Grouped bar chart (counts)", why: "Compares raw counts across two categories on a shared baseline." },
      { id: "heatmap", label: "Contingency heatmap", why: "Shows joint density across category pairs." },
    ];
  }
  if (x.type === "numeric" && y.type === "numeric") {
    return [{ id: "scatter", label: "Scatter plot", why: "Encodes two quantitative values with aligned position." }];
  }
  return [
    { id: "box", label: "Box plot by category", why: "Compares medians, spread, and outliers per group." },
    { id: "bar", label: "Median bar chart", why: "Quick group comparison (note: hides spread)." },
  ];
}

function displayValue(field: keyof CrashFeatureProperties, raw: unknown): string {
  if (raw === null || raw === undefined || raw === "") return "(missing)";
  const str = String(raw);
  if (field === "road_type") return formatRoadType(str);
  if (field === "fatality_band") return formatFatalityBand(str);
  if (field === "vehicle_1") return formatVictimMode(str);
  return str;
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

const BAND_ORDER = ["1 killed", "2–3 killed", "4+ killed"];

export function ExplorePage({ filters }: ExplorePageProps) {
  const [rows, setRows] = useState<CrashFeatureProperties[]>([]);
  const [meta, setMeta] = useState({ source: "", years: "", count: 0 });
  const [loading, setLoading] = useState(true);
  const [xId, setXId] = useState<string>("road_type");
  const [yId, setYId] = useState<string>("fatality_band");
  const [chartType, setChartType] = useState<ChartType>("stacked_pct");
  const theme = useResolvedTheme();
  const colors = getSemanticColors(theme);
  const palette = colors.palette;

  const bandColorForLabel = (label: string): string | null => {
    if (label === "1 killed") return colors.fatalityBand["1"];
    if (label === "2–3 killed") return colors.fatalityBand["2-3"];
    if (label === "4+ killed") return colors.fatalityBand["4+"];
    return null;
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchCrashes(filters, 3000)
      .then((res) => {
        if (!cancelled) {
          setRows(res.features.map((f) => f.properties));
          setMeta({ source: res.source, years: res.years, count: res.record_count });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filters]);

  const xSpec = VARIABLES.find((v) => v.id === xId) ?? VARIABLES[0];
  const ySpec = yId ? (VARIABLES.find((v) => v.id === yId) ?? null) : null;
  const suitable = useMemo(() => getSuitableCharts(xSpec, ySpec), [xSpec, ySpec]);

  useEffect(() => {
    if (!suitable.some((c) => c.id === chartType)) {
      setChartType(suitable[0].id);
    }
  }, [suitable, chartType]);

  const activeChartSpec = suitable.find((c) => c.id === chartType) ?? suitable[0];

  const { traces, layout, finding, chartTitle } = useMemo((): {
    traces: Plotly.Data[];
    layout: Partial<Plotly.Layout>;
    finding: string;
    chartTitle: string;
  } => {
    const neutralTitle = `${activeChartSpec.label}: ${xSpec.label}${ySpec ? ` × ${ySpec.label}` : ""}`;
    if (rows.length === 0) {
      return {
        traces: [] as Plotly.Data[],
        layout: {} as Partial<Plotly.Layout>,
        finding: "No records match the current filters.",
        chartTitle: neutralTitle,
      };
    }
    const countDistinctCats = (field: keyof CrashFeatureProperties) => {
      const m = new Map<string, number>();
      for (const r of rows) {
        const k = displayValue(field, r[field]);
        m.set(k, (m.get(k) ?? 0) + 1);
      }
      return m;
    };
    const topCats = (field: keyof CrashFeatureProperties, limit = 8) => {
      if (field === "fatality_band") {
        const present = new Set(rows.map((r) => displayValue(field, r[field])));
        return BAND_ORDER.filter((b) => present.has(b));
      }
      return [...countDistinctCats(field).entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map((e) => e[0]);
    };
    const omittedAxisNote = (
      field: keyof CrashFeatureProperties,
      shownCats: string[]
    ) => {
      const dist = countDistinctCats(field);
      const shownSet = new Set(shownCats);
      let omittedCats = 0;
      let omittedRecords = 0;
      for (const [k, v] of dist.entries()) {
        if (!shownSet.has(k)) {
          omittedCats += 1;
          omittedRecords += v;
        }
      }
      if (omittedCats <= 0) return "";
      const catWord = omittedCats === 1 ? "category" : "categories";
      const recWord = omittedRecords === 1 ? "record" : "records";
      return ` ${omittedCats} ${catWord} (${omittedRecords.toLocaleString()} ${recWord}) left off horizontal axis.`;
    };

    if (!ySpec) {
      if (chartType === "histogram") {
        const vals = rows.map((r) => Number(r[xSpec.id])).filter((v) => Number.isFinite(v));
        const med = computeMedian(vals);
        const max = Math.max(...vals);
        return {
          traces: [{ type: "histogram", x: vals, marker: { color: palette[0] } } as Plotly.Data],
          layout: { xaxis: { title: { text: xSpec.label }, showgrid: false }, yaxis: { title: { text: "Crashes" } } },
          finding: `Median ${med}, max ${max} across ${vals.length.toLocaleString()} fatal news reports (right-skewed counts).`,
          chartTitle: `${xSpec.label}: median ${med}, max ${max}`,
        };
      }
      if (chartType === "box") {
        const vals = rows.map((r) => Number(r[xSpec.id])).filter((v) => Number.isFinite(v));
        const med = computeMedian(vals);
        const max = Math.max(...vals);
        return {
          traces: [{ type: "box", y: vals, name: xSpec.label, marker: { color: palette[0] } } as Plotly.Data],
          layout: { xaxis: { showgrid: false }, yaxis: { title: { text: xSpec.label } } },
          finding: `Median ${med}, max ${max} across ${vals.length.toLocaleString()} fatal news reports (shows outliers).`,
          chartTitle: `${xSpec.label}: median ${med}, max ${max}`,
        };
      }
      const cats = topCats(xSpec.id, 10);
      const counts = cats.map((c) => rows.filter((r) => displayValue(xSpec.id, r[xSpec.id]) === c).length);
      const topPct = ((counts[0] / rows.length) * 100).toFixed(1);
      const barColors =
        xSpec.id === "fatality_band"
          ? cats.map((c) => bandColorForLabel(c) ?? palette[0])
          : palette[0];
      return {
        traces: [{ type: "bar", x: cats, y: counts, marker: { color: barColors } } as Plotly.Data],
        layout: { xaxis: { type: "category", title: { text: xSpec.label }, showgrid: false }, yaxis: { title: { text: "Crashes" } } },
        finding: `Top: ${cats[0]} (${counts[0].toLocaleString()}, ${topPct}% of view).${omittedAxisNote(xSpec.id, cats)} News reports only; not exposure-adjusted.`,
        chartTitle: rankedTopTitle(
          cats.map((label, i) => ({ label, count: counts[i] })),
          neutralTitle,
          "crashes",
          rows.length
        ),
      };
    }

    if (xSpec.type === "categorical" && ySpec.type === "categorical") {
      const xs = topCats(xSpec.id, 8);
      const xOmittedNote = omittedAxisNote(xSpec.id, xs);
      const remainderLabelByField: Partial<Record<keyof CrashFeatureProperties, string>> = {
        crash_type: "Remaining types",
        vehicle_1: "Remaining modes",
        state: "Remaining states",
        road_type: "Remaining roads",
        crash_weekday: "Remaining days",
      };
      const yGrouped =
        ySpec.id === "fatality_band"
          ? {
              labels: topCats(ySpec.id, 6),
              otherLabel: null as string | null,
              mapCategory: (val: string) => val,
            }
          : groupSecondVarCategories(
              rows.map((r) => displayValue(ySpec.id, r[ySpec.id])),
              6,
              remainderLabelByField[ySpec.id] ?? "Remaining categories"
            );
      const remainderMarker =
        theme === "dark"
          ? {
              color: "#334155",
              line: { width: 1.2, color: "#cbd5e1" },
              pattern: {
                shape: "/" as const,
                fgcolor: "#64748b",
                bgcolor: "#1e293b",
                size: 10,
                solidity: 0.18,
              },
            }
          : {
              color: "#e2e8f0",
              line: { width: 1.2, color: "#64748b" },
              pattern: {
                shape: "/" as const,
                fgcolor: "#94a3b8",
                bgcolor: "#f1f5f9",
                size: 10,
                solidity: 0.22,
              },
            };
      const ys = yGrouped.labels;
      const ysHeatmap = topCats(ySpec.id, 6);
      const groupTotals = xs.map((xv) => rows.filter((r) => displayValue(xSpec.id, r[xSpec.id]) === xv).length);
      const xLabelsWithN = xs.map((xv, i) => `${xv}<br>(n=${groupTotals[i].toLocaleString()})`);

      if (chartType === "heatmap") {
        const z = ysHeatmap.map((yv) =>
          xs.map((xv) => rows.filter((r) => displayValue(xSpec.id, r[xSpec.id]) === xv && displayValue(ySpec.id, r[ySpec.id]) === yv).length)
        );
        let peakCount = 0;
        let peakPairs: Array<{ x: string; y: string }> = [];
        ysHeatmap.forEach((yv, i) => {
          xs.forEach((xv, j) => {
            if (z[i][j] > peakCount) {
              peakCount = z[i][j];
              peakPairs = [{ x: xv, y: yv }];
            } else if (z[i][j] === peakCount && peakCount > 0) {
              peakPairs.push({ x: xv, y: yv });
            }
          });
        });
        return {
          traces: [
            {
              type: "heatmap",
              x: xs,
              y: ysHeatmap,
              z,
              colorscale: "Viridis",
              colorbar: { title: { text: "Crashes" } },
              hovertemplate: `${xSpec.label}: %{x}<br>${ySpec.label}: %{y}<br>Crashes: %{z:,}<extra></extra>`,
            } as Plotly.Data,
          ],
          layout: {
            xaxis: { type: "category", title: { text: xSpec.label } },
            yaxis: { type: "category", title: { text: ySpec.label } },
          },
          finding:
            peakPairs.length === 1
              ? `Top pair: ${peakPairs[0].x} × ${peakPairs[0].y} (${peakCount.toLocaleString()}).${xOmittedNote} Top ${xs.length}×${ysHeatmap.length} only; association, not causation.`
              : `Top ${xs.length}×${ysHeatmap.length} contingency counts.${xOmittedNote} Association, not causation.`,
          chartTitle:
            peakPairs.length === 1
              ? `${peakPairs[0].x} × ${peakPairs[0].y} leads (${peakCount.toLocaleString()} crashes)`
              : neutralTitle,
        };
      }

      if (chartType === "stacked_pct") {
        const targetLabel =
          ySpec.id === "fatality_band" && ys.includes("4+ killed")
            ? "4+ killed"
            : ys[0] ?? "";
        const targetCounts = xs.map(
          (xv) =>
            rows.filter(
              (r) =>
                displayValue(xSpec.id, r[xSpec.id]) === xv &&
                yGrouped.mapCategory(displayValue(ySpec.id, r[ySpec.id])) === targetLabel
            ).length
        );
        const traces: Plotly.Data[] = ys.map((yv, idx) => {
          const isOtherBucket = yGrouped.otherLabel !== null && yv === yGrouped.otherLabel;
          const rawCounts = xs.map(
            (xv) =>
              rows.filter(
                (r) =>
                  displayValue(xSpec.id, r[xSpec.id]) === xv &&
                  yGrouped.mapCategory(displayValue(ySpec.id, r[ySpec.id])) === yv
              ).length
          );
          const pcts = rawCounts.map((c, i) =>
            groupTotals[i] > 0 ? Number(((c / groupTotals[i]) * 100).toFixed(1)) : 0
          );
          const color =
            ySpec.id === "fatality_band"
              ? bandColorForLabel(yv) ?? palette[idx % palette.length]
              : palette[idx % palette.length];
          const segTextColor = isOtherBucket
            ? theme === "dark"
              ? "#f8fafc"
              : "#0f172a"
            : theme === "dark"
            ? "#0f172a"
            : ySpec.id === "fatality_band" && yv === "2–3 killed"
            ? "#0f172a"
            : "#ffffff";
          return {
            type: "bar",
            name: yv,
            x: xLabelsWithN,
            y: pcts,
            customdata: rawCounts,
            text: pcts.map((p) => (p >= 6 ? `${p.toFixed(1)}%` : "")),
            textposition: "inside",
            insidetextanchor: "middle",
            textfont: { color: segTextColor, size: 11.5 },
            marker: isOtherBucket
              ? remainderMarker
              : {
                  color,
                  line: { width: 1, color: theme === "dark" ? "#131c2e" : "#ffffff" },
                },
            hovertemplate: `%{x}<br>${yv}: %{y:.1f}% (%{customdata:,} crashes)<extra></extra>`,
          } as Plotly.Data;
        });

        const otherNote = yGrouped.otherLabel
          ? ` Remaining categories grouped into "${yGrouped.otherLabel}" so bars total 100%.`
          : "";

        return {
          traces,
          layout: {
            barmode: "stack",
            legend: { orientation: "h", y: 1.12, yanchor: "bottom", x: 0, traceorder: "normal" },
            xaxis: { type: "category", title: { text: `${xSpec.label} (with group n)` }, showgrid: false },
            yaxis: { title: { text: "Share of crashes (%)" }, range: [0, 100], ticksuffix: "%" },
            margin: { l: 56, r: 16, t: 44, b: 58 },
          },
          finding: `Composition (%) within each ${xSpec.label.toLowerCase()} group (total n shown under each bar).${xOmittedNote}${otherNote} News reports only; not exposure-adjusted or causal.`,
          chartTitle: categoryShareTitle(
            xs.map((label, i) => ({
              label,
              total: groupTotals[i],
              targetCount: targetCounts[i],
            })),
            targetLabel,
            neutralTitle
          ),
        };
      }

      const traces: Plotly.Data[] = ys.map((yv, idx) => {
        const isOtherBucket = yGrouped.otherLabel !== null && yv === yGrouped.otherLabel;
        return {
          type: "bar",
          name: yv,
          x: xLabelsWithN,
          y: xs.map(
            (xv) =>
              rows.filter(
                (r) =>
                  displayValue(xSpec.id, r[xSpec.id]) === xv &&
                  yGrouped.mapCategory(displayValue(ySpec.id, r[ySpec.id])) === yv
              ).length
          ),
          marker: isOtherBucket
            ? remainderMarker
            : {
                color:
                  ySpec.id === "fatality_band"
                    ? bandColorForLabel(yv) ?? palette[idx % palette.length]
                    : palette[idx % palette.length],
              },
          hovertemplate: `%{x} · ${yv}: %{y:,} crashes<extra></extra>`,
        };
      });
      const otherNoteCounts = yGrouped.otherLabel
        ? ` Remaining categories grouped into "${yGrouped.otherLabel}".`
        : "";
      return {
        traces,
        layout: {
          barmode: "group",
          legend: { orientation: "h", y: 1.12, yanchor: "bottom", x: 0, traceorder: "normal" },
          xaxis: { type: "category", title: { text: `${xSpec.label} (with group n)` }, showgrid: false },
          yaxis: { title: { text: "Crashes" } },
          margin: { l: 56, r: 16, t: 44, b: 58 },
        },
        finding: `Joint counts across top ${xs.length} ${xSpec.label.toLowerCase()} groups (n = ${rows.length.toLocaleString()}).${xOmittedNote}${otherNoteCounts} Descriptive, not causal.`,
        chartTitle: rankedTopTitle(
          xs.map((label, i) => ({ label, count: groupTotals[i] })),
          neutralTitle,
          "crashes",
          rows.length
        ),
      };
    }

    if (xSpec.type === "numeric" && ySpec.type === "numeric") {
      return {
        traces: [
          {
            type: "scatter",
            mode: "markers",
            x: rows.map((r) => Number(r[xSpec.id])),
            y: rows.map((r) => Number(r[ySpec.id])),
            marker: { color: palette[0], opacity: 0.45, size: 6 },
            hovertemplate: `${xSpec.label}: %{x}<br>${ySpec.label}: %{y}<extra></extra>`,
          } as Plotly.Data,
        ],
        layout: { xaxis: { title: { text: xSpec.label } }, yaxis: { title: { text: ySpec.label } } },
        finding: `n = ${rows.length.toLocaleString()} crashes (overlapping integer points share coordinates; association only).`,
        chartTitle: `${xSpec.label} vs ${ySpec.label} (n = ${rows.length.toLocaleString()})`,
      };
    }

    const catSpec = xSpec.type === "categorical" ? xSpec : ySpec;
    const numSpec = xSpec.type === "numeric" ? xSpec : ySpec;
    const cats = topCats(catSpec.id, 8);
    if (chartType === "bar") {
      const medians = cats.map((c) => {
        const vals = rows.filter((r) => displayValue(catSpec.id, r[catSpec.id]) === c).map((r) => Number(r[numSpec.id]));
        return computeMedian(vals);
      });
      const maxMed = Math.max(...medians);
      const uniqueMax = medians.filter((m) => m === maxMed).length === 1;
      const highIdx = medians.indexOf(maxMed);
      const barColors =
        catSpec.id === "fatality_band"
          ? cats.map((c) => bandColorForLabel(c) ?? palette[1])
          : palette[1];
      return {
        traces: [{ type: "bar", x: cats, y: medians, marker: { color: barColors } } as Plotly.Data],
        layout: { xaxis: { type: "category", title: { text: catSpec.label }, showgrid: false }, yaxis: { title: { text: `Median ${numSpec.label}` } } },
        finding: uniqueMax
          ? `Highest median: ${cats[highIdx]} (${medians[highIdx]}). Medians hide spread and outliers.`
          : `Group medians across top ${cats.length} categories. Medians hide spread and outliers.`,
        chartTitle: uniqueMax
          ? `${cats[highIdx]} has the highest median ${numSpec.label.toLowerCase()} (${medians[highIdx]})`
          : neutralTitle,
      };
    }
    const traces: Plotly.Data[] = cats.map((c, idx) => ({
      type: "box",
      name: c,
      y: rows.filter((r) => displayValue(catSpec.id, r[catSpec.id]) === c).map((r) => Number(r[numSpec.id])),
      marker: {
        color:
          catSpec.id === "fatality_band"
            ? bandColorForLabel(c) ?? palette[idx % palette.length]
            : palette[idx % palette.length],
      },
    }));
    return {
      traces,
      layout: { showlegend: false, xaxis: { type: "category", title: { text: catSpec.label }, showgrid: false }, yaxis: { title: { text: numSpec.label } } },
      finding: `Distribution across top ${cats.length} groups (n = ${rows.length.toLocaleString()}); fatal news reports only.`,
      chartTitle: neutralTitle,
    };
  }, [rows, xSpec, ySpec, chartType, palette, colors, activeChartSpec.label, theme]);

  const selectStyle = {
    backgroundColor: "var(--surface-subtle)",
    borderColor: "var(--border-color)",
    color: "var(--text-primary)",
  };

  const showShareToggle =
    ySpec !== null &&
    xSpec.type === "categorical" &&
    ySpec.type === "categorical" &&
    (chartType === "stacked_pct" || chartType === "grouped_bar");

  return (
    <div className="space-y-3.5">
      <section className="analytics-card p-3.5">
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <span className="me-1 text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
            Quick views:
          </span>
          {PRESETS.map((p) => {
            const active =
              xId === p.x &&
              yId === p.y &&
              (chartType === p.chart ||
                (p.chart === "stacked_pct" && chartType === "grouped_bar"));
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setXId(p.x);
                  setYId(p.y);
                  setChartType(p.chart);
                }}
                className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors"
                style={{
                  borderColor: active ? "var(--accent)" : "var(--border-color)",
                  backgroundColor: active ? "var(--accent-soft)" : "var(--surface-subtle)",
                  color: active ? "var(--accent)" : "var(--text-primary)",
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-[11px] font-medium">
            <span style={{ color: "var(--text-muted)" }}>Variable 1 (X / Primary)</span>
            <select value={xId} onChange={(e) => setXId(e.target.value)} className="h-9 rounded-lg border px-2.5 text-xs font-medium" style={selectStyle}>
              {VARIABLES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-medium">
            <span style={{ color: "var(--text-muted)" }}>Variable 2 (Optional)</span>
            <select value={yId} onChange={(e) => setYId(e.target.value)} className="h-9 rounded-lg border px-2.5 text-xs font-medium" style={selectStyle}>
              <option value="">None (single variable)</option>
              {VARIABLES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-medium">
            <span style={{ color: "var(--text-muted)" }}>Suitable chart type</span>
            <select value={chartType} onChange={(e) => setChartType(e.target.value as ChartType)} className="h-9 rounded-lg border px-2.5 text-xs font-medium" style={selectStyle}>
              {suitable.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
        </div>
        <p className="mt-2.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
          <strong style={{ color: "var(--text-primary)" }}>Encoding note:</strong> {activeChartSpec.why}
        </p>
      </section>

      {loading ? (
        <section className="analytics-card p-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
          Loading filtered primary records…
        </section>
      ) : (
        <ChartCard
          title={chartTitle}
          finding={finding}
          source={meta.source}
          years={meta.years}
          recordCount={meta.count}
          tag={chartType === "stacked_pct" ? "100% share" : "Interactive"}
          action={
            showShareToggle ? (
              <div
                className="inline-flex overflow-hidden rounded-lg border text-[11px]"
                style={{ borderColor: "var(--border-color)", backgroundColor: "var(--surface-subtle)" }}
                role="group"
                aria-label="Chart metric mode"
              >
                <button
                  type="button"
                  onClick={() => setChartType("stacked_pct")}
                  aria-pressed={chartType === "stacked_pct"}
                  className="px-2.5 py-1 font-medium transition-colors"
                  style={{
                    backgroundColor: chartType === "stacked_pct" ? "var(--accent-soft)" : "transparent",
                    color: chartType === "stacked_pct" ? "var(--accent)" : "var(--text-primary)",
                  }}
                >
                  Share (%)
                </button>
                <button
                  type="button"
                  onClick={() => setChartType("grouped_bar")}
                  aria-pressed={chartType === "grouped_bar"}
                  className="px-2.5 py-1 font-medium transition-colors"
                  style={{
                    backgroundColor: chartType === "grouped_bar" ? "var(--accent-soft)" : "transparent",
                    color: chartType === "grouped_bar" ? "var(--accent)" : "var(--text-primary)",
                  }}
                >
                  Counts
                </button>
              </div>
            ) : undefined
          }
        >
          <PlotlyChart ariaLabel="Custom exploratory visualization" height={370} data={traces} layout={layout} />
        </ChartCard>
      )}
    </div>
  );
}
