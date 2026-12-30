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
import { RoadEntityIcon } from "../components/Icons";
import { MorthConditionsSection } from "../components/Morth2025Sections";
import { useResolvedTheme } from "../components/ThemeSelect";
import {
  formatFatalityBand,
  formatRoadType,
  formatStrikingObject,
  formatVictimMode,
  getSemanticColors,
} from "../utils/display";
import {
  categoryShareTitle,
  genderFinding,
  headOnComparisonSummary,
  heatmapTopPairTitle,
  rankedTopTitle,
  strikingObjectFinding,
  victimModeFinding,
} from "../utils/findings";
import {
  getRoadEntityIconKey,
  VIRIDIS_GRADIENT_CSS,
  viridisCellStyle,
} from "../utils/heatmap";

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
  const [activeCell, setActiveCell] = useState<{ v1: string; v2: string; count: number } | null>(null);
  const [exploreOpen, setExploreOpen] = useState(false);
  const theme = useResolvedTheme();
  const colors = getSemanticColors(theme);

  useEffect(() => {
    if (!exploreOpen) return;
    const raf = requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    const timer = window.setTimeout(() => window.dispatchEvent(new Event("resize")), 180);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [exploreOpen]);

  const headOnSummary = useMemo(() => headOnComparisonSummary(rows), [rows]);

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

    let peakCount = 0;
    let topPairs: Array<{ v1: string; v2: string }> = [];
    topV1.forEach((x1, i) => {
      topV2.forEach((x2, j) => {
        const val = z[i][j];
        if (val > peakCount) {
          peakCount = val;
          topPairs = [{ v1: x1, v2: x2 }];
        } else if (val === peakCount && val > 0) {
          topPairs.push({ v1: x1, v2: x2 });
        }
      });
    });

    const peakPair =
      topPairs.length > 0
        ? { v1: topPairs[0].v1, v2: topPairs[0].v2, count: peakCount }
        : { v1: "", v2: "", count: 0 };

    const totalShown = z.reduce((sum, row) => sum + row.reduce((a, b) => a + b, 0), 0);
    return { topV1, topV2, z, peakPair, topPairs, totalShown };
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

  const nhHeadOn = headOnSummary.groups[0];
  const orHeadOn = headOnSummary.groups[1];
  const shHeadOn = headOnSummary.groups[2];
  const headOnEvidenceMax = Math.max(nhHeadOn?.pct ?? 0, orHeadOn?.pct ?? 0, shHeadOn?.pct ?? 0, 1);

  return (
    <div className="space-y-3.5">
      {/* Phase 2: One clear page question, one-sentence plain answer, and simple evidence chart above the fold */}
      <section aria-labelledby="conditions-page-question" className="analytics-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="text-[10.5px] font-semibold uppercase tracking-wide"
            style={{ color: "var(--accent)" }}
          >
            Key question &middot; News reports (fatal crashes only)
          </span>
          <span
            className="rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium tabular-nums"
            style={{
              backgroundColor: "var(--surface-subtle)",
              borderColor: "var(--border-color)",
              color: "var(--text-muted)",
            }}
          >
            Head-on crashes: {headOnSummary.headOnTotal.toLocaleString()} of {n.toLocaleString()}
          </span>
        </div>
        <h2
          id="conditions-page-question"
          className="mt-1 text-lg font-bold tracking-tight sm:text-xl"
          style={{ color: "var(--text-primary)" }}
        >
          In head-on collisions, are 4+ deaths more common on some road types?
        </h2>
        <p
          className="mt-1.5 max-w-3xl text-sm leading-relaxed"
          style={{ color: "var(--text-primary)" }}
        >
          {headOnSummary.sentence}
        </p>

        {/* Simple evidence chart: 4+ killed share in reported head-on collisions */}
        <div className="mt-4 space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
              Share of reported head-on collisions with 4+ deaths
            </h3>
            <span className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>
              Denominator: head-on crashes on each road type
            </span>
          </div>

          {headOnSummary.headOnTotal === 0 ? (
            <p
              className="rounded-lg border px-3 py-3 text-xs"
              style={{
                backgroundColor: "var(--surface-subtle)",
                borderColor: "var(--border-color)",
                color: "var(--text-muted)",
              }}
            >
              No head-on collisions match the current filters.
            </p>
          ) : (
            <ul
              aria-label="Horizontal bar chart comparing share of head-on collisions with 4 or more deaths by road type"
              className="space-y-2"
            >
              {headOnSummary.groups.map((grp) => {
                const isPrimary = grp.code === "NH" || grp.code === "OR";
                const tooSmall = grp.total < 30;
                const widthPct =
                  grp.total > 0 ? Math.max(0, Math.min(100, (grp.pct / headOnEvidenceMax) * 100)) : 0;
                const barColor =
                  tooSmall
                    ? colors.muted
                    : grp.code === "NH"
                    ? colors.road.NH
                    : grp.code === "OR"
                    ? colors.road.OR
                    : colors.road.SH;
                return (
                  <li
                    key={grp.code}
                    className="grid grid-cols-1 gap-1 sm:grid-cols-[165px_1fr_auto] sm:items-center sm:gap-3"
                  >
                    <div className="flex items-center justify-between gap-2 sm:justify-start">
                      <span
                        className={`text-xs ${isPrimary ? "font-semibold" : "font-medium"}`}
                        style={{ color: isPrimary ? "var(--text-primary)" : "var(--text-muted)" }}
                      >
                        {grp.label}
                      </span>
                      {tooSmall && (
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                          style={{
                            backgroundColor: "var(--status-warn-soft)",
                            color: "var(--status-warn)",
                          }}
                        >
                          small n
                        </span>
                      )}
                    </div>
                    <div
                      className="h-6 w-full overflow-hidden rounded-md"
                      style={{ backgroundColor: "var(--surface-subtle)" }}
                    >
                      <div
                        className="h-full rounded-md transition-[width] duration-300"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: barColor,
                          opacity: isPrimary ? 1 : 0.72,
                        }}
                      />
                    </div>
                    <div className="min-w-[140px] whitespace-nowrap text-xs tabular-nums sm:text-end">
                      {grp.total > 0 ? (
                        <>
                          <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                            {grp.pct.toFixed(1)}%
                          </span>{" "}
                          <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                            ({grp.fourPlus} of n = {grp.total.toLocaleString()})
                          </span>
                        </>
                      ) : (
                        <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          No records (n = 0)
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <p
          className="mt-3 border-t pt-2.5 text-[11px] leading-relaxed"
          style={{ borderColor: "var(--border-color)", color: "var(--text-muted)" }}
        >
          <strong style={{ color: "var(--text-primary)" }}>Keep in mind:</strong> News reports cover fatal crashes only and do not measure traffic volume, road length, or why crashes happen. Comparing groups uses a 3 percentage-point threshold for &ldquo;similar&rdquo; shares and requires at least 30 crashes per group.
        </p>
      </section>

      {/* Two supporting charts kept visible by default (everyday wording) */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ChartCard
          title={rankedTopTitle(v1, "Who was on the road? (victim's mode)", "crashes", n)}
          finding={victimModeFinding(v1, n)}
          source={src}
          years={yrs}
          recordCount={n}
        >
          {v1.length === 0 ? (
            <p className="py-8 text-center text-xs" style={{ color: "var(--text-muted)" }}>
              No matching records.
            </p>
          ) : (
            <ul aria-label="Horizontal bar chart of victim's mode or road user categories including pedestrians" className="space-y-2 py-1">
              {(() => {
                const maxV1 = Math.max(...v1.map((x) => x.count), 1);
                return v1.map((item) => {
                  const widthPct = Math.max(0, Math.min(100, (item.count / maxV1) * 100));
                  return (
                    <li
                      key={item.label}
                      className="grid grid-cols-[minmax(128px,162px)_1fr_auto] items-center gap-2.5 text-[11.5px]"
                      title={`${item.label}: ${item.count.toLocaleString()} crashes (${item.share_pct}%)`}
                    >
                      <span className="flex items-center gap-2 font-medium leading-tight" style={{ color: "var(--text-primary)" }}>
                        <span
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border"
                          style={{
                            backgroundColor: "var(--surface-subtle)",
                            borderColor: "var(--border-color)",
                            color: colors.crashes,
                          }}
                        >
                          <RoadEntityIcon kind={getRoadEntityIconKey(item.label)} className="h-3.5 w-3.5" />
                        </span>
                        <span>{item.label}</span>
                      </span>
                      <span
                        className="h-5 w-full overflow-hidden rounded-md"
                        style={{ backgroundColor: "var(--surface-subtle)" }}
                      >
                        <span
                          className="block h-full rounded-md transition-[width] duration-300"
                          style={{ width: `${widthPct}%`, backgroundColor: colors.crashes }}
                        />
                      </span>
                      <span className="min-w-[96px] whitespace-nowrap text-end tabular-nums" style={{ color: "var(--text-primary)" }}>
                        <span className="font-semibold">{item.count.toLocaleString()}</span>{" "}
                        <span className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                          ({item.share_pct}%)
                        </span>
                      </span>
                    </li>
                  );
                });
              })()}
            </ul>
          )}
        </ChartCard>

        <ChartCard
          title={rankedTopTitle(v2, "What struck them? (other vehicle or object)", "crashes", n)}
          finding={strikingObjectFinding(v2, n)}
          source={src}
          years={yrs}
          recordCount={n}
        >
          {v2.length === 0 ? (
            <p className="py-8 text-center text-xs" style={{ color: "var(--text-muted)" }}>
              No matching records.
            </p>
          ) : (
            <ul aria-label="Horizontal bar chart of Vehicle or Object 2 categories" className="space-y-2 py-1">
              {(() => {
                const maxV2 = Math.max(...v2.map((x) => x.count), 1);
                return v2.map((item) => {
                  const widthPct = Math.max(0, Math.min(100, (item.count / maxV2) * 100));
                  return (
                    <li
                      key={item.label}
                      className="grid grid-cols-[minmax(128px,162px)_1fr_auto] items-center gap-2.5 text-[11.5px]"
                      title={`${item.label}: ${item.count.toLocaleString()} crashes (${item.share_pct}%)`}
                    >
                      <span className="flex items-center gap-2 font-medium leading-tight" style={{ color: "var(--text-primary)" }}>
                        <span
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border"
                          style={{
                            backgroundColor: "var(--surface-subtle)",
                            borderColor: "var(--border-color)",
                            color: colors.secondary,
                          }}
                        >
                          <RoadEntityIcon kind={getRoadEntityIconKey(item.label)} className="h-3.5 w-3.5" />
                        </span>
                        <span>{item.label}</span>
                      </span>
                      <span
                        className="h-5 w-full overflow-hidden rounded-md"
                        style={{ backgroundColor: "var(--surface-subtle)" }}
                      >
                        <span
                          className="block h-full rounded-md transition-[width] duration-300"
                          style={{ width: `${widthPct}%`, backgroundColor: colors.secondary }}
                        />
                      </span>
                      <span className="min-w-[96px] whitespace-nowrap text-end tabular-nums" style={{ color: "var(--text-primary)" }}>
                        <span className="font-semibold">{item.count.toLocaleString()}</span>{" "}
                        <span className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                          ({item.share_pct}%)
                        </span>
                      </span>
                    </li>
                  );
                });
              })()}
            </ul>
          )}
        </ChartCard>
      </div>

      {/* Collapsible deeper analysis section */}
      <section className="analytics-card overflow-hidden">
        <button
          type="button"
          id="conditions-explore-further-btn"
          aria-expanded={exploreOpen}
          aria-controls="conditions-explore-further-panel"
          onClick={() => setExploreOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:opacity-90 focus:outline-none focus-visible:ring-2"
          style={{
            backgroundColor: exploreOpen ? "var(--surface-subtle)" : "var(--surface-card)",
            color: "var(--text-primary)",
          }}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">Explore further</span>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent)",
                }}
              >
                {exploreOpen ? "Open" : "6 more views"}
              </span>
            </div>
            <p className="mt-0.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
              Collision pairs heatmap, crash paths diagram, big cities vs other places, gender, statistical tests, data gaps, and official 2025 MoRTH factors.
            </p>
          </div>
          <span
            aria-hidden="true"
            className="shrink-0 rounded-md border px-2 py-1 text-xs font-medium"
            style={{
              borderColor: "var(--border-color)",
              backgroundColor: "var(--surface-card)",
              color: "var(--text-primary)",
            }}
          >
            {exploreOpen ? "Hide ▲" : "Show ▼"}
          </span>
        </button>

        {exploreOpen && (
          <div
            id="conditions-explore-further-panel"
            role="region"
            aria-labelledby="conditions-explore-further-btn"
            className="space-y-3.5 border-t p-3.5 sm:p-4"
            style={{ borderColor: "var(--border-color)" }}
          >
      <ChartCard
        title={heatmapTopPairTitle(vehicleHeatmap.peakPair.count, vehicleHeatmap.topPairs)}
        finding={
          vehicleHeatmap.peakPair.count > 0
            ? vehicleHeatmap.topPairs.length > 1
              ? `${vehicleHeatmap.topPairs.length} tied pairs at ${vehicleHeatmap.peakPair.count.toLocaleString()} crashes. Covers top 8×8 (${vehicleHeatmap.totalShown.toLocaleString()} of ${n.toLocaleString()}).`
              : `Top pair: ${vehicleHeatmap.peakPair.v1} × ${vehicleHeatmap.peakPair.v2} (${vehicleHeatmap.peakPair.count.toLocaleString()} crashes). Covers top 8×8 (${vehicleHeatmap.totalShown.toLocaleString()} of ${n.toLocaleString()}).`
            : "No matching crashes in current view."
        }
        source={src}
        years={yrs}
        recordCount={n}
        hint="Icons + counts in every cell"
      >
        {vehicleHeatmap.topV1.length === 0 || vehicleHeatmap.topV2.length === 0 ? (
          <p className="py-8 text-center text-xs" style={{ color: "var(--text-muted)" }}>
            No matching crashes in current view.
          </p>
        ) : (
          <div className="space-y-2">
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
              style={{
                backgroundColor: "var(--surface-subtle)",
                borderColor: "var(--border-color)",
                color: "var(--text-muted)",
              }}
            >
              <div className="flex min-h-[18px] items-center gap-1.5">
                {activeCell ? (
                  <>
                    <RoadEntityIcon kind={getRoadEntityIconKey(activeCell.v1)} className="h-3.5 w-3.5" />
                    <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                      {activeCell.v1}
                    </span>
                    <span aria-hidden="true">×</span>
                    <RoadEntityIcon kind={getRoadEntityIconKey(activeCell.v2)} className="h-3.5 w-3.5" />
                    <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                      {activeCell.v2}
                    </span>
                    <span>:</span>
                    <span className="font-semibold tabular-nums" style={{ color: "var(--text-primary)" }}>
                      {activeCell.count.toLocaleString()} crashes
                    </span>
                    <span className="tabular-nums">
                      ({n > 0 ? ((activeCell.count / n) * 100).toFixed(1) : "0.0"}% of view)
                    </span>
                  </>
                ) : (
                  <span>Hover or focus any cell for share of current view.</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2.5 w-3.5 rounded-[3px] border"
                    style={{
                      backgroundColor: theme === "dark" ? "#1e293b" : "#e2e8f0",
                      borderColor: "var(--border-color)",
                    }}
                  />
                  <span className="tabular-nums">0</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="tabular-nums">1</span>
                  <span
                    aria-hidden="true"
                    className="inline-block h-2.5 w-24 rounded-full border"
                    style={{
                      backgroundImage: VIRIDIS_GRADIENT_CSS,
                      borderColor: "var(--border-color)",
                    }}
                  />
                  <span className="font-medium tabular-nums" style={{ color: "var(--text-primary)" }}>
                    {vehicleHeatmap.peakPair.count.toLocaleString()} crashes
                  </span>
                </span>
              </div>
            </div>

            <div
              role="region"
              tabIndex={0}
              aria-label="Heatmap table of victim's mode or road user versus striking vehicle or object"
              className="overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2"
              style={{ borderColor: "var(--border-color)" }}
            >
              <table className="w-full min-w-[680px] border-separate border-spacing-[3px] text-[11.5px]">
                <thead>
                  <tr>
                    <th
                      scope="col"
                      className="sticky start-0 z-10 w-[148px] whitespace-nowrap px-2 pb-1.5 text-start align-bottom text-[10.5px] font-semibold"
                      style={{ backgroundColor: "var(--surface-card)", color: "var(--text-muted)" }}
                    >
                      Victim ↓ · Other →
                    </th>
                    {vehicleHeatmap.topV2.map((colLabel) => (
                      <th
                        key={colLabel}
                        scope="col"
                        className="w-[10.5%] px-1 pb-1.5 align-bottom font-medium"
                        style={{ color: "var(--text-primary)" }}
                      >
                        <div className="flex flex-col items-center gap-1 text-center">
                          <span
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border"
                            style={{
                              backgroundColor: "var(--surface-subtle)",
                              borderColor: "var(--border-color)",
                              color: "var(--text-primary)",
                            }}
                          >
                            <RoadEntityIcon kind={getRoadEntityIconKey(colLabel)} className="h-4 w-4" />
                          </span>
                          <span className="text-[10.5px] leading-tight">{colLabel}</span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {vehicleHeatmap.topV1.map((rowLabel, rIdx) => (
                    <tr key={rowLabel}>
                      <th
                        scope="row"
                        className="sticky start-0 z-10 px-1.5 py-0.5 text-start font-medium"
                        style={{ backgroundColor: "var(--surface-card)", color: "var(--text-primary)" }}
                      >
                        <div className="flex items-center gap-2 whitespace-nowrap">
                          <span
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border"
                            style={{
                              backgroundColor: "var(--surface-subtle)",
                              borderColor: "var(--border-color)",
                              color: "var(--text-primary)",
                            }}
                          >
                            <RoadEntityIcon kind={getRoadEntityIconKey(rowLabel)} className="h-3.5 w-3.5" />
                          </span>
                          <span className="text-[11.5px]">{rowLabel}</span>
                        </div>
                      </th>
                      {vehicleHeatmap.topV2.map((colLabel, cIdx) => {
                        const val = vehicleHeatmap.z[rIdx][cIdx];
                        const isZero = val === 0;
                        const cellStyle = isZero
                          ? {
                              backgroundColor: theme === "dark" ? "#1e293b" : "#e2e8f0",
                              color: theme === "dark" ? "#64748b" : "#64748b",
                            }
                          : viridisCellStyle(val, vehicleHeatmap.peakPair.count);
                        const isActive =
                          activeCell?.v1 === rowLabel && activeCell?.v2 === colLabel;
                        const isPeak =
                          val > 0 && val === vehicleHeatmap.peakPair.count;
                        const peakOutline =
                          theme === "dark"
                            ? "0 0 0 2px #f8fafc"
                            : "0 0 0 2px #0f172a";
                        const pct = n > 0 ? ((val / n) * 100).toFixed(1) : "0.0";
                        return (
                          <td key={`${rowLabel}-${colLabel}`} className="p-0">
                            <button
                              type="button"
                              onMouseEnter={() => setActiveCell({ v1: rowLabel, v2: colLabel, count: val })}
                              onMouseLeave={() => setActiveCell(null)}
                              onFocus={() => setActiveCell({ v1: rowLabel, v2: colLabel, count: val })}
                              onBlur={() => setActiveCell(null)}
                              title={`${rowLabel} × ${colLabel}: ${val.toLocaleString()} crashes (${pct}% of view)`}
                              aria-label={`${rowLabel} with ${colLabel}: ${val.toLocaleString()} crashes`}
                              className="flex h-8 w-full cursor-default items-center justify-center rounded-[5px] text-[11px] font-semibold tabular-nums transition-transform focus:outline-none focus-visible:ring-2"
                              style={{
                                backgroundColor: cellStyle.backgroundColor,
                                color: cellStyle.color,
                                boxShadow: isActive
                                  ? `0 0 0 2px var(--accent)`
                                  : isPeak
                                    ? peakOutline
                                    : undefined,
                                position: isActive || isPeak ? "relative" : undefined,
                                zIndex: isActive ? 2 : isPeak ? 1 : undefined,
                                transform: isActive ? "scale(1.03)" : undefined,
                              }}
                            >
                              {val.toLocaleString()}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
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
          title={categoryShareTitle(
            cityStacked.labels.map((label, idx) => ({
              label,
              total: cityStacked.totals[idx] ?? 0,
              targetCount: cityStacked.series[0]?.counts[idx] ?? 0,
            })),
            "1-killed",
            "Million-plus cities vs all other places (by fatality band)"
          )}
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
              legend: { orientation: "h", y: 1.18, traceorder: "normal" },
              xaxis: { showgrid: false },
              yaxis: { title: { text: "Share of crashes (%)" }, range: [0, 100], ticksuffix: "%" },
              margin: { l: 54, r: 16, t: 32, b: 36 },
            }}
          />
        </ChartCard>

        <ChartCard
          title={rankedTopTitle(gender, "Victim gender (missing values kept)", "crashes", n)}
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
            layout={{
              xaxis: { showgrid: false },
              yaxis: { title: { text: "Crashes" } },
            }}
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

      {/* Separate Official MoRTH 2025 Safety Factors */}
      <MorthConditionsSection />
          </div>
        )}
      </section>
    </div>
  );
}
