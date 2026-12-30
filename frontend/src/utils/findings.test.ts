import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILTERS,
  filtersToApiQuery,
  hasActiveFilters,
  searchParamsToFilters,
  type CrashFeatureProperties,
} from "../api/client";
import { formatVictimMode } from "./display";
import {
  categoryShareTitle,
  fatalityBandFinding,
  fatalityShareTitle,
  genderFinding,
  groupSecondVarCategories,
  headOnComparisonSummary,
  heatmapTopPairTitle,
  morthTopBarTitle,
  rankedTopTitle,
  roadTypeFinding,
  stateReportsFinding,
  stateShareTitle,
  strikingObjectFinding,
  topCategoryFinding,
  victimModeFinding,
  weekdayFinding,
} from "./findings";

const SAMPLE_ROWS: CrashFeatureProperties[] = [
  {
    s_no: 1,
    crash_date: "2023-05-01",
    crash_month: "May",
    crash_weekday: "Monday",
    state: "Maharashtra",
    spatial_state: "Maharashtra",
    spatial_state_match: true,
    location: "Pune",
    is_million_plus_city: true,
    road_type: "OR",
    crash_type: "Hit and Run",
    vehicle_1: "Pedestrian",
    vehicle_object_2: "Truck",
    killed: 1,
    injured: 0,
    fatality_band: "1",
    is_2021_crash: false,
    is_possible_duplicate: false,
    is_proxy_location: false,
    proxy_location_keyword: null,
  },
  {
    s_no: 2,
    crash_date: "2023-05-02",
    crash_month: "May",
    crash_weekday: "Tuesday",
    state: "Uttar Pradesh",
    spatial_state: "Uttar Pradesh",
    spatial_state_match: true,
    location: "Agra",
    is_million_plus_city: false,
    road_type: "NH",
    crash_type: "Head On Collision",
    vehicle_1: "Car",
    vehicle_object_2: "Nil",
    killed: 5,
    injured: 2,
    fatality_band: "4+",
    is_2021_crash: false,
    is_possible_duplicate: false,
    is_proxy_location: false,
    proxy_location_keyword: null,
  },
  {
    s_no: 3,
    crash_date: "2023-05-03",
    crash_month: "May",
    crash_weekday: "Wednesday",
    state: "Maharashtra",
    spatial_state: "Maharashtra",
    spatial_state_match: true,
    location: "Mumbai",
    is_million_plus_city: true,
    road_type: "SH",
    crash_type: "Head On Collision",
    vehicle_1: "Nil",
    vehicle_object_2: "Bus",
    killed: 2,
    injured: 1,
    fatality_band: "2-3",
    is_2021_crash: false,
    is_possible_duplicate: false,
    is_proxy_location: false,
    proxy_location_keyword: null,
  },
];

describe("URL filter helpers", () => {
  it("serializes and parses active filters cleanly", () => {
    const filters = {
      ...DEFAULT_FILTERS,
      state: "Tamil Nadu",
      road_type: "NH",
      exclude_duplicates: true,
      include_2021: false,
    };
    const qs = filtersToApiQuery(filters);
    const parsed = searchParamsToFilters(new URLSearchParams(qs));
    expect(parsed).toEqual(filters);
    expect(hasActiveFilters(filters)).toBe(true);
    expect(hasActiveFilters(DEFAULT_FILTERS)).toBe(false);
  });
});

