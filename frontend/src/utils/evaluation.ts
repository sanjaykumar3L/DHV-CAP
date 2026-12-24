/** Pure helpers for the Phase 8 Evaluation Lab (CO4).
 *
 * Uses Latin-square counterbalancing so consecutive sessions alternate:
 *   - Which visual design comes first (A vs B)
 *   - Which data version (v1 vs v2) pairs with each design
 * Every pair is computed from real News Crashes.xlsx data via pipeline/eval_pairs.py
 * and verified to satisfy:
 *   1. Different correct answers across versions
 *   2. Clear 1st-to-2nd gap >= 15%: (first - second) / first * 100 >= 15
 *   3. Matched difficulty: |gap_v1 - gap_v2| <= 5 percentage points
 */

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
  runnerUpCount: number;
  gapPct: number;
  takeaway: string;
}

export interface RecordedTrialResult {
  trial: EvaluationTrial;
  responseValue: string;
  isCorrect: boolean;
  elapsedMs: number;
  confidenceRating: number;
  savedToServer: boolean;
}

export const HEATMAP_CRASH_TYPES = [
  "Hit From Back",
  "Fixed Object Collision",
  "Run Off Road",
  "Vehicle Overturn",
];

export const PIE_BAR_CRASH_TYPES = [
  "Hit and Run",
  "Head On Collision",
  "Hit From Back",
  "Others",
  "Fixed Object Collision",
  "Run Off Road",
];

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

export function buildTrialForSpec(
  pairId: PairId,
  designVariant: "A" | "B",
  versionKey: PairVersionKey,
  presentationOrder: number
): EvaluationTrial {
  if (pairId === "pie_vs_bar") {
    const designKind: DesignKind = designVariant === "A" ? "pie" : "bar";
    const isV1 = versionKey === "v1";
    const winner = isV1 ? "Hit and Run" : "Head On Collision";
    const winnerCount = isV1 ? 247 : 514;
    const runnerUpCount = isV1 ? 156 : 318;
    const versionLabel = isV1 ? "Million-plus cities" : "All other places";
    return {
      taskId: `pie_vs_bar_${designKind}_${versionKey}`,
      pairId,
      pairTitle: "Pie Chart vs Bar Chart",
      designVariant,
      designKind,
      versionKey,
      versionLabel,
      presentationOrder,
      prompt: `For ${versionLabel.toLowerCase()}, which crash type had the highest number of reported fatal crashes?`,
      options: ["Hit and Run", "Head On Collision", "Hit From Back", "Others"],
      correctAnswer: winner,
      winnerCount,
      runnerUpCount,
      gapPct: computeGapPct(winnerCount, runnerUpCount),
      takeaway:
        "Matched fair pair (36.8% vs 38.1% gap; 1.3 pp difference). Bar charts use aligned length/position while pie charts rely on angles and areas.",
    };
  }

  if (pairId === "rainbow_vs_viridis") {
    const designKind: DesignKind = designVariant === "A" ? "rainbow" : "viridis";
    const isV1 = versionKey === "v1";
    const rowLabel = isV1 ? "Hit From Back" : "Fixed Object Collision";
    const winner = isV1 ? "Wednesday" : "Sunday";
    const winnerCount = isV1 ? 68 : 53;
    const runnerUpCount = isV1 ? 57 : 45;
    return {
      taskId: `rainbow_vs_viridis_${designKind}_${versionKey}`,
      pairId,
      pairTitle: "Rainbow vs Viridis Heatmap",
      designVariant,
      designKind,
      versionKey,
      versionLabel: rowLabel,
      presentationOrder,
      prompt: `In this heatmap, on which weekday did "${rowLabel}" have the highest count?`,
      options: ["Monday", "Wednesday", "Saturday", "Sunday"],
      correctAnswer: winner,
      winnerCount,
      runnerUpCount,
      gapPct: computeGapPct(winnerCount, runnerUpCount),
      takeaway:
        "Matched fair pair (16.2% vs 15.1% gap; 1.1 pp difference). Viridis increases luminance uniformly while rainbow introduces false brightness bands.",
    };
  }

  // point_vs_density
  const designKind: DesignKind = designVariant === "A" ? "point" : "density";
  const isV1 = versionKey === "v1";
  const year = isV1 ? 2022 : 2023;
  const options = isV1 ? ["Uttar Pradesh", "Rajasthan"] : ["Madhya Pradesh", "Karnataka"];
  const winner = isV1 ? "Uttar Pradesh" : "Madhya Pradesh";
  const winnerCount = isV1 ? 156 : 105;
  const runnerUpCount = isV1 ? 110 : 74;
  return {
    taskId: `point_vs_density_${designKind}_${versionKey}`,
    pairId,
    pairTitle: "Point Map vs Density Heatmap",
    designVariant,
    designKind,
    versionKey,
    versionLabel: `${year} (${options[0]} vs ${options[1]})`,
    presentationOrder,
    prompt: `Looking at the ${year} India map, which of these two states has more reported fatal crashes?`,
    options,
    correctAnswer: winner,
    winnerCount,
    runnerUpCount,
    gapPct: computeGapPct(winnerCount, runnerUpCount),
    takeaway:
      "Matched fair pair (29.5% vs 29.5% gap; 0.03 pp difference). Density heatmaps reduce overplotting where many crashes overlap in metro areas.",
  };
}

/**
 * Build a 6-trial counterbalanced session from a session counter (0, 1, 2, 3, ...).
 *   even sessionIndex (0, 2, ...) -> A first, then B
 *   odd  sessionIndex (1, 3, ...) -> B first, then A
 * Swaps v1/v2 assignment every 2 sessions and rotates pair order.
 */
export function buildCounterbalancedSession(sessionIndex: number): EvaluationTrial[] {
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

    trials.push(buildTrialForSpec(pairId, firstVariant, firstVersion, order++));
    trials.push(buildTrialForSpec(pairId, secondVariant, secondVersion, order++));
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
