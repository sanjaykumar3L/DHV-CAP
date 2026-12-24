import { describe, expect, it } from "vitest";
import type { EvaluationPairsResponse } from "../api/client";
import {
  buildCounterbalancedSession,
  computeGapPct,
  generateAnonymousId,
  sessionResultsToCsv,
  type PairId,
} from "./evaluation";

// Unit-test fixture matching the /api/evaluation/pairs schema (real data fairness
// is enforced against data/processed/evaluation_pairs.json by tests/test_phase8_evaluation.py).
const samplePairsPayload: EvaluationPairsResponse = {
  generated_at_utc: "2026-01-01T00:00:00+00:00",
  source: "Unit test fixture",
  gap_formula: "(first - second) / first * 100",
  rules: {
    min_gap_pct: 15.0,
    max_gap_diff_pp: 5.0,
    require_different_answers: true,
  },
  pairs: {
    pie_vs_bar: {
      pair_title: "Pie Chart vs Bar Chart",
      crash_types: ["Cat A", "Cat B", "Cat C", "Cat D"],
      options: ["Cat A", "Cat B", "Cat C", "Cat D"],
      version_1: {
        version_id: "v1",
        label: "Group 1",
        is_million_plus_city: true,
        sample_size: 200,
        winner: "Cat A",
        winner_count: 100,
        runner_up: "Cat B",
        runner_up_count: 65,
        gap_pct: 35.0,
      },
      version_2: {
        version_id: "v2",
        label: "Group 2",
        is_million_plus_city: false,
        sample_size: 300,
        winner: "Cat B",
        winner_count: 120,
        runner_up: "Cat A",
        runner_up_count: 76,
        gap_pct: 36.67,
      },
      gap_diff_pp: 1.67,
      different_answers: true,
    },
    rainbow_vs_viridis: {
      pair_title: "Rainbow vs Viridis Heatmap",
      heatmap_rows: ["Row 1", "Row 2"],
      options: ["Monday", "Wednesday", "Saturday", "Sunday"],
      version_1: {
        version_id: "row1",
        label: "Row 1",
        sample_size: 400,
        winner: "Wednesday",
        winner_count: 60,
        runner_up: "Saturday",
        runner_up_count: 48,
        gap_pct: 20.0,
      },
      version_2: {
        version_id: "row2",
        label: "Row 2",
        sample_size: 400,
        winner: "Sunday",
        winner_count: 50,
        runner_up: "Monday",
        runner_up_count: 41,
        gap_pct: 18.0,
      },
      gap_diff_pp: 2.0,
      different_answers: true,
    },
    point_vs_density: {
      pair_title: "Point Map vs Density Heatmap",
      version_1: {
        version_id: "m1",
        label: "2022 (State X vs State Y)",
        year: 2022,
        states: ["State X", "State Y"],
        sample_size: 500,
        winner: "State X",
        winner_count: 140,
        runner_up: "State Y",
        runner_up_count: 100,
        gap_pct: 28.57,
      },
      version_2: {
        version_id: "m2",
        label: "2023 (State P vs State Q)",
        year: 2023,
        states: ["State P", "State Q"],
        sample_size: 500,
        winner: "State P",
        winner_count: 100,
        runner_up: "State Q",
        runner_up_count: 72,
        gap_pct: 28.0,
      },
      gap_diff_pp: 0.57,
      different_answers: true,
    },
  },
};

describe("Evaluation Lab helpers (API-driven fair paired tasks)", () => {
  it("generates anonymous participant and session IDs", () => {
    expect(generateAnonymousId("P")).toMatch(/^P-[A-Z0-9]{6}$/);
    expect(generateAnonymousId("S")).toMatch(/^S-[A-Z0-9]{6}$/);
  });

  it("alternates which design comes first and swaps versions across sessions", () => {
    const s0 = buildCounterbalancedSession(samplePairsPayload, 0);
    const s1 = buildCounterbalancedSession(samplePairsPayload, 1);
    const s2 = buildCounterbalancedSession(samplePairsPayload, 2);
    const s3 = buildCounterbalancedSession(samplePairsPayload, 3);

    expect(s0[0].designVariant).toBe("A");
    expect(s0[1].designVariant).toBe("B");
    expect(s1[0].designVariant).toBe("B");
    expect(s1[1].designVariant).toBe("A");
    expect(s2[0].designVariant).toBe("A");
    expect(s3[0].designVariant).toBe("B");

    expect(s0[0].versionKey).toBe("v1");
    expect(s2[0].versionKey).toBe("v2");
  });

  it("builds trials strictly from the API payload with different answers and matched >=15% gaps", () => {
    const session = buildCounterbalancedSession(samplePairsPayload, 0);
    const pairs: PairId[] = ["pie_vs_bar", "rainbow_vs_viridis", "point_vs_density"];

    for (const pairId of pairs) {
      const [t1, t2] = session.filter((t) => t.pairId === pairId);
      expect(t1.versionKey).not.toBe(t2.versionKey);
      expect(t1.correctAnswer).not.toBe(t2.correctAnswer);
      expect(t1.options).toContain(t1.correctAnswer);
      expect(t2.options).toContain(t2.correctAnswer);

      const g1 = computeGapPct(t1.winnerCount, t1.runnerUpCount);
      const g2 = computeGapPct(t2.winnerCount, t2.runnerUpCount);
      expect(g1).toBeGreaterThanOrEqual(15);
      expect(g2).toBeGreaterThanOrEqual(15);
      expect(Math.abs(g1 - g2)).toBeLessThanOrEqual(5);
    }
  });

  it("exports clean session CSV with gap metadata", () => {
    const [trial] = buildCounterbalancedSession(samplePairsPayload, 0);
    const csv = sessionResultsToCsv("P-TEST01", "S-TEST01", 0, [
      {
        trial,
        responseValue: trial.correctAnswer,
        isCorrect: true,
        elapsedMs: 3120,
        confidenceRating: 4,
        savedToServer: false,
      },
    ]);
    const lines = csv.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("gap_pct");
    expect(lines[1]).toContain("P-TEST01");
  });
});
