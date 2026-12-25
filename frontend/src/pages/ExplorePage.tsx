import { useEffect, useMemo, useState } from "react";
import { fetchCrashes, type CrashFeatureProperties, type PrimaryFilters } from "../api/client";
import { PlotlyChart } from "../charts/PlotlyChart";
import { ChartCard } from "../components/ChartCard";
import { useResolvedTheme } from "../components/ThemeSelect";
import { formatRoadType, getSemanticColors } from "../utils/display";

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
  { id: "vehicle_1", label: "Vehicle 1", type: "categorical" },
  { id: "crash_weekday", label: "Weekday (from crash date)", type: "categorical" },
  { id: "state", label: "State (reported)", type: "categorical" },
  { id: "killed", label: "Killed (count)", type: "numeric" },
  { id: "injured", label: "Injured (count)", type: "numeric" },
];

type ChartType = "bar" | "histogram" | "box" | "grouped_bar" | "heatmap" | "scatter";

function getSuitableCharts(x: VariableSpec, y: VariableSpec | null): Array<{ id: ChartType; label: string; why: string }> {
  if (!y) {
    return x.type === "categorical"
      ? [{ id: "bar", label: "Bar chart", why: "Best for comparing discrete category counts using aligned position." }]
      : [
          { id: "histogram", label: "Histogram", why: "Shows distribution shape and skew of a single numeric variable." },
          { id: "box", label: "Box plot", why: "Highlights median, spread, and extreme outliers compactly." },
        ];
  }
  if (x.type === "categorical" && y.type === "categorical") {
    return [
      { id: "grouped_bar", label: "Grouped bar chart", why: "Compares counts across two categorical variables on a shared baseline." },
      { id: "heatmap", label: "Contingency heatmap", why: "Reveals joint density patterns across many category combinations." },
    ];
  }
  if (x.type === "numeric" && y.type === "numeric") {
    return [{ id: "scatter", label: "Scatter plot", why: "Standard perceptual encoding for two quantitative variables." }];
  }
  return [
    { id: "box", label: "Box plot by category", why: "Compares numeric distribution, medians, and spread across groups." },
    { id: "bar", label: "Median bar chart", why: "Quickly compares typical numeric values per group (note: hides spread)." },
  ];
}

function displayValue(field: keyof CrashFeatureProperties, raw: unknown): string {
  if (raw === null || raw === undefined || raw === "") return "(missing)";
  const str = String(raw);
  return field === "road_type" ? formatRoadType(str) : str;
}

