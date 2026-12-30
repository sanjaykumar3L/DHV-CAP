/** Compute concise two-line chart findings + limits strictly from displayed data. */

import type { CrashFeatureProperties, DistributionItem } from "../api/client";
import { formatRoadType, formatStrikingObject, formatVictimMode } from "./display";

function computeMedian(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function fmtPct(part: number, total: number): string {
  if (total <= 0) return "0.0%";
  return `${((part / total) * 100).toFixed(1)}%`;
}

export function topCategoryFinding(
  items: DistributionItem[] | undefined,
  subject: string,
  limitNote?: string
): string {
  if (!items || items.length === 0) {
    return `No ${subject} records match the current filters.`;
  }
  const top = [...items].sort((a, b) => b.count - a.count)[0];
  const base = `Largest share: ${top.label} (${top.count.toLocaleString()}, ${top.share_pct}%).`;
  return limitNote ? `${base} ${limitNote}` : base;
}

export function fatalityBandFinding(
  items: DistributionItem[] | undefined,
  rows?: CrashFeatureProperties[]
): string {
  if (!items || items.length === 0) {
    return "No fatal crash records match the current filters.";
  }
  const top = [...items].sort((a, b) => b.count - a.count)[0];
  if (rows && rows.length > 0) {
    const totalKilled = rows.reduce((sum, r) => sum + (Number(r.killed) || 0), 0);
    const band1 = rows.filter((r) => r.fatality_band === "1");
    const band4 = rows.filter((r) => r.fatality_band === "4+");
    const k1 = band1.reduce((sum, r) => sum + (Number(r.killed) || 0), 0);
    const k4 = band4.reduce((sum, r) => sum + (Number(r.killed) || 0), 0);
    if (totalKilled > 0 && band1.length > 0 && band4.length > 0) {
      return `${top.label}-fatality crashes lead counts (${fmtPct(band1.length, rows.length)} of reports, ${fmtPct(k1, totalKilled)} of deaths), while 4+ killed are ${fmtPct(band4.length, rows.length)} of reports but ${fmtPct(k4, totalKilled)} of deaths. Fatal news reports only.`;
    }
  }
  return `${top.label}-fatality crashes are most frequent here (${top.count.toLocaleString()}, ${top.share_pct}%); fatal news reports only.`;
}

export function roadTypeFinding(
  rows: CrashFeatureProperties[],
  items: DistributionItem[] | undefined
): string {
  if (!items || items.length === 0 || rows.length === 0) {
    return "No road type records match the current filters.";
  }
  const top = [...items].sort((a, b) => b.count - a.count)[0];
  const codes: Array<"NH" | "SH" | "OR"> = ["OR", "NH", "SH"];
  const medParts = codes
    .map((code) => {
      const vals = rows.filter((r) => r.road_type === code).map((r) => Number(r.killed) || 0);
      if (vals.length === 0) return null;
      return `${formatRoadType(code)}: med ${computeMedian(vals)}`;
    })
    .filter((x): x is string => x !== null);
  const medText = medParts.length > 0 ? ` Median killed — ${medParts.join(", ")}.` : "";
  return `Most reports: ${formatRoadType(top.label)} (${top.count.toLocaleString()}, ${top.share_pct}%).${medText} Counts omit road length & traffic.`;
}

export function stateReportsFinding(
  rows: CrashFeatureProperties[],
  mode: "treemap" | "top10"
): string {
  if (rows.length === 0) {
    return "No states match the current filters.";
  }
  const counts = new Map<string, number>();
  for (const r of rows) {
    counts.set(r.state, (counts.get(r.state) ?? 0) + 1);
  }
  const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const topN = ordered.slice(0, 10);
  const topNSum = topN.reduce((s, [, v]) => s + v, 0);
  if (mode === "treemap") {
    return `${ordered.length} states/UTs shown; top ${topN.length} hold ${fmtPct(topNSum, rows.length)} of reports. News reports, not road risk.`;
  }
  if (ordered.length === 1) {
    return `1 state/UT in this filter (${rows.length.toLocaleString()} reports). News reports, not road risk.`;
  }
  return `Top ${topN.length} of ${ordered.length} states/UTs hold ${fmtPct(topNSum, rows.length)} of reports (${topNSum.toLocaleString()} of ${rows.length.toLocaleString()}). News reports, not road risk.`;
}

export function weekdayFinding(items: DistributionItem[] | undefined): string {
  if (!items || items.length === 0) {
    return "No weekday records match the current filters.";
  }
  const sorted = [...items].sort((a, b) => b.count - a.count);
  const high = sorted[0];
  const low = sorted[sorted.length - 1];
  const total = items.reduce((s, i) => s + i.count, 0);
  const sat = items.find((i) => i.label === "Saturday")?.count ?? 0;
  const sun = items.find((i) => i.label === "Sunday")?.count ?? 0;
  const weekendNote =
    items.length === 7 && total > 0
      ? ` Weekend: ${fmtPct(sat + sun, total)} vs 28.6% even split (not traffic-adjusted).`
      : " Descriptive counts, not traffic-adjusted.";
  return `Highest: ${high.label} (${high.count.toLocaleString()}); lowest: ${low.label} (${low.count.toLocaleString()}).${weekendNote}`;
}

export function victimModeFinding(
  items: DistributionItem[] | undefined,
  totalCount?: number
): string {
  if (!items || items.length === 0) {
    return "No victim mode records match the current filters.";
  }
  const total = totalCount ?? items.reduce((s, i) => s + i.count, 0);
  const top = [...items].sort((a, b) => b.count - a.count)[0];
  const ped = items.find((i) => i.label.toLowerCase() === "pedestrian")?.count ?? 0;
  const pedPart = ped > 0 ? ` Pedestrians: ${ped.toLocaleString()} (${fmtPct(ped, total)}).` : "";
  return `Top mode: ${formatVictimMode(top.label)} (${top.count.toLocaleString()}, ${top.share_pct}%).${pedPart} Includes non-motorists; news reports only.`;
}

export function strikingObjectFinding(
  items: DistributionItem[] | undefined,
  totalCount?: number
): string {
  if (!items || items.length === 0) {
    return "No striking object records match the current filters.";
  }
  const total = totalCount ?? items.reduce((s, i) => s + i.count, 0);
  const top = [...items].sort((a, b) => b.count - a.count)[0];
  const nilCount = items.find((i) => formatStrikingObject(i.label) === "No other vehicle/object")?.count ?? 0;
  const unidCount = items.find((i) => i.label.toLowerCase() === "unidentified")?.count ?? 0;
  const extras: string[] = [];
  if (nilCount > 0) extras.push(`No other object: ${nilCount.toLocaleString()} (${fmtPct(nilCount, total)})`);
  if (unidCount > 0) extras.push(`Unidentified: ${unidCount.toLocaleString()} (${fmtPct(unidCount, total)})`);
  const extraText = extras.length > 0 ? ` ${extras.join("; ")}.` : "";
  return `Top: ${formatStrikingObject(top.label)} (${top.count.toLocaleString()}, ${top.share_pct}%).${extraText} As reported in articles.`;
}

export function genderFinding(items: DistributionItem[] | undefined): string {
  if (!items || items.length === 0) {
    return "No gender records match the current filters.";
  }
  const total = items.reduce((s, i) => s + i.count, 0);
  const top = [...items].sort((a, b) => b.count - a.count)[0];
  const missing = items.find((i) => i.label.toLowerCase().includes("not available"))?.count ?? 0;
  const both = items.find((i) => i.label.toLowerCase() === "both")?.count ?? 0;
  const parts: string[] = [];
  if (both > 0) parts.push(`Both (multi-victim): ${fmtPct(both, total)}`);
  if (missing > 0) parts.push(`not available: ${fmtPct(missing, total)}`);
  const note = parts.length > 0 ? ` ${parts.join("; ")} (missing values kept).` : " Missing values kept.";
  return `Largest: ${top.label} (${top.count.toLocaleString()}, ${top.share_pct}%).${note}`;
}

// --- Dynamic finding-driven chart titles (neutral fallback on empty or tied results) ---

function isUniqueTop<T>(items: T[], valueOf: (item: T) => number): T | null {
  if (items.length === 0) return null;
  let maxVal = -Infinity;
  let topItem: T | null = null;
  let maxCount = 0;
  for (const item of items) {
    const v = valueOf(item);
    if (v > maxVal) {
      maxVal = v;
      topItem = item;
      maxCount = 1;
    } else if (v === maxVal) {
      maxCount += 1;
    }
  }
  if (maxVal <= 0 || maxCount !== 1) return null;
  return topItem;
}

export function fatalityShareTitle(rows: CrashFeatureProperties[]): string {
  if (rows.length === 0) return "Fatality band shares";
  const totalKilled = rows.reduce((s, r) => s + (Number(r.killed) || 0), 0);
  if (totalKilled <= 0) return "Fatality band shares";
  const b4 = rows.filter((r) => r.fatality_band === "4+");
  const b4Killed = b4.reduce((s, r) => s + (Number(r.killed) || 0), 0);
  if (b4.length > 0 && b4.length < rows.length) {
    return `4+ killed: ${fmtPct(b4.length, rows.length)} of crashes, ${fmtPct(b4Killed, totalKilled)} of deaths`;
  }
  const uniqueBands = new Set(rows.map((r) => r.fatality_band));
  if (uniqueBands.size === 1) {
    const only = [...uniqueBands][0];
    return `Filtered to ${only} killed crashes (${rows.length.toLocaleString()} reports)`;
  }
  const b1 = rows.filter((r) => r.fatality_band === "1");
  const b1Killed = b1.reduce((s, r) => s + (Number(r.killed) || 0), 0);
  return `1 killed: ${fmtPct(b1.length, rows.length)} of crashes, ${fmtPct(b1Killed, totalKilled)} of deaths`;
}

export function rankedTopTitle(
  items: Array<{ label: string; count: number }>,
  neutralTitle: string,
  suffix: string,
  totalCount?: number
): string {
  if (items.length === 0) return neutralTitle;
  const top = isUniqueTop(items, (i) => i.count);
  if (!top) return neutralTitle;
  const total =
    typeof totalCount === "number" && totalCount > 0
      ? totalCount
      : items.reduce((s, i) => s + i.count, 0);
  return `${top.label} leads with ${top.count.toLocaleString()} ${suffix} (${fmtPct(top.count, total)})`;
}

export function stateShareTitle(rows: CrashFeatureProperties[]): string {
  if (rows.length === 0) return "Reported fatal crashes by state / UT";
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.state, (counts.get(r.state) ?? 0) + 1);
  const arr = [...counts.entries()].map(([label, count]) => ({ label, count }));
  const top = isUniqueTop(arr, (x) => x.count);
  if (!top) return "Reported fatal crashes by state / UT";
  if (arr.length === 1) return `${top.label}: ${top.count.toLocaleString()} reported fatal crashes`;
  return `${top.label} leads with ${top.count.toLocaleString()} reports (${fmtPct(top.count, rows.length)})`;
}

