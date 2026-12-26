import { describe, expect, it } from "vitest";
import type { StyleSpecification } from "maplibre-gl";
import type { CrashFeature } from "../api/client";
import {
  buildOpenStreetMapUrl,
  buildPlaceIndex,
  computeGeometryBounds,
  computeSearchZoom,
  findFirstLabelLayerId,
  findStateBounds,
  formatApproxCoords,
  getBasemapConfig,
  mergeSearchResults,
  normalizeIndiaHighwayQuery,
  parseNominatimResults,
  sanitizeVectorStyleBoundaries,
  shortenSourceLabel,
} from "./mapBasemap";

const SAMPLE_BOUNDARIES: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { state_ut: "Maharashtra", area_km2: 307713 },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [72.6, 15.6],
            [80.9, 15.6],
            [80.9, 22.0],
            [72.6, 22.0],
            [72.6, 15.6],
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { state_ut: "Ladakh", area_km2: 59146 },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [75.5, 32.5],
            [79.5, 32.5],
            [79.5, 36.0],
            [75.5, 36.0],
            [75.5, 32.5],
          ],
        ],
      },
    },
  ],
};

const SAMPLE_CRASHES: CrashFeature[] = [
  {
    type: "Feature",
    geometry: { type: "Point", coordinates: [73.8567, 18.5204] },
    properties: {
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
      vehicle_1: "Two Wheeler",
      vehicle_object_2: "Truck",
      killed: 1,
      injured: 0,
      fatality_band: "1",
      is_2021_crash: false,
      is_possible_duplicate: false,
      is_proxy_location: false,
      proxy_location_keyword: null,
    },
  },
];

