/** Compute concise one-line chart findings strictly from displayed data. */

import type { DistributionItem } from "../api/client";

export function topCategoryFinding(
  items: DistributionItem[] | undefined,
  subject: string
): string {
  if (!items || items.length === 0) {
    return `No ${subject} records match the current filters.`;
  }
  const top = [...items].sort((a, b) => b.count - a.count)[0];
  return `Largest share in this view: ${top.label} (${top.count.toLocaleString()} crashes, ${top.share_pct}%).`;
}

export function fatalityBandFinding(items: DistributionItem[] | undefined): string {
  if (!items || items.length === 0) {
    return "No fatal crash records match the current filters.";
  }
  const top = [...items].sort((a, b) => b.count - a.count)[0];
  return `${top.label}-fatality crashes are most frequent here (${top.count.toLocaleString()}, ${top.share_pct}%); all records are fatal.`;
}

export function weekdayFinding(items: DistributionItem[] | undefined): string {
  if (!items || items.length === 0) {
    return "No weekday records match the current filters.";
  }
  const sorted = [...items].sort((a, b) => b.count - a.count);
  const high = sorted[0];
  const low = sorted[sorted.length - 1];
  return `Highest reported count on ${high.label} (${high.count.toLocaleString()}); lowest on ${low.label} (${low.count.toLocaleString()}).`;
}
