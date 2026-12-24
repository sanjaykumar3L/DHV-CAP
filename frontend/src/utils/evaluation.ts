/** Pure helpers for the Evaluation Lab (CO4).
 *
 * Uses Latin-square counterbalancing so consecutive sessions alternate:
 *   - Which visual design comes first (A vs B)
 *   - Which data version (v1 vs v2) pairs with each design
 * All pairs, options, winners, counts, and gaps are loaded dynamically from
 * /api/evaluation/pairs (backed by data/processed/evaluation_pairs.json).
 */

import type { EvaluationPairsResponse, EvaluationVersionSpec } from "../api/client";

export type PairId = "pie_vs_bar" | "rainbow_vs_viridis" | "point_vs_density";
export type DesignKind = "pie" | "bar" | "rainbow" | "viridis" | "point" | "density";
export type PairVersionKey = "v1" | "v2";

export interface EvaluationTrial {
  taskId: string;
  pairId: PairId;
  pairTitle: string;
  designVariant: "A" | "B"; // A = baseline, B = perception-aware alternative
  designKind: DesignKind;
  versionKey: PairVersionKey;
  versionLabel: string;
  presentationOrder: number; // 1..6
  prompt: string;
  options: string[];
  correctAnswer: string;
  winnerCount: number;
  runnerUp: string;
  runnerUpCount: number;
  gapPct: number;
  pairGapSummary: string;
  takeaway: string;
  isMillionPlusCity?: boolean;
  year?: number;
}

export interface RecordedTrialResult {
  trial: EvaluationTrial;
  responseValue: string;
  isCorrect: boolean;
  elapsedMs: number;
  confidenceRating: number;
  savedToServer: boolean;
}

/** Generate an anonymous participant or session ID (no names, emails, or PII). */
export function generateAnonymousId(prefix = "P"): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const suffix = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `${prefix}-${suffix}`;
}

export function computeGapPct(first: number, second: number): number {
  return first > 0 ? Number((((first - second) / first) * 100).toFixed(2)) : 0;
}

function versionForKey(
  pair: EvaluationPairsResponse["pairs"][PairId],
  key: PairVersionKey
): EvaluationVersionSpec {
  return key === "v1" ? pair.version_1 : pair.version_2;
}

export function buildTrialForSpec(
  pairsPayload: EvaluationPairsResponse,
  pairId: PairId,
  designVariant: "A" | "B",
  versionKey: PairVersionKey,
  presentationOrder: number
): EvaluationTrial {
  const pair = pairsPayload.pairs[pairId];
  const version = versionForKey(pair, versionKey);
  const gapSummary = `${pair.version_1.gap_pct.toFixed(1)}% vs ${pair.version_2.gap_pct.toFixed(1)}% gap (${pair.gap_diff_pp.toFixed(2)} pp diff)`;

  if (pairId === "pie_vs_bar") {
    const designKind: DesignKind = designVariant === "A" ? "pie" : "bar";
    return {
      taskId: `pie_vs_bar_${designKind}_${versionKey}`,
      pairId,
      pairTitle: pair.pair_title,
      designVariant,
      designKind,
      versionKey,
      versionLabel: version.label,
      presentationOrder,
      prompt: `For ${version.label.toLowerCase()}, which crash type had the highest number of reported fatal crashes?`,
      options: pair.options ?? [],
      correctAnswer: version.winner,
      winnerCount: version.winner_count,
      runnerUp: version.runner_up,
      runnerUpCount: version.runner_up_count,
      gapPct: version.gap_pct,
      pairGapSummary: gapSummary,
      takeaway: `Matched fair pair (${gapSummary}). Bar charts use aligned length/position while pie charts rely on angles and areas.`,
      isMillionPlusCity: version.is_million_plus_city,
    };
  }

  if (pairId === "rainbow_vs_viridis") {
    const designKind: DesignKind = designVariant === "A" ? "rainbow" : "viridis";
    return {
      taskId: `rainbow_vs_viridis_${designKind}_${versionKey}`,
      pairId,
      pairTitle: pair.pair_title,
      designVariant,
      designKind,
      versionKey,
      versionLabel: version.label,
      presentationOrder,
      prompt: `In this heatmap, on which weekday did "${version.label}" have the highest count?`,
      options: pair.options ?? [],
      correctAnswer: version.winner,
      winnerCount: version.winner_count,
      runnerUp: version.runner_up,
      runnerUpCount: version.runner_up_count,
      gapPct: version.gap_pct,
      pairGapSummary: gapSummary,
      takeaway: `Matched fair pair (${gapSummary}). Viridis increases luminance uniformly while rainbow introduces false brightness bands.`,
    };
  }

  // point_vs_density
  const designKind: DesignKind = designVariant === "A" ? "point" : "density";
  const states = version.states ?? [version.winner, version.runner_up];
  const year = version.year;
  return {
    taskId: `point_vs_density_${designKind}_${versionKey}`,
    pairId,
    pairTitle: pair.pair_title,
    designVariant,
    designKind,
    versionKey,
    versionLabel: version.label,
    presentationOrder,
    prompt: `Looking at the ${year ?? ""} India map, which of these two states has more reported fatal crashes?`,
    options: states,
    correctAnswer: version.winner,
    winnerCount: version.winner_count,
    runnerUp: version.runner_up,
    runnerUpCount: version.runner_up_count,
    gapPct: version.gap_pct,
    pairGapSummary: gapSummary,
    takeaway: `Matched fair pair (${gapSummary}). Density heatmaps reduce overplotting where many crashes overlap in metro areas.`,
    year,
  };
}

