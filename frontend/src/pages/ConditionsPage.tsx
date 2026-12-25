import { useEffect, useMemo, useState } from "react";
import {
  fetchAssociations,
  fetchCrashes,
  fetchDistributions,
  type AssociationsResponse,
  type CrashFeatureProperties,
  type DistributionsResponse,
  type PrimaryFilters,
} from "../api/client";
import { PlotlyChart } from "../charts/PlotlyChart";
import { ChartCard } from "../components/ChartCard";
import { useResolvedTheme } from "../components/ThemeSelect";
import {
  formatFatalityBand,
  formatRoadType,
  formatStrikingObject,
  getSemanticColors,
} from "../utils/display";
import { topCategoryFinding } from "../utils/findings";

interface ConditionsPageProps {
  filters: PrimaryFilters;
}

const MISSING_PARAMS = [
  { param: "Road type (National highway, State highway, Other roads)", status: "Available in primary data" },
  { param: "Vehicle category (Vehicle 1 & 2)", status: "Available in primary data" },
  { param: "Crash type", status: "Available in primary data" },
  { param: "Time of day", status: "Not available in primary (use 2001–2014 bands on Time page)" },
  { param: "Junction type", status: "Not available" },
  { param: "Lighting condition", status: "Not available" },
  { param: "Weather", status: "Not recorded (no bulk weather fetch run)" },
  { param: "Severity class", status: "Not available (every crash is fatal; use fatality band)" },
];

