import { describe, expect, it } from "vitest";
import {
  buildCounterbalancedSession,
  computeGapPct,
  generateAnonymousId,
  sessionResultsToCsv,
  type PairId,
} from "./evaluation";

describe("Evaluation Lab helpers (fair paired tasks)", () => {
  it("generates anonymous participant and session IDs", () => {
    expect(generateAnonymousId("P")).toMatch(/^P-[A-Z0-9]{6}$/);
    expect(generateAnonymousId("S")).toMatch(/^S-[A-Z0-9]{6}$/);
  });

  it("alternates which design comes first and swaps versions across sessions", () => {
    const s0 = buildCounterbalancedSession(0);
    const s1 = buildCounterbalancedSession(1);
    const s2 = buildCounterbalancedSession(2);
    const s3 = buildCounterbalancedSession(3);

    expect(s0[0].designVariant).toBe("A");
    expect(s0[1].designVariant).toBe("B");
    expect(s1[0].designVariant).toBe("B");
    expect(s1[1].designVariant).toBe("A");
    expect(s2[0].designVariant).toBe("A");
    expect(s3[0].designVariant).toBe("B");

    expect(s0[0].versionKey).toBe("v1");
    expect(s2[0].versionKey).toBe("v2");
  });

  it("enforces different answers, >=15% gap, and similar gaps (<=5pp) for every pair", () => {
    const session = buildCounterbalancedSession(0);
    const pairs: PairId[] = ["pie_vs_bar", "rainbow_vs_viridis", "point_vs_density"];

    for (const pairId of pairs) {
      const [t1, t2] = session.filter((t) => t.pairId === pairId);
      expect(t1.versionKey).not.toBe(t2.versionKey);
      expect(t1.correctAnswer).not.toBe(t2.correctAnswer);

      const g1 = computeGapPct(t1.winnerCount, t1.runnerUpCount);
      const g2 = computeGapPct(t2.winnerCount, t2.runnerUpCount);
      expect(g1).toBeGreaterThanOrEqual(15);
      expect(g2).toBeGreaterThanOrEqual(15);
      expect(Math.abs(g1 - g2)).toBeLessThanOrEqual(5);
    }
  });

  it("exports clean session CSV with gap metadata", () => {
    const [trial] = buildCounterbalancedSession(0);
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