/**
 * Build a 6-trial counterbalanced session from a session counter (0, 1, 2, 3, ...).
 *   even sessionIndex (0, 2, ...) -> A first, then B
 *   odd  sessionIndex (1, 3, ...) -> B first, then A
 * Swaps v1/v2 assignment every 2 sessions and rotates pair order.
 */
export function buildCounterbalancedSession(
  pairsPayload: EvaluationPairsResponse,
  sessionIndex: number
): EvaluationTrial[] {
  const idx = Math.abs(Math.floor(sessionIndex));
  const aFirst = idx % 2 === 0;
  const swapVersions = Math.floor(idx / 2) % 2 === 1;

  const basePairs: PairId[] = ["pie_vs_bar", "rainbow_vs_viridis", "point_vs_density"];
  const shift = idx % basePairs.length;
  const orderedPairs = [...basePairs.slice(shift), ...basePairs.slice(0, shift)];

  const trials: EvaluationTrial[] = [];
  let order = 1;
  for (const pairId of orderedPairs) {
    const firstVariant: "A" | "B" = aFirst ? "A" : "B";
    const secondVariant: "A" | "B" = aFirst ? "B" : "A";
    const firstVersion: PairVersionKey = swapVersions ? "v2" : "v1";
    const secondVersion: PairVersionKey = swapVersions ? "v1" : "v2";

    trials.push(buildTrialForSpec(pairsPayload, pairId, firstVariant, firstVersion, order++));
    trials.push(buildTrialForSpec(pairsPayload, pairId, secondVariant, secondVersion, order++));
  }
  return trials;
}

function escapeCsvCell(value: string | number | boolean): string {
  const text = String(value);
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function sessionResultsToCsv(
  participantId: string,
  sessionId: string,
  sessionIndex: number,
  results: RecordedTrialResult[]
): string {
  const header = [
    "participant_id",
    "session_id",
    "session_index",
    "pair_id",
    "task_id",
    "design_variant",
    "design_kind",
    "version_key",
    "version_label",
    "presentation_order",
    "response_value",
    "correct_answer",
    "gap_pct",
    "is_correct",
    "elapsed_ms",
    "confidence_rating",
    "saved_to_server",
  ];
  const lines = [header.join(",")];
  for (const r of results) {
    lines.push(
      [
        participantId,
        sessionId,
        sessionIndex,
        r.trial.pairId,
        r.trial.taskId,
        r.trial.designVariant,
        r.trial.designKind,
        r.trial.versionKey,
        r.trial.versionLabel,
        r.trial.presentationOrder,
        r.responseValue,
        r.trial.correctAnswer,
        r.trial.gapPct,
        r.isCorrect,
        r.elapsedMs,
        r.confidenceRating,
        r.savedToServer,
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return lines.join("\n") + "\n";
}
