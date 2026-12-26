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

type ChartType = "bar" | "histogram" | "box" | "grouped_bar" | "heatmap" | "scatter";

const PRESETS: Array<{ label: string; x: string; y: string; chart: ChartType }> = [
  { label: "Road × Fatality", x: "road_type", y: "fatality_band", chart: "grouped_bar" },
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
      { id: "grouped_bar", label: "Grouped bar chart", why: "Compares counts across two categories on a shared baseline." },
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
  const [chartType, setChartType] = useState<ChartType>("grouped_bar");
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

  const { traces, layout, finding } = useMemo((): {
    traces: Plotly.Data[];
    layout: Partial<Plotly.Layout>;
    finding: string;
  } => {
    if (rows.length === 0) {
      return { traces: [] as Plotly.Data[], layout: {} as Partial<Plotly.Layout>, finding: "No records match the current filters." };
    }
    const topCats = (field: keyof CrashFeatureProperties, limit = 8) => {
      if (field === "fatality_band") {
        const present = new Set(rows.map((r) => displayValue(field, r[field])));
        return BAND_ORDER.filter((b) => present.has(b));
      }
      const m = new Map<string, number>();
      for (const r of rows) {
        const k = displayValue(field, r[field]);
        m.set(k, (m.get(k) ?? 0) + 1);
      }
      return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map((e) => e[0]);
    };

    if (!ySpec) {
      if (chartType === "histogram") {
        const vals = rows.map((r) => Number(r[xSpec.id])).filter((v) => Number.isFinite(v));
        const med = computeMedian(vals);
        const max = Math.max(...vals);
        return {
          traces: [{ type: "histogram", x: vals, marker: { color: palette[0] } } as Plotly.Data],
          layout: { xaxis: { title: { text: xSpec.label } }, yaxis: { title: { text: "Crashes" } } },
          finding: `Median ${med}, max ${max} across ${vals.length.toLocaleString()} fatal news reports (right-skewed counts).`,
        };
      }
      if (chartType === "box") {
        const vals = rows.map((r) => Number(r[xSpec.id])).filter((v) => Number.isFinite(v));
        const med = computeMedian(vals);
        const max = Math.max(...vals);
        return {
          traces: [{ type: "box", y: vals, name: xSpec.label, marker: { color: palette[0] } } as Plotly.Data],
          layout: { yaxis: { title: { text: xSpec.label } } },
          finding: `Median ${med}, max ${max} across ${vals.length.toLocaleString()} fatal news reports (shows outliers).`,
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
        layout: { xaxis: { type: "category", title: { text: xSpec.label } }, yaxis: { title: { text: "Crashes" } } },
        finding: `Top: ${cats[0]} (${counts[0].toLocaleString()}, ${topPct}% of view). News reports only; not exposure-adjusted.`,
      };
    }

    if (xSpec.type === "categorical" && ySpec.type === "categorical") {
      const xs = topCats(xSpec.id, 8);
      const ys = topCats(ySpec.id, 6);
      if (chartType === "heatmap") {
        const z = ys.map((yv) =>
          xs.map((xv) => rows.filter((r) => displayValue(xSpec.id, r[xSpec.id]) === xv && displayValue(ySpec.id, r[ySpec.id]) === yv).length)
        );
        let peak = { x: "", y: "", count: 0 };
        ys.forEach((yv, i) => {
          xs.forEach((xv, j) => {
            if (z[i][j] > peak.count) peak = { x: xv, y: yv, count: z[i][j] };
          });
        });
        return {
          traces: [
            {
              type: "heatmap",
              x: xs,
              y: ys,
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
          finding: `Top pair: ${peak.x} × ${peak.y} (${peak.count.toLocaleString()}). Top ${xs.length}×${ys.length} only; association, not causation.`,
        };
      }
      const traces: Plotly.Data[] = ys.map((yv, idx) => ({
        type: "bar",
        name: yv,
        x: xs,
        y: xs.map((xv) => rows.filter((r) => displayValue(xSpec.id, r[xSpec.id]) === xv && displayValue(ySpec.id, r[ySpec.id]) === yv).length),
        marker: {
          color:
            ySpec.id === "fatality_band"
              ? bandColorForLabel(yv) ?? palette[idx % palette.length]
              : palette[idx % palette.length],
        },
        hovertemplate: `%{x} · ${yv}: %{y:,} crashes<extra></extra>`,
      }));
      return {
        traces,
        layout: {
          barmode: "group",
          legend: { orientation: "h", y: 1.15 },
          xaxis: { type: "category", title: { text: xSpec.label } },
          yaxis: { title: { text: "Crashes" } },
        },
        finding: `Joint counts across top ${xs.length} ${xSpec.label.toLowerCase()} groups (n = ${rows.length.toLocaleString()}); descriptive, not causal.`,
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
      const highIdx = medians.indexOf(Math.max(...medians));
      const barColors =
        catSpec.id === "fatality_band"
          ? cats.map((c) => bandColorForLabel(c) ?? palette[1])
          : palette[1];
      return {
        traces: [{ type: "bar", x: cats, y: medians, marker: { color: barColors } } as Plotly.Data],
        layout: { xaxis: { type: "category", title: { text: catSpec.label } }, yaxis: { title: { text: `Median ${numSpec.label}` } } },
        finding: `Highest median: ${cats[highIdx]} (${medians[highIdx]}). Medians hide spread and outliers.`,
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
      layout: { showlegend: false, xaxis: { type: "category", title: { text: catSpec.label } }, yaxis: { title: { text: numSpec.label } } },
      finding: `Distribution across top ${cats.length} groups (n = ${rows.length.toLocaleString()}); fatal news reports only.`,
    };
  }, [rows, xSpec, ySpec, chartType, palette, colors]);

  const selectStyle = {
    backgroundColor: "var(--surface-subtle)",
    borderColor: "var(--border-color)",
    color: "var(--text-primary)",
  };

  return (
    <div className="space-y-3.5">
      <section className="analytics-card p-3.5">
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <span className="me-1 text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
            Quick views:
          </span>
          {PRESETS.map((p) => {
            const active = xId === p.x && yId === p.y && chartType === p.chart;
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
          title={`${activeChartSpec.label}: ${xSpec.label}${ySpec ? ` × ${ySpec.label}` : ""}`}
          finding={finding}
          source={meta.source}
          years={meta.years}
          recordCount={meta.count}
          tag="Interactive"
        >
          <PlotlyChart ariaLabel="Custom exploratory visualization" height={370} data={traces} layout={layout} />
        </ChartCard>
      )}
    </div>
  );
}