export function heatmapTopPairTitle(
  peakCount: number,
  topPairs: Array<{ v1: string; v2: string }>
): string {
  if (peakCount <= 0 || topPairs.length === 0) {
    return "Victim's Mode vs Striking Vehicle / Object";
  }
  if (topPairs.length > 1) {
    return `Victim's Mode vs Striking Object — ${topPairs.length} pairs tied at ${peakCount.toLocaleString()}`;
  }
  const { v1, v2 } = topPairs[0];
  return `${v1} × ${v2} leads reported pairs (${peakCount.toLocaleString()} crashes)`;
}

export const MIN_SHARE_TITLE_GROUP_N = 30;
export const MIN_SHARE_DIFF_PP = 3;

export function categoryShareTitle(
  groups: Array<{ label: string; total: number; targetCount: number }>,
  targetLabel: string,
  neutralTitle: string,
  minGroupSize = MIN_SHARE_TITLE_GROUP_N,
  minDiffPp = MIN_SHARE_DIFF_PP
): string {
  const valid = groups.filter((g) => g.total >= minGroupSize);
  if (valid.length < 2) return neutralTitle;
  const enriched = valid
    .map((g) => ({
      ...g,
      pct: (g.targetCount / g.total) * 100,
    }))
    .sort((a, b) => b.pct - a.pct);
  const first = enriched[0];
  const second = enriched[1];
  if (first.pct <= 0) return neutralTitle;
  const diffPp = first.pct - second.pct;
  if (diffPp < minDiffPp) {
    return `${first.label} and ${second.label} have similar ${targetLabel} shares (${first.pct.toFixed(1)}% vs ${second.pct.toFixed(1)}%)`;
  }
  return `${first.label} has the highest ${targetLabel} share (${first.pct.toFixed(1)}%)`;
}

