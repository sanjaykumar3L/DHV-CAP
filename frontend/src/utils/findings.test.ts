import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILTERS,
  filtersToApiQuery,
  hasActiveFilters,
  searchParamsToFilters,
} from "../api/client";
import {
  fatalityBandFinding,
  topCategoryFinding,
  weekdayFinding,
} from "./findings";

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
});
