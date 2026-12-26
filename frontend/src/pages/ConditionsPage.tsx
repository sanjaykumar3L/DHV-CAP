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
  formatVictimMode,
  getSemanticColors,
} from "../utils/display";
import {
  genderFinding,
  strikingObjectFinding,
  victimModeFinding,
} from "../utils/findings";

interface ConditionsPageProps {
  filters: PrimaryFilters;
}

const PARAM_STATUS = [
  { param: "Road type", ok: true, note: "National, State, Other" },
  { param: "Victim's mode (Vehicle 1)", ok: true, note: "Incl. Pedestrians; Nil → Not specified" },
  { param: "Striking object (Vehicle/Object 2)", ok: true, note: "As reported in articles" },
  { param: "Crash type", ok: true, note: "Article categories" },
  { param: "Time of day", ok: false, note: "See 2001–2014 on Time page" },
  { param: "Junction type", ok: false, note: "Not in source" },
  { param: "Lighting condition", ok: false, note: "Not in source" },
  { param: "Weather", ok: false, note: "Not recorded" },
  { param: "Severity class", ok: false, note: "Fatal only — use fatality band" },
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

  const vehicleHeatmap = useMemo(() => {
    const v1Counts = new Map<string, number>();
    const v2Counts = new Map<string, number>();
    for (const r of rows) {
      const k1 = formatVictimMode(r.vehicle_1 || "");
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
            formatVictimMode(r.vehicle_1 || "") === x1 &&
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

    const totalShown = z.reduce((sum, row) => sum + row.reduce((a, b) => a + b, 0), 0);
    return { topV1, topV2, z, peakPair, totalShown };
  }, [rows]);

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
      const pcts = counts.map((c, idx) =>
        totals[idx] > 0 ? Number(((c / totals[idx]) * 100).toFixed(1)) : 0
      );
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

  const parcatsData = useMemo(() => {
    const validRows = rows.filter(
      (r) =>
        Boolean(r.road_type && r.road_type.trim()) &&
        Boolean(r.crash_type && r.crash_type.trim()) &&
        Boolean(r.fatality_band && r.fatality_band.trim())
    );
    const excludedCount = rows.length - validRows.length;
    if (validRows.length === 0) return null;

    const ctCounts = new Map<string, number>();
    for (const r of validRows) {
      ctCounts.set(r.crash_type, (ctCounts.get(r.crash_type) ?? 0) + 1);
    }
    const topCtList = [...ctCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([k]) => k);
    const topCtSet = new Set(topCtList);
    const hasOtherCt = validRows.some((r) => !topCtSet.has(r.crash_type));
    const ctOrder = hasOtherCt ? [...topCtList, "Other crash types"] : topCtList;

    const roadOrder: Array<"NH" | "SH" | "OR"> = ["NH", "SH", "OR"];
    const bandOrder: Array<"1" | "2-3" | "4+"> = ["1", "2-3", "4+"];

    const roads = validRows.map((r) => formatRoadType(r.road_type));
    const crashTypes = validRows.map((r) =>
      topCtSet.has(r.crash_type) ? r.crash_type : "Other crash types"
    );
    const bands = validRows.map((r) => formatFatalityBand(r.fatality_band));

    const bandValues = validRows.map((r) =>
      r.fatality_band === "1" ? 0 : r.fatality_band === "2-3" ? 0.5 : 1
    );

    const focusCt = topCtList[0] ?? "";
    const nhFocus = validRows.filter((r) => r.crash_type === focusCt && r.road_type === "NH");
    const orFocus = validRows.filter((r) => r.crash_type === focusCt && r.road_type === "OR");
    const exclNote = excludedCount > 0 ? ` ${excludedCount} rows missing fields excluded.` : "";
    let finding = `Exact record-level paths for ${validRows.length.toLocaleString()} crashes (ribbon colour = fatality band).${exclNote}`;

    if (focusCt && nhFocus.length >= 5 && orFocus.length >= 5) {
      const nh4Pct = ((nhFocus.filter((r) => r.fatality_band === "4+").length / nhFocus.length) * 100).toFixed(1);
      const or4Pct = ((orFocus.filter((r) => r.fatality_band === "4+").length / orFocus.length) * 100).toFixed(1);
      finding = `Exact paths for ${validRows.length.toLocaleString()} crashes. For ${focusCt}, 4+ killed is ${nh4Pct}% on National highway vs ${or4Pct}% on Other roads.${exclNote}`;
    } else if (focusCt) {
      const focusRows = validRows.filter((r) => r.crash_type === focusCt);
      const pct4 = ((focusRows.filter((r) => r.fatality_band === "4+").length / focusRows.length) * 100).toFixed(1);
      finding = `Exact paths for ${validRows.length.toLocaleString()} crashes (top: ${focusCt}, ${pct4}% with 4+ killed).${exclNote}`;
    }

    return {
      validCount: validRows.length,
      excludedCount,
      roads,
      crashTypes,
      bands,
      bandValues,
      roadCategoryOrder: roadOrder.map((c) => formatRoadType(c)),
      ctOrder,
      bandCategoryOrder: bandOrder.map((b) => formatFatalityBand(b)),
      finding,
    };
  }, [rows]);

  if (loading) {
    return (
      <section className="analytics-card p-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
        Loading conditions and association tests…
      </section>
    );
  }
  if (error || !dist || !assoc) {
    return (
      <section role="alert" className="analytics-card p-6 text-sm" style={{ borderColor: "var(--status-warn)" }}>
        {error ?? "Unable to load conditions data."}
      </section>
    );
  }

  const d = dist.distributions;
  const src = dist.source;
  const yrs = dist.years;
  const n = dist.record_count;

  const v1 = (d.vehicle_1 ?? [])
    .slice(0, 8)
    .map((i) => ({ ...i, label: formatVictimMode(i.label) }));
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
      v: a.road_type_vs_fatality_band.cramers_v ?? 0,
      note: a.road_type_vs_fatality_band.interpretation ?? "",
    },
    {
      label: "Crash type (top 8) × Fatality band",
      method: "Chi-square",
      stat: `χ² = ${a.crash_type_top8_vs_fatality_band.chi2} (dof=${a.crash_type_top8_vs_fatality_band.dof})`,
      p: a.crash_type_top8_vs_fatality_band.p_display,
      effect: `Cramér's V = ${a.crash_type_top8_vs_fatality_band.cramers_v}`,
      v: a.crash_type_top8_vs_fatality_band.cramers_v ?? 0,
      note: a.crash_type_top8_vs_fatality_band.interpretation ?? "",
    },
    {
      label: "Million-plus cities vs all other places × Fatality band",
      method: "Chi-square",
      stat: `χ² = ${a.million_plus_vs_fatality_band.chi2} (dof=${a.million_plus_vs_fatality_band.dof})`,
      p: a.million_plus_vs_fatality_band.p_display,
      effect: `Cramér's V = ${a.million_plus_vs_fatality_band.cramers_v}`,
      v: a.million_plus_vs_fatality_band.cramers_v ?? 0,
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
      v: 0,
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
      v: 0,
      note: a.day_type_vs_killed_mannwhitney.note ?? "",
    },
  ];
  const strongestChi = [...assocRows].sort((x, y) => y.v - x.v)[0];

  const parcatsColorscale: Array<[number, string]> = [
    [0, colors.fatalityBand["1"]],
    [0.33, colors.fatalityBand["1"]],
    [0.34, colors.fatalityBand["2-3"]],
    [0.66, colors.fatalityBand["2-3"]],
    [0.67, colors.fatalityBand["4+"]],
    [1, colors.fatalityBand["4+"]],
  ];

  return (
    <div className="space-y-3.5">
      <ChartCard
        title="Victim's Mode / Road User vs Striking Vehicle / Object"
        finding={
          vehicleHeatmap.peakPair.count > 0
            ? `Top pair: ${vehicleHeatmap.peakPair.v1} × ${vehicleHeatmap.peakPair.v2} (${vehicleHeatmap.peakPair.count.toLocaleString()} crashes). Covers top 8×8 (${vehicleHeatmap.totalShown.toLocaleString()} of ${n.toLocaleString()}).`
            : "No matching crashes in current view."
        }
        source={src}
        years={yrs}
        recordCount={n}
      >
        <PlotlyChart
          ariaLabel="Heatmap of victim's mode or road user versus striking vehicle or object"
          height={305}
          data={[
            {
              type: "heatmap",
              x: vehicleHeatmap.topV2,
              y: vehicleHeatmap.topV1,
              z: vehicleHeatmap.z,
              colorscale: "Viridis",
              colorbar: { title: { text: "Crashes" } },
              hovertemplate: "Victim's mode: %{y}<br>Other: %{x}<br>Crashes: %{z:,}<extra></extra>",
            } as Plotly.Data,
          ]}
          layout={{
            margin: { l: 130, r: 40, t: 10, b: 64 },
            xaxis: { type: "category", tickangle: -20, title: { text: "Striking vehicle / object" } },
            yaxis: { type: "category", autorange: "reversed", title: { text: "Victim's mode / road user" } },
          }}
        />
      </ChartCard>

      {parcatsData && (
        <ChartCard
          title="Crash Paths: Road Type → Crash Type → Fatality Band"
          finding={parcatsData.finding}
          source={src}
          years={yrs}
          recordCount={parcatsData.validCount}
          hint="Hover ribbons for counts"
        >
          <div className="mb-1.5 flex flex-wrap items-center gap-3 text-[11px]" style={{ color: "var(--text-muted)" }}>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: colors.fatalityBand["1"] }} />
              {formatFatalityBand("1")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: colors.fatalityBand["2-3"] }} />
              {formatFatalityBand("2-3")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: colors.fatalityBand["4+"] }} />
              {formatFatalityBand("4+")}
            </span>
          </div>
          <div className="overflow-x-auto">
            <div className="min-w-[780px]">
              <PlotlyChart
                ariaLabel="Parallel categories diagram preserving exact road type, crash type, and fatality band paths per crash"
                height={385}
                data={[
                  {
                    type: "parcats",
                    arrangement: "perpendicular",
                    hoveron: "color",
                    hoverinfo: "count+probability",
                    labelfont: { size: 12, color: colors.text },
                    tickfont: { size: 11, color: colors.text },
                    dimensions: [
                      {
                        label: "Road Type",
                        values: parcatsData.roads,
                        categoryorder: "array",
                        categoryarray: parcatsData.roadCategoryOrder,
                      },
                      {
                        label: "Crash Type (top 6 + Other)",
                        values: parcatsData.crashTypes,
                        categoryorder: "array",
                        categoryarray: parcatsData.ctOrder,
                      },
                      {
                        label: "Fatality Band",
                        values: parcatsData.bands,
                        categoryorder: "array",
                        categoryarray: parcatsData.bandCategoryOrder,
                      },
                    ],
                    line: {
                      color: parcatsData.bandValues,
                      colorscale: parcatsColorscale,
                      cmin: 0,
                      cmax: 1,
                      shape: "hspline",
                    },
                  } as unknown as Plotly.Data,
                ]}
                layout={{ margin: { l: 122, r: 80, t: 28, b: 18 } }}
              />
            </div>
          </div>
        </ChartCard>
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ChartCard
          title="Victim's Mode / Road User (incl. Pedestrians)"
          finding={victimModeFinding(v1, n)}
          source={src}
          years={yrs}
          recordCount={n}
        >
          <PlotlyChart
            ariaLabel="Horizontal bar chart of victim's mode or road user categories including pedestrians"
            height={255}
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

        <ChartCard
          title="Striking Vehicle / Object (Vehicle/Object 2)"
          finding={strikingObjectFinding(v2, n)}
          source={src}
          years={yrs}
          recordCount={n}
        >
          <PlotlyChart
            ariaLabel="Horizontal bar chart of Vehicle or Object 2 categories"
            height={255}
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
          tag="100% stacked"
        >
          <PlotlyChart
            ariaLabel="100% stacked bar chart of fatality bands for million-plus cities versus all other places"
            height={225}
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

        <ChartCard
          title="Victim Gender (Missing Values Kept)"
          finding={genderFinding(gender)}
          source={src}
          years={yrs}
          recordCount={n}
        >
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

      {/* Association tests table with highlight chip */}
      <section className="analytics-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-semibold">
              Statistical Associations (Full Dataset, n = {assoc.record_count.toLocaleString()})
            </h3>
            <p className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
              Associations only, never causes. Small values shown as <code>p &lt; 0.001</code>.
            </p>
          </div>
          {strongestChi && strongestChi.v > 0 && (
            <span
              className="rounded-full px-2.5 py-1 text-[10.5px] font-semibold"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              Largest effect: {strongestChi.effect}
            </span>
          )}
        </div>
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
                  <td className="py-2 pe-3 whitespace-nowrap tabular-nums">{row.stat}</td>
                  <td className="py-2 pe-3 whitespace-nowrap font-semibold tabular-nums">{row.p}</td>
                  <td className="py-2 tabular-nums">{row.effect}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Compact Parameter Availability badge grid */}
      <section className="analytics-card p-4">
        <h3 className="text-[13.5px] font-semibold">Data Availability in News Reports</h3>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {PARAM_STATUS.map((item) => (
            <div
              key={item.param}
              className="inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11.5px]"
              style={{
                borderColor: "var(--border-color)",
                backgroundColor: item.ok ? "var(--status-ok-soft)" : "var(--status-warn-soft)",
              }}
              title={item.note}
            >
              <span
                className="font-bold"
                style={{ color: item.ok ? "var(--status-ok)" : "var(--status-warn)" }}
                aria-hidden="true"
              >
                {item.ok ? "✓" : "–"}
              </span>
              <span className="font-medium">{item.param}</span>
              <span className="hidden text-[10.5px] sm:inline" style={{ color: "var(--text-muted)" }}>
                · {item.note}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