export function ExplorePage({ filters }: ExplorePageProps) {
  const [rows, setRows] = useState<CrashFeatureProperties[]>([]);
  const [meta, setMeta] = useState({ source: "", years: "", count: 0 });
  const [loading, setLoading] = useState(true);
  const [xId, setXId] = useState<string>("road_type");
  const [yId, setYId] = useState<string>("fatality_band");
  const [chartType, setChartType] = useState<ChartType>("grouped_bar");
  const theme = useResolvedTheme();
  const palette = getSemanticColors(theme).palette;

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
      const m = new Map<string, number>();
      for (const r of rows) {
        const k = displayValue(field, r[field]);
        m.set(k, (m.get(k) ?? 0) + 1);
      }
      return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map((e) => e[0]);
    };

    if (!ySpec) {
      if (chartType === "histogram") {
        const vals = rows.map((r) => Number(r[xSpec.id]));
        const max = Math.max(...vals);
        return {
          traces: [{ type: "histogram", x: vals, marker: { color: palette[0] } } as Plotly.Data],
          layout: { xaxis: { title: { text: xSpec.label } }, yaxis: { title: { text: "Crashes" } } },
          finding: `Distribution of ${xSpec.label} across ${rows.length.toLocaleString()} crashes (max = ${max}).`,
        };
      }
      if (chartType === "box") {
        const vals = rows.map((r) => Number(r[xSpec.id]));
        return {
          traces: [{ type: "box", y: vals, name: xSpec.label, marker: { color: palette[0] } } as Plotly.Data],
          layout: { yaxis: { title: { text: xSpec.label } } },
          finding: `Spread and outliers for ${xSpec.label} across ${rows.length.toLocaleString()} crashes.`,
        };
      }
      const cats = topCats(xSpec.id, 10);
      const counts = cats.map((c) => rows.filter((r) => displayValue(xSpec.id, r[xSpec.id]) === c).length);
      return {
        traces: [{ type: "bar", x: cats, y: counts, marker: { color: palette[0] } } as Plotly.Data],
        layout: { xaxis: { type: "category", title: { text: xSpec.label } }, yaxis: { title: { text: "Crashes" } } },
        finding: `Most frequent ${xSpec.label}: ${cats[0]} (${counts[0].toLocaleString()} crashes).`,
      };
    }

    if (xSpec.type === "categorical" && ySpec.type === "categorical") {
      const xs = topCats(xSpec.id, 8);
      const ys = topCats(ySpec.id, 6);
      if (chartType === "heatmap") {
        const z = ys.map((yv) =>
          xs.map((xv) => rows.filter((r) => displayValue(xSpec.id, r[xSpec.id]) === xv && displayValue(ySpec.id, r[ySpec.id]) === yv).length)
        );
        return {
          traces: [{ type: "heatmap", x: xs, y: ys, z, colorscale: "Viridis" } as Plotly.Data],
          layout: { xaxis: { type: "category", title: { text: xSpec.label } }, yaxis: { type: "category", title: { text: ySpec.label } } },
          finding: `Joint counts of ${xSpec.label} (top ${xs.length}) × ${ySpec.label} (top ${ys.length}).`,
        };
      }
      const traces: Plotly.Data[] = ys.map((yv, idx) => ({
        type: "bar",
        name: yv,
        x: xs,
        y: xs.map((xv) => rows.filter((r) => displayValue(xSpec.id, r[xSpec.id]) === xv && displayValue(ySpec.id, r[ySpec.id]) === yv).length),
        marker: { color: palette[idx % palette.length] },
      }));
      return {
        traces,
        layout: {
          barmode: "group",
          legend: { orientation: "h", y: 1.15 },
          xaxis: { type: "category", title: { text: xSpec.label } },
          yaxis: { title: { text: "Crashes" } },
        },
        finding: `Comparing ${ySpec.label} counts across ${xSpec.label} (top ${xs.length} categories).`,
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
          } as Plotly.Data,
        ],
        layout: { xaxis: { title: { text: xSpec.label } }, yaxis: { title: { text: ySpec.label } } },
        finding: `Scatter plot of ${xSpec.label} vs ${ySpec.label} (n = ${rows.length.toLocaleString()}; association only).`,
      };
    }

    // 1 categorical + 1 numeric
    const catSpec = xSpec.type === "categorical" ? xSpec : ySpec;
    const numSpec = xSpec.type === "numeric" ? xSpec : ySpec;
    const cats = topCats(catSpec.id, 8);
    if (chartType === "bar") {
      const medians = cats.map((c) => {
        const vals = rows.filter((r) => displayValue(catSpec.id, r[catSpec.id]) === c).map((r) => Number(r[numSpec.id])).sort((a, b) => a - b);
        const mid = Math.floor(vals.length / 2);
        return vals.length % 2 === 0 ? (vals[mid - 1] + vals[mid]) / 2 : vals[mid];
      });
      return {
        traces: [{ type: "bar", x: cats, y: medians, marker: { color: palette[1] } } as Plotly.Data],
        layout: { xaxis: { type: "category", title: { text: catSpec.label } }, yaxis: { title: { text: `Median ${numSpec.label}` } } },
        finding: `Median ${numSpec.label} across top ${cats.length} ${catSpec.label} groups.`,
      };
    }
    const traces: Plotly.Data[] = cats.map((c, idx) => ({
      type: "box",
      name: c,
      y: rows.filter((r) => displayValue(catSpec.id, r[catSpec.id]) === c).map((r) => Number(r[numSpec.id])),
      marker: { color: palette[idx % palette.length] },
    }));
    return {
      traces,
      layout: { showlegend: false, xaxis: { type: "category", title: { text: catSpec.label } }, yaxis: { title: { text: numSpec.label } } },
      finding: `Distribution of ${numSpec.label} across top ${cats.length} ${catSpec.label} categories.`,
    };
  }, [rows, xSpec, ySpec, chartType, palette]);

  const selectStyle = {
    backgroundColor: "var(--surface)",
    borderColor: "var(--border-color)",
    color: "var(--text-primary)",
  };

  return (
    <div className="space-y-4">
      <section className="rounded-lg border p-4" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: "var(--text-muted)" }}>Variable 1 (X / Primary)</span>
            <select value={xId} onChange={(e) => setXId(e.target.value)} className="rounded border px-2 py-1.5 text-sm" style={selectStyle}>
              {VARIABLES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: "var(--text-muted)" }}>Variable 2 (Optional)</span>
            <select value={yId} onChange={(e) => setYId(e.target.value)} className="rounded border px-2 py-1.5 text-sm" style={selectStyle}>
              <option value="">None (single variable)</option>
              {VARIABLES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: "var(--text-muted)" }}>Suitable chart type</span>
            <select value={chartType} onChange={(e) => setChartType(e.target.value as ChartType)} className="rounded border px-2 py-1.5 text-sm" style={selectStyle}>
              {suitable.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
        </div>
        <p className="mt-2 text-xs" style={{ color: "var(--text-muted)" }}>
          <strong>Why this chart is offered (CO1/CO4):</strong> {activeChartSpec.why} Unsuitable encodings (e.g., pie charts for many categories or line charts on unordered groups) are withheld.
        </p>
      </section>

      {loading ? (
        <section className="rounded-lg border p-8 text-center text-sm" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)", color: "var(--text-muted)" }}>
          Loading filtered primary records...
        </section>
      ) : (
        <ChartCard title={`${activeChartSpec.label}: ${xSpec.label}${ySpec ? ` × ${ySpec.label}` : ""}`} finding={finding} source={meta.source} years={meta.years} recordCount={meta.count}>
          <PlotlyChart ariaLabel="Custom exploratory visualization" height={340} data={traces} layout={layout} />
        </ChartCard>
      )}
    </div>
  );
}
