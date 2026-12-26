import { describe, expect, it } from "vitest";
import {
  buildChoroplethDetailRows,
  buildClusterDetailRows,
  formatClusterTooltipData,
  formatPolygonOverlapWarning,
  getChoroplethStateName,
} from "./mapTooltips";

describe("Map tooltip and detail formatters", () => {
  it("reads real cluster fields from backend data_store.py", () => {
    const clusterProps = {
      cluster_id: 3,
      crashes: 124,
      killed: 238,
      injured: 310,
      proxy_locations_in_cluster: 4,
      dominant_spatial_state: "Maharashtra",
      most_common_location: "Pune",
    };

    const tip = formatClusterTooltipData(clusterProps);
    expect(tip.title).toBe("Cluster #3");
    expect(tip.location).toBe("Pune");
    expect(tip.state).toBe("Maharashtra");
    expect(tip.crashes).toBe("124");
    expect(tip.killed).toBe("238");

    const rows = buildClusterDetailRows(clusterProps);
    expect(rows.find((r) => r.label === "Most common area")?.value).toBe("Pune");
    expect(rows.find((r) => r.label === "Total killed")?.value).toBe("238");
    expect(rows.find((r) => r.label === "State / UT")?.value).toBe("Maharashtra");
  });

  it("handles missing cluster location cleanly without undefined", () => {
    const tip = formatClusterTooltipData({ cluster_id: 9, crashes: 12, killed: 15 });
    expect(tip.location).toBe("Area not specified");
    expect(tip.killed).toBe("15");
    expect(tip.title).not.toContain("undefined");
  });

  it("reads real choropleth_name and active metric/year fields from GeoJSON", () => {
    const choroProps = {
      choropleth_name: "Tamil Nadu",
      is_combined_boundary: false,
      accidents_2019: 57228,
      share_2019: 12.75,
      rate_per_lakh_pop_2019: 75.5,
    };

    expect(getChoroplethStateName(choroProps)).toBe("Tamil Nadu");

    const rows = buildChoroplethDetailRows(
      choroProps,
      "Rate per lakh population",
      2019,
      "rate_per_lakh_pop_2019"
    );
    expect(rows[0]).toEqual({ label: "State / UT", value: "Tamil Nadu" });
    expect(rows[1]).toEqual({ label: "Rate per lakh population (2019)", value: "75.5" });
    expect(rows[2]).toEqual({ label: "Total accidents (2019)", value: "57,228" });
    expect(rows[3]).toEqual({ label: "National share (2019)", value: "12.75%" });
    expect(rows.some((r) => r.label.includes("choropleth_name"))).toBe(false);
  });

  it("includes combined boundary note for DNH+DD or J&K+Ladakh", () => {
    const choroProps = {
      choropleth_name: "Dadra and Nagar Haveli and Daman and Diu",
      is_combined_boundary: true,
      rate_note: "Combined using counts only; rates not averaged.",
      rate_per_lakh_pop_2019: null,
    };

    const rows = buildChoroplethDetailRows(
      choroProps,
      "Rate per lakh population",
      2019,
      "rate_per_lakh_pop_2019"
    );
    expect(rows.find((r) => r.label === "Rate per lakh population (2019)")?.value).toBe(
      "Not available"
    );
    expect(rows.find((r) => r.label === "Boundary note")?.value).toContain("counts only");
  });

  it("formats explicit polygon overlap warning for Yanam without claiming independent verification", () => {
    expect(
      formatPolygonOverlapWarning({
        state: "Andhra Pradesh",
        spatial_state: "Andhra Pradesh",
        has_polygon_overlap: false,
        overlapping_states: null,
      })
    ).toBeNull();

    const msg = formatPolygonOverlapWarning({
      state: "Andhra Pradesh",
      spatial_state: "Andhra Pradesh",
      has_polygon_overlap: true,
      overlapping_states: "Andhra Pradesh, Puducherry",
    });
    expect(msg).not.toBeNull();
    expect(msg).toContain("Andhra Pradesh");
    expect(msg).toContain("Puducherry");
    expect(msg).toContain("source-reported state");
    expect(msg?.toLowerCase()).toContain("not independent geographic verification");
  });
});