export interface HeadOnRoadGroup {
  code: "NH" | "OR" | "SH";
  label: string;
  total: number;
  fourPlus: number;
  pct: number;
}

export function headOnComparisonSummary(
  rows: CrashFeatureProperties[],
  minGroupSize = MIN_SHARE_TITLE_GROUP_N,
  minDiffPp = MIN_SHARE_DIFF_PP
): {
  canCompare: boolean;
  isSimilar: boolean;
  sentence: string;
  groups: HeadOnRoadGroup[];
  headOnTotal: number;
} {
  const headOn = rows.filter(
    (r) => (r.crash_type ?? "").trim().toLowerCase() === "head on collision"
  );
  const defs: Array<{ code: "NH" | "OR" | "SH"; label: string }> = [
    { code: "NH", label: "National highways" },
    { code: "OR", label: "Other roads" },
    { code: "SH", label: "State highways" },
  ];
  const groups: HeadOnRoadGroup[] = defs.map(({ code, label }) => {
    const sub = headOn.filter((r) => r.road_type === code);
    const fourPlus = sub.filter((r) => r.fatality_band === "4+").length;
    const pct = sub.length > 0 ? (fourPlus / sub.length) * 100 : 0;
    return { code, label, total: sub.length, fourPlus, pct };
  });

  const nh = groups[0];
  const or = groups[1];
  if (nh.total < minGroupSize || or.total < minGroupSize) {
    return {
      canCompare: false,
      isSimilar: false,
      headOnTotal: headOn.length,
      groups,
      sentence: `There are not enough reported head-on collisions to compare National highways (n = ${nh.total}) and Other roads (n = ${or.total}) — at least ${minGroupSize} crashes are needed in each group.`,
    };
  }

  const diff = nh.pct - or.pct;
  const nhOrSimilar = Math.abs(diff) < minDiffPp;
  const higher = diff > 0 ? nh : or;
  const lower = diff > 0 ? or : nh;

  let base: string;
  if (nhOrSimilar) {
    base = `In reported head-on collisions, the share with 4 or more deaths is similar on National highways (${nh.pct.toFixed(1)}%, ${nh.fourPlus} of ${nh.total}) and Other roads (${or.pct.toFixed(1)}%, ${or.fourPlus} of ${or.total})`;
  } else {
    base = `In reported head-on collisions, 4 or more deaths are more common on ${higher.label} (${higher.pct.toFixed(1)}%, ${higher.fourPlus} of ${higher.total}) than on ${lower.label} (${lower.pct.toFixed(1)}%, ${lower.fourPlus} of ${lower.total})`;
  }

  let shClause = "";
  const sh = groups[2];
  if (sh.total >= minGroupSize) {
    const topPrimaryPct = Math.max(nh.pct, or.pct);
    const shStats = `${sh.pct.toFixed(1)}%, ${sh.fourPlus} of ${sh.total}`;
    if (sh.pct - topPrimaryPct >= minDiffPp) {
      shClause = nhOrSimilar
        ? `; State highways are higher (${shStats})`
        : `; State highways are highest (${shStats})`;
    } else if (Math.abs(sh.pct - topPrimaryPct) < minDiffPp) {
      shClause = nhOrSimilar
        ? `; State highways are similar (${shStats})`
        : `; State highways are similar to ${higher.label} (${shStats})`;
    } else {
      shClause = `; State highways are at ${shStats}`;
    }
  }

  return {
    canCompare: true,
    isSimilar: nhOrSimilar && !(sh.total >= minGroupSize && sh.pct - Math.max(nh.pct, or.pct) >= minDiffPp),
    headOnTotal: headOn.length,
    groups,
    sentence: `${base}${shClause}.`,
  };
}