describe("Basemap and interactive map helpers", () => {
  it("switches basemaps cleanly without relying on public tile.openstreetmap.org", () => {
    expect(getBasemapConfig("streets", "light").styleUrl).toContain("openfreemap.org/styles/liberty");
    expect(getBasemapConfig("minimal", "light").styleUrl).toContain("openfreemap.org/styles/positron");
    expect(getBasemapConfig("classic", "light").baseTiles?.[0]).toContain("World_Street_Map");
    expect(getBasemapConfig("streets", "dark").baseTiles?.[0]).toContain("World_Dark_Gray_Base");
    expect(getBasemapConfig("offline", "light").baseTiles).toBeNull();
    expect(getBasemapConfig("offline", "light").styleUrl).toBeNull();
  });

  it("strips conflicting OSM country/disputed borders and finds first label layer", () => {
    const sampleStyle: StyleSpecification = {
      version: 8,
      sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
      layers: [
        { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water" },
        { id: "boundary_2", type: "line", source: "openmaptiles", "source-layer": "boundary" },
        { id: "boundary_disputed", type: "line", source: "openmaptiles", "source-layer": "boundary" },
        { id: "boundary_3", type: "line", source: "openmaptiles", "source-layer": "boundary" },
        { id: "label_city", type: "symbol", source: "openmaptiles", "source-layer": "place" },
      ],
    };
    const sanitized = sanitizeVectorStyleBoundaries(sampleStyle);
    const ids = sanitized.layers.map((l) => l.id);
    expect(ids).not.toContain("boundary_2");
    expect(ids).not.toContain("boundary_disputed");
    const b3 = sanitized.layers.find((l) => l.id === "boundary_3");
    expect(b3 && "minzoom" in b3 ? b3.minzoom : 0).toBe(7);
    expect(findFirstLabelLayerId(sanitized.layers)).toBe("label_city");
  });

  it("computes real GeoJSON bounding boxes and finds states using state_ut", () => {
    expect(findStateBounds(SAMPLE_BOUNDARIES, "maharashtra")).toEqual([
      [72.6, 15.6],
      [80.9, 22.0],
    ]);
    expect(findStateBounds(SAMPLE_BOUNDARIES, "Ladakh")).toEqual([
      [75.5, 32.5],
      [79.5, 36.0],
    ]);
    expect(computeGeometryBounds(null)).toBeNull();
    expect(findStateBounds(SAMPLE_BOUNDARIES, "UnknownState")).toBeNull();
  });

  it("parses India-scoped Nominatim results in [lon, lat] order and chooses proper zoom", () => {
    const parsed = parseNominatimResults([
      {
        place_id: 101,
        name: "Marina Beach",
        display_name: "Marina Beach, Chennai, Tamil Nadu, 600005, India",
        lon: "80.2833328",
        lat: "13.0533969",
        addresstype: "beach",
        boundingbox: ["13.04", "13.06", "80.27", "80.29"],
      },
      {
        place_id: 102,
        name: "Outside India",
        display_name: "London, UK",
        lon: "-0.1276",
        lat: "51.5072",
        addresstype: "city",
      },
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].label).toBe("Marina Beach");
    expect(parsed[0].lon).toBeCloseTo(80.2833, 3);
    expect(parsed[0].lat).toBeCloseTo(13.0534, 3);
    expect(parsed[0].kind).toBe("geocoded");
    expect(parsed[0].bounds).toBeUndefined(); // small beach uses point zoom
    expect(computeSearchZoom(parsed[0])).toBeGreaterThanOrEqual(15);
    expect(computeSearchZoom({ ...parsed[0], placeType: "city" })).toBeCloseTo(11.8, 1);
    expect(computeSearchZoom({ ...parsed[0], placeType: "district" })).toBeCloseTo(9.2, 1);
    expect(computeSearchZoom({ ...parsed[0], placeType: "road" })).toBe(15);

    const local = buildPlaceIndex(SAMPLE_CRASHES, SAMPLE_BOUNDARIES);
    const merged = mergeSearchResults(local, parsed, 8);
    expect(merged.some((p) => p.label === "Marina Beach")).toBe(true);
    expect(merged.some((p) => p.label === "Pune")).toBe(true);
  });

  it("normalizes Indian highway codes universally and maps trunk/motorway zoom levels", () => {
    expect(normalizeIndiaHighwayQuery("NH 44 Nagpur")).toBe("NH44 Nagpur");
    expect(normalizeIndiaHighwayQuery("nh-48 bypass")).toBe("NH48 bypass");
    expect(normalizeIndiaHighwayQuery("SH 12 Kochi")).toBe("SH12 Kochi");
    expect(normalizeIndiaHighwayQuery("NE 1 Expressway")).toBe("NE1 Expressway");
    expect(normalizeIndiaHighwayQuery("India Gate New Delhi")).toBe("India Gate New Delhi");
    expect(
      computeSearchZoom({
        id: "geo:1",
        label: "NH44",
        subtitle: "Nagpur",
        kind: "geocoded",
        placeType: "trunk",
        lon: 79.05,
        lat: 21.02,
        crashes: 0,
      })
    ).toBe(13.5);
    expect(
      computeSearchZoom({
        id: "geo:2",
        label: "Outer Ring Road",
        subtitle: "Hyderabad",
        kind: "geocoded",
        placeType: "motorway",
        lon: 78.35,
        lat: 17.42,
        crashes: 0,
      })
    ).toBe(13.5);
  });

  it("formats approx coords, OSM deep link, and short provenance labels", () => {
    expect(formatApproxCoords(18.5204, 73.8567)).toBe("18.5204°N, 73.8567°E");
    expect(buildOpenStreetMapUrl(18.5204, 73.8567, 15)).toBe(
      "https://www.openstreetmap.org/?mlat=18.52040&mlon=73.85670#map=15/18.52040/73.85670"
    );
    expect(shortenSourceLabel("News Crashes.xlsx (Times of India)")).toBe("News reports");
    expect(shortenSourceLabel("RA2019_A2.csv")).toBe("Official RA2019");
  });
});