describe("Computed one-line findings", () => {
  it("handles populated and empty distributions", () => {
    expect(fatalityBandFinding([])).toContain("No fatal crash");
    expect(
      fatalityBandFinding([
        { label: "1", count: 1442, share_pct: 49.76 },
        { label: "2-3", count: 937, share_pct: 32.33 },
      ])
    ).toContain("1-fatality");

    expect(
      topCategoryFinding(
        [
          { label: "NH", count: 961, share_pct: 33.16 },
          { label: "OR", count: 1457, share_pct: 50.28 },
        ],
        "road type"
      )
    ).toContain("OR");

    expect(
      weekdayFinding([
        { label: "Monday", count: 400, share_pct: 14.0 },
        { label: "Sunday", count: 450, share_pct: 16.0 },
      ])
    ).toContain("Sunday");
  });

  it("computes dynamic fatality-vs-death share, road medians, and news-report caveats", () => {
    const fb = fatalityBandFinding(
      [
        { label: "1", count: 1, share_pct: 33.3 },
        { label: "2-3", count: 1, share_pct: 33.3 },
        { label: "4+", count: 1, share_pct: 33.3 },
      ],
      SAMPLE_ROWS
    );
    expect(fb).toContain("12.5% of deaths"); // 1 of 8 total killed
    expect(fb).toContain("62.5% of deaths"); // 5 of 8 total killed
    expect(fb).toContain("Fatal news reports only");

    const rt = roadTypeFinding(SAMPLE_ROWS, [{ label: "OR", count: 1, share_pct: 33.3 }]);
    expect(rt).toContain("Other roads: med 1");
    expect(rt).toContain("National highway: med 5");
    expect(rt).toContain("road length & traffic");

    expect(stateReportsFinding(SAMPLE_ROWS, "treemap")).toContain("News reports, not road risk");
    expect(stateReportsFinding(SAMPLE_ROWS, "top10")).toContain("Top 2 of 2 states/UTs hold 100.0%");
    expect(stateReportsFinding(SAMPLE_ROWS, "top10")).not.toContain("Maharashtra leads");
    expect(stateReportsFinding(SAMPLE_ROWS, "top10")).toContain("not road risk");
  });

  it("formats Vehicle 1 Nil as Not specified and notes pedestrians and missing values", () => {
    expect(formatVictimMode("Nil")).toBe("Not specified");
    expect(formatVictimMode("Pedestrian")).toBe("Pedestrian");

    const vm = victimModeFinding(
      [
        { label: "Two Wheeler", count: 1124, share_pct: 38.8 },
        { label: "Pedestrian", count: 465, share_pct: 16.0 },
      ],
      2898
    );
    expect(vm).toContain("Pedestrians: 465 (16.0%)");

    const so = strikingObjectFinding(
      [
        { label: "Truck", count: 905, share_pct: 31.2 },
        { label: "Nil", count: 251, share_pct: 8.7 },
        { label: "Unidentified", count: 194, share_pct: 6.7 },
      ],
      2898
    );
    expect(so).toContain("No other object: 251 (8.7%)");
    expect(so).toContain("Unidentified: 194 (6.7%)");

    const gd = genderFinding([
      { label: "Male", count: 1722, share_pct: 59.4 },
      { label: "Both", count: 561, share_pct: 19.4 },
      { label: "(not available)", count: 263, share_pct: 9.1 },
    ]);
    expect(gd).toContain("Both (multi-victim)");
    expect(gd).toContain("missing values kept");
  });

  it("computes dynamic chart titles with neutral fallbacks for empty and tied inputs", () => {
    expect(fatalityShareTitle([])).toBe("Fatality band shares");
    expect(fatalityShareTitle(SAMPLE_ROWS)).toContain("4+ killed: 33.3% of crashes, 62.5% of deaths");

    expect(rankedTopTitle([], "Neutral", "crashes")).toBe("Neutral");
    expect(
      rankedTopTitle(
        [
          { label: "A", count: 10 },
          { label: "B", count: 10 },
        ],
        "Neutral",
        "crashes"
      )
    ).toBe("Neutral");
    expect(
      rankedTopTitle(
        [
          { label: "A", count: 15 },
          { label: "B", count: 5 },
        ],
        "Neutral",
        "crashes"
      )
    ).toContain("A leads with 15 crashes (75.0%)");
    // Truncated slice must divide by the full filtered total, not just displayed items
    expect(
      rankedTopTitle(
        [
          { label: "Head On Collision", count: 642 },
          { label: "Hit and Run", count: 510 },
        ],
        "Neutral",
        "crashes",
        2898
      )
    ).toBe("Head On Collision leads with 642 crashes (22.2%)");

    expect(stateShareTitle([])).toBe("Reported fatal crashes by state / UT");
    expect(stateShareTitle(SAMPLE_ROWS)).toContain("Maharashtra leads with 2 reports");

    expect(heatmapTopPairTitle(0, [])).toBe("Victim's Mode vs Striking Vehicle / Object");
    expect(heatmapTopPairTitle(12, [{ v1: "Car", v2: "Truck" }])).toBe(
      "Car × Truck leads reported pairs (12 crashes)"
    );
    expect(
      heatmapTopPairTitle(12, [
        { v1: "Car", v2: "Truck" },
        { v1: "Bus", v2: "Tree" },
      ])
    ).toContain("2 pairs tied at 12");

    // Groups with n < 30 must be excluded; fewer than 2 qualifying -> neutral title
    expect(
      categoryShareTitle(
        [
          { label: "NH", total: 10, targetCount: 4 },
          { label: "OR", total: 20, targetCount: 4 },
        ],
        "4+ killed",
        "Neutral share"
      )
    ).toBe("Neutral share");
    expect(
      categoryShareTitle(
        [
          { label: "NH", total: 29, targetCount: 25 },
          { label: "SH", total: 35, targetCount: 7 },
        ],
        "4+ killed",
        "Neutral share"
      )
    ).toBe("Neutral share");

    // Qualifying groups tied (0 pp diff < 3 pp) -> "similar" wording instead of winner
    expect(
      categoryShareTitle(
        [
          { label: "NH", total: 40, targetCount: 10 },
          { label: "OR", total: 40, targetCount: 10 },
        ],
        "4+ killed",
        "Neutral share"
      )
    ).toBe("NH and OR have similar 4+ killed shares (25.0% vs 25.0%)");

    // Top two differ by < 3 percentage points (2.2 pp) -> say they are similar
    expect(
      categoryShareTitle(
        [
          { label: "State highway", total: 200, targetCount: 45 }, // 22.5%
          { label: "National highway", total: 200, targetCount: 41 }, // 20.5% (2.0 pp gap)
          { label: "Other roads", total: 200, targetCount: 20 }, // 10.0%
        ],
        "Head On Collision",
        "Neutral share"
      )
    ).toBe(
      "State highway and National highway have similar Head On Collision shares (22.5% vs 20.5%)"
    );

    // Top two differ by exactly 3.0 pp -> names the higher share
    expect(
      categoryShareTitle(
        [
          { label: "NH", total: 100, targetCount: 23 }, // 23.0%
          { label: "OR", total: 100, targetCount: 20 }, // 20.0%
        ],
        "4+ killed",
        "Neutral share"
      )
    ).toBe("NH has the highest 4+ killed share (23.0%)");

    // Small group with higher % does not beat qualifying groups (n >= 30)
    expect(
      categoryShareTitle(
        [
          { label: "Tiny", total: 5, targetCount: 5 },
          { label: "NH", total: 30, targetCount: 12 },
          { label: "OR", total: 50, targetCount: 10 },
        ],
        "4+ killed",
        "Neutral share"
      )
    ).toBe("NH has the highest 4+ killed share (40.0%)");

    // headOnComparisonSummary: neutral when either group has < 30 crashes
    const smallRes = headOnComparisonSummary(SAMPLE_ROWS);
    expect(smallRes.canCompare).toBe(false);
    expect(smallRes.sentence).toContain("at least 30 crashes are needed");

    // headOnComparisonSummary: < 3 pp difference says "similar"
    const makeHeadOn = (road_type: "NH" | "OR" | "SH", total: number, fourPlus: number) =>
      Array.from({ length: total }, (_, idx) => ({
        ...SAMPLE_ROWS[1],
        s_no: 1000 + idx,
        road_type,
        crash_type: "Head On Collision",
        fatality_band: (idx < fourPlus ? "4+" : "1") as "4+" | "1",
      }));
    const similarRes = headOnComparisonSummary([
      ...makeHeadOn("NH", 100, 22), // 22.0%
      ...makeHeadOn("OR", 100, 20), // 20.0%
    ]);
    expect(similarRes.canCompare).toBe(true);
    expect(similarRes.isSimilar).toBe(true);
    expect(similarRes.sentence).toContain("similar");
    expect(similarRes.sentence).toContain("22.0%, 22 of 100");
    expect(similarRes.sentence).toContain("20.0%, 20 of 100");

    // headOnComparisonSummary: >= 3 pp difference states the higher share with counts
    const clearRes = headOnComparisonSummary([
      ...makeHeadOn("NH", 50, 18), // 36.0%
      ...makeHeadOn("OR", 50, 9), // 18.0%
    ]);
    expect(clearRes.canCompare).toBe(true);
    expect(clearRes.isSimilar).toBe(false);
    expect(clearRes.sentence).toContain("more common on National highways (36.0%, 18 of 50)");
    expect(clearRes.sentence).toContain("Other roads (18.0%, 9 of 50)");

    // headOnComparisonSummary: State highways similar to National highways (< 3 pp gap)
    const shCloseRes = headOnComparisonSummary([
      ...makeHeadOn("NH", 50, 18), // 36.0%
      ...makeHeadOn("SH", 50, 17), // 34.0%
      ...makeHeadOn("OR", 50, 9), // 18.0%
    ]);
    expect(shCloseRes.sentence).toContain(
      "State highways are similar to National highways (34.0%, 17 of 50)"
    );

    // headOnComparisonSummary: State highways >= 3 pp above National highways
    const shHighRes = headOnComparisonSummary([
      ...makeHeadOn("NH", 50, 18), // 36.0%
      ...makeHeadOn("SH", 50, 21), // 42.0%
      ...makeHeadOn("OR", 50, 9), // 18.0%
    ]);
    expect(shHighRes.sentence).toContain("State highways are highest (42.0%, 21 of 50)");

    expect(morthTopBarTitle([], "2025", "deaths", "Neutral MoRTH")).toBe("Neutral MoRTH");
    expect(
      morthTopBarTitle(
        [
          { label: "Over-speeding", value: 70 },
          { label: "Others", value: 30 },
        ],
        "2025",
        "deaths",
        "Neutral MoRTH"
      )
    ).toBe("Over-speeding accounts for 70.0% of 2025 deaths");
  });

  it("groups second-variable categories > 6 into Remaining label without colliding with existing labels", () => {
    // 6 or fewer categories -> untouched, no remainder bucket
    const sixVals = ["A", "A", "B", "C", "D", "E", "F"];
    const g6 = groupSecondVarCategories(sixVals, 6);
    expect(g6.otherLabel).toBeNull();
    expect(g6.labels).toHaveLength(6);
    expect(g6.mapCategory("F")).toBe("F");

    // 8 categories with default label -> top 6 + "Remaining categories" summing to 100%
    const eightVals = [
      "A", "A", "A", "A",
      "B", "B", "B",
      "C", "C", "C",
      "D", "D",
      "E", "E",
      "F", "F",
      "G",
      "H",
    ];
    const g8 = groupSecondVarCategories(eightVals, 6);
    expect(g8.otherLabel).toBe("Remaining categories");
    expect(g8.labels).toEqual(["A", "B", "C", "D", "E", "F", "Remaining categories"]);
    expect(g8.mapCategory("G")).toBe("Remaining categories");
    expect(g8.mapCategory("H")).toBe("Remaining categories");
    const bucketedTotal = g8.labels.reduce(
      (sum, lbl) => sum + eightVals.filter((v) => g8.mapCategory(v) === lbl).length,
      0
    );
    expect(bucketedTotal).toBe(eightVals.length);

    // Variable-specific label ("Remaining types") + existing "Others" does not collide
    const withExistingOthers = [
      "Others", "Others", "Others", "Others",
      "B", "B", "B",
      "C", "C", "C",
      "D", "D",
      "E", "E",
      "F", "F",
      "G",
      "H",
    ];
    const gTypes = groupSecondVarCategories(withExistingOthers, 6, "Remaining types");
    expect(gTypes.otherLabel).toBe("Remaining types");
    expect(new Set(gTypes.labels).size).toBe(7);
    expect(gTypes.labels).toContain("Others");
    expect(gTypes.labels).toContain("Remaining types");
    expect(gTypes.mapCategory("Others")).toBe("Others");
    expect(gTypes.mapCategory("G")).toBe("Remaining types");

    // Existing "Remaining types" in top 6 -> avoids collision using "Remaining (grouped)"
    const withClash = [
      "Remaining types", "Remaining types", "Remaining types", "Remaining types",
      "B", "B", "B",
      "C", "C", "C",
      "D", "D",
      "E", "E",
      "F", "F",
      "G",
      "H",
    ];
    const gClash = groupSecondVarCategories(withClash, 6, "Remaining types");
    expect(gClash.otherLabel).toBe("Remaining (grouped)");
    expect(new Set(gClash.labels).size).toBe(7);
    expect(gClash.labels).toContain("Remaining types");
    expect(gClash.labels).toContain("Remaining (grouped)");
    expect(gClash.mapCategory("Remaining types")).toBe("Remaining types");
    expect(gClash.mapCategory("G")).toBe("Remaining (grouped)");
    expect(gClash.mapCategory("H")).toBe("Remaining (grouped)");
    const clashTotal = gClash.labels.reduce(
      (sum, lbl) => sum + withClash.filter((v) => gClash.mapCategory(v) === lbl).length,
      0
    );
    expect(clashTotal).toBe(withClash.length);
  });
});