/**
 * Keep the top `limit` categories and bucket any remainder into a combined label.
 * Avoids colliding with an existing category label (case-insensitive) in the kept top set.
 */
export function groupSecondVarCategories(
  values: string[],
  limit = 6,
  remainderLabel = "Remaining categories"
): {
  labels: string[];
  otherLabel: string | null;
  mapCategory: (val: string) => string;
} {
  const counts = new Map<string, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (ordered.length <= limit) {
    return {
      labels: ordered.map(([k]) => k),
      otherLabel: null,
      mapCategory: (val: string) => val,
    };
  }
  const topLabels = ordered.slice(0, limit).map(([k]) => k);
  const topSet = new Set(topLabels);
  const lowerTop = new Set(topLabels.map((k) => k.trim().toLowerCase()));
  const candidates = [remainderLabel, "Remaining (grouped)", "All other remaining"];
  const otherLabel =
    candidates.find((c) => !lowerTop.has(c.toLowerCase())) ?? "Remaining (grouped)";
  return {
    labels: [...topLabels, otherLabel],
    otherLabel,
    mapCategory: (val: string) => (topSet.has(val) ? val : otherLabel),
  };
}

export function morthTopBarTitle(
  items: Array<{ label: string; value: number }>,
  yearLabel: string,
  metricWord: string,
  neutralTitle: string
): string {
  const total = items.reduce((s, i) => s + i.value, 0);
  if (items.length === 0 || total <= 0) return neutralTitle;
  const top = isUniqueTop(items, (i) => i.value);
  if (!top) return neutralTitle;
  return `${top.label} accounts for ${fmtPct(top.value, total)} of ${yearLabel} ${metricWord}`;
}