export function ConditionsPage({ filters }: ConditionsPageProps) {
  const [dist, setDist] = useState<DistributionsResponse | null>(null);
  const [assoc, setAssoc] = useState<AssociationsResponse | null>(null);
  const [rows, setRows] = useState<CrashFeatureProperties[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const theme = useResolvedTheme();
  const colors = getSemanticColors(theme);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      fetchDistributions(filters),
      fetchAssociations(),
      fetchCrashes(filters, 3000),
    ])
      .then(([dRes, aRes, cRes]) => {
        if (!cancelled) {
          setDist(dRes);
          setAssoc(aRes);
          setRows(cRes.features.map((f) => f.properties));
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

  // Vehicle 1 vs Vehicle/Object 2 heatmap (top 8 x top 8; "Nil" displayed as "No other vehicle/object").
  const vehicleHeatmap = useMemo(() => {
    const v1Counts = new Map<string, number>();
    const v2Counts = new Map<string, number>();
    for (const r of rows) {
      const k1 = r.vehicle_1 || "Unknown";
      const k2 = formatStrikingObject(r.vehicle_object_2 || "Unknown");
      v1Counts.set(k1, (v1Counts.get(k1) ?? 0) + 1);
      v2Counts.set(k2, (v2Counts.get(k2) ?? 0) + 1);
    }
    const topV1 = [...v1Counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k);
    const topV2 = [...v2Counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k);
    const z = topV1.map((x1) =>
      topV2.map((x2) =>
        rows.filter(
          (r) =>
            (r.vehicle_1 || "Unknown") === x1 &&
            formatStrikingObject(r.vehicle_object_2 || "Unknown") === x2
        ).length
      )
    );

    let peakPair = { v1: "", v2: "", count: 0 };
    topV1.forEach((x1, i) => {
      topV2.forEach((x2, j) => {
        if (z[i][j] > peakPair.count) {
          peakPair = { v1: x1, v2: x2, count: z[i][j] };
        }
      });
    });

    return { topV1, topV2, z, peakPair };
  }, [rows]);

  // 100% stacked fatality-band shares for Million-plus cities vs All other places.
  const cityStacked = useMemo(() => {
    const groups = [
      { key: true, label: "Million-plus cities" },
      { key: false, label: "All other places" },
    ];
    const bands: Array<"1" | "2-3" | "4+"> = ["1", "2-3", "4+"];
    const totals = groups.map((g) => rows.filter((r) => r.is_million_plus_city === g.key).length);

    const series = bands.map((band) => {
      const counts = groups.map(
        (g) =>
          rows.filter((r) => r.is_million_plus_city === g.key && r.fatality_band === band).length
      );
      const pcts = counts.map((c, idx) => (totals[idx] > 0 ? Number(((c / totals[idx]) * 100).toFixed(1)) : 0));
      return { band, counts, pcts };
    });

    const metro1Pct = series[0]?.pcts[0] ?? 0;
    const other1Pct = series[0]?.pcts[1] ?? 0;
    const finding =
      totals[0] === 0 && totals[1] === 0
        ? "No matching records in current view."
        : `1-killed share: ${metro1Pct}% in million-plus cities (n=${totals[0].toLocaleString()}) vs ${other1Pct}% elsewhere (n=${totals[1].toLocaleString()}); reporting bias is a possible explanation.`;

    return { labels: groups.map((g) => g.label), totals, series, finding };
  }, [rows]);

  // Road type -> Crash type -> Fatality band Sankey (includes "Other crash types" so all rows are kept).
  const sankeyData = useMemo(() => {
    if (rows.length === 0) return null;

    const roadOrder: Array<"NH" | "SH" | "OR"> = ["NH", "SH", "OR"];
    const bandOrder: Array<"1" | "2-3" | "4+"> = ["1", "2-3", "4+"];

    const ctCounts = new Map<string, number>();
    for (const r of rows) {
      const ct = r.crash_type || "Unknown";
      ctCounts.set(ct, (ctCounts.get(ct) ?? 0) + 1);
    }
    const topCt = new Set(
      [...ctCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k)
    );
    const ctNodes = [...topCt];
    const hasOtherCt = rows.some((r) => !topCt.has(r.crash_type || "Unknown"));
    if (hasOtherCt) ctNodes.push("Other crash types");

    const roadNodes = roadOrder.map((c) => formatRoadType(c));
    const bandNodes = bandOrder.map((b) => formatFatalityBand(b));
    const labels = [...roadNodes, ...ctNodes, ...bandNodes];

    const nodeColors = [
      ...roadOrder.map((c) => colors.road[c]),
      ...ctNodes.map(() => colors.secondary),
      ...bandOrder.map((b) => colors.fatalityBand[b]),
    ];

    const roadIdx = (code: string) => roadOrder.indexOf(code as "NH" | "SH" | "OR");
    const ctIdx = (ct: string) =>
      roadNodes.length + (topCt.has(ct) ? ctNodes.indexOf(ct) : ctNodes.indexOf("Other crash types"));
    const bandIdx = (b: string) =>
      roadNodes.length + ctNodes.length + bandOrder.indexOf(b as "1" | "2-3" | "4+");

    const linkMap = new Map<string, number>();
    const addLink = (s: number, t: number) => {
      if (s < 0 || t < 0) return;
      const key = `${s}->${t}`;
      linkMap.set(key, (linkMap.get(key) ?? 0) + 1);
    };

    for (const r of rows) {
      const rI = roadIdx(r.road_type);
      const cI = ctIdx(r.crash_type || "Unknown");
      const bI = bandIdx(r.fatality_band);
      addLink(rI, cI);
      addLink(cI, bI);
    }

    const source: number[] = [];
    const target: number[] = [];
    const value: number[] = [];
    const linkColor: string[] = [];

    for (const [k, v] of linkMap.entries()) {
      const [sStr, tStr] = k.split("->");
      const sI = Number(sStr);
      const tI = Number(tStr);
      source.push(sI);
      target.push(tI);
      value.push(v);
      linkColor.push(
        theme === "dark" ? "rgba(148, 163, 184, 0.28)" : "rgba(100, 116, 139, 0.25)"
      );
    }

    return { labels, nodeColors, source, target, value, linkColor };
  }, [rows, colors, theme]);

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
  const v2 = (d.vehicle_object_2_top12 ?? [])
    .slice(0, 8)
    .map((i) => ({ ...i, label: formatStrikingObject(i.label) }));
  const gender = d.gender ?? [];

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
      effect: (a.road_type_vs_killed_kruskal.groups ?? [])
        .map((g) => `${formatRoadType(g.group)}: med ${g.median}`)
        .join(", "),
      note: a.road_type_vs_killed_kruskal.note ?? "",
    },
    {
      label: "Day type (Weekday vs Weekend) × Killed count",
      method: "Mann-Whitney U",
      stat: `U = ${a.day_type_vs_killed_mannwhitney.u_stat}`,
      p: a.day_type_vs_killed_mannwhitney.p_display,
      effect: (a.day_type_vs_killed_mannwhitney.groups ?? [])
        .map((g) => `${g.group}: med ${g.median}`)
        .join(", "),
      note: a.day_type_vs_killed_mannwhitney.note ?? "",
    },
  ];

  return (
    <div className="space-y-4">
      {/* New CO2 Flow & Matrix Visualisations */}
      <ChartCard
        title="Vehicle vs Striking Vehicle / Object Heatmap"
        finding={
          vehicleHeatmap.peakPair.count > 0
            ? `Most frequent pairing in top 8×8: ${vehicleHeatmap.peakPair.v1} × ${vehicleHeatmap.peakPair.v2} (${vehicleHeatmap.peakPair.count.toLocaleString()} crashes).`
            : "No matching crashes in current view."
        }
        source={src}
        years={yrs}
        recordCount={n}
      >
        <PlotlyChart
          ariaLabel="Heatmap of primary vehicle versus striking vehicle or object"
          height={310}
          data={[
            {
              type: "heatmap",
              x: vehicleHeatmap.topV2,
              y: vehicleHeatmap.topV1,
              z: vehicleHeatmap.z,
              colorscale: "Viridis",
              colorbar: { title: { text: "Crashes" } },
              hovertemplate: "Victim: %{y}<br>Other: %{x}<br>Crashes: %{z:,}<extra></extra>",
            } as Plotly.Data,
          ]}
          layout={{
            margin: { l: 130, r: 40, t: 10, b: 64 },
            xaxis: { type: "category", tickangle: -20, title: { text: "Striking vehicle / object" } },
            yaxis: { type: "category", autorange: "reversed", title: { text: "Primary vehicle" } },
          }}
        />
      </ChartCard>

      {sankeyData && (
        <ChartCard
          title="Flow: Road Type → Crash Type → Fatality Band"
          finding={`Shows how all ${n.toLocaleString()} fatal crashes in view connect across road type, top 6 crash types (plus Other crash types), and persons killed per crash.`}
          source={src}
          years={yrs}
          recordCount={n}
        >
          <PlotlyChart
            ariaLabel="Sankey flow diagram connecting road type, crash type, and fatality band"
            height={360}
            data={[
              {
                type: "sankey",
                arrangement: "snap",
                node: {
                  pad: 14,
                  thickness: 16,
                  line: { color: theme === "dark" ? "#0f172a" : "#ffffff", width: 0.7 },
                  label: sankeyData.labels,
                  color: sankeyData.nodeColors,
                },
                link: {
                  source: sankeyData.source,
                  target: sankeyData.target,
                  value: sankeyData.value,
                  color: sankeyData.linkColor,
                  hovertemplate: "%{source.label} → %{target.label}: %{value:,} crashes<extra></extra>",
                },
              } as unknown as Plotly.Data,
            ]}
            layout={{ margin: { l: 12, r: 12, t: 14, b: 14 } }}
          />
        </ChartCard>
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ChartCard title="Primary Vehicle Category (Vehicle 1)" finding={topCategoryFinding(v1, "vehicle")} source={src} years={yrs} recordCount={n}>
          <PlotlyChart
            ariaLabel="Horizontal bar chart of Vehicle 1 categories"
            height={260}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: [...v1].reverse().map((i) => i.label),
                x: [...v1].reverse().map((i) => i.count),
                marker: { color: colors.crashes },
                hovertemplate: "%{y}: %{x:,} crashes<extra></extra>",
              },
            ]}
            layout={{ margin: { l: 130, r: 16, t: 10, b: 36 }, xaxis: { title: { text: "Crashes" } } }}
          />
        </ChartCard>

        <ChartCard title="Striking Vehicle / Object (Vehicle/Object 2)" finding={topCategoryFinding(v2, "striking object")} source={src} years={yrs} recordCount={n}>
          <PlotlyChart
            ariaLabel="Horizontal bar chart of Vehicle or Object 2 categories"
            height={260}
            data={[
              {
                type: "bar",
                orientation: "h",
                y: [...v2].reverse().map((i) => i.label),
                x: [...v2].reverse().map((i) => i.count),
                marker: { color: colors.secondary },
                hovertemplate: "%{y}: %{x:,} crashes<extra></extra>",
              },
            ]}
            layout={{ margin: { l: 130, r: 16, t: 10, b: 36 }, xaxis: { title: { text: "Crashes" } } }}
          />
        </ChartCard>

        <ChartCard
          title="Million-Plus Cities vs All Other Places (by Fatality Band)"
          finding={cityStacked.finding}
          source={src}
          years={yrs}
          recordCount={n}
        >
          <PlotlyChart
            ariaLabel="100% stacked bar chart of fatality bands for million-plus cities versus all other places"
            height={230}
            data={cityStacked.series.map((s) => ({
              type: "bar",
              name: formatFatalityBand(s.band),
              x: cityStacked.labels,
              y: s.pcts,
              customdata: s.counts,
              marker: { color: colors.fatalityBand[s.band] },
              hovertemplate: "%{x}<br>" + formatFatalityBand(s.band) + ": %{y:.1f}% (%{customdata:,} crashes)<extra></extra>",
            }))}
            layout={{
              barmode: "stack",
              legend: { orientation: "h", y: 1.18 },
              yaxis: { title: { text: "Share of crashes (%)" }, range: [0, 100], ticksuffix: "%" },
              margin: { l: 54, r: 16, t: 32, b: 36 },
            }}
          />
        </ChartCard>

        <ChartCard title="Victim Gender (Missing Values Kept)" finding={topCategoryFinding(gender, "gender")} source={src} years={yrs} recordCount={n}>
          <PlotlyChart
            ariaLabel="Bar chart of reported victim gender including missing category"
            height={220}
            data={[
              {
                type: "bar",
                x: gender.map((i) => i.label),
                y: gender.map((i) => i.count),
                marker: { color: colors.secondary },
                hovertemplate: "%{x}: %{y:,} crashes<extra></extra>",
              },
            ]}
            layout={{ yaxis: { title: { text: "Crashes" } } }}
          />
        </ChartCard>
      </div>

      {/* Association tests table */}
      <section className="rounded-lg border p-4" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
        <h3 className="text-sm font-semibold">Statistical Associations (Full Primary Dataset, n = {assoc.record_count.toLocaleString()})</h3>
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
