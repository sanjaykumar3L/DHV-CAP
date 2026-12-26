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
  scoreSearchPlace,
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

  it("ranks exact and context-matched locations ahead of unrelated local substrings", () => {
    const localLeh = [
      {
        id: "loc:lehra|punjab",
        label: "Lehra",
        subtitle: "Punjab",
        kind: "location" as const,
        placeType: "locality",
        lon: 75.85,
        lat: 30.71,
        crashes: 1,
      },
      {
        id: "loc:piplehda|uttar pradesh",
        label: "Piplehda",
        subtitle: "Uttar Pradesh",
        kind: "location" as const,
        placeType: "locality",
        lon: 77.65,
        lat: 29.01,
        crashes: 1,
      },
    ];
    const remoteLeh = [
      {
        id: "geo:leh-admin",
        label: "Leh",
        subtitle: "India",
        kind: "geocoded" as const,
        placeType: "administrative",
        lon: 77.6,
        lat: 34.15,
        crashes: 0,
      },
      {
        id: "geo:leh-city",
        label: "Leh",
        subtitle: "Leh district, Ladakh, 194101",
        kind: "geocoded" as const,
        placeType: "city",
        lon: 77.5771,
        lat: 34.1526,
        crashes: 0,
      },
    ];

    const rankedLeh = mergeSearchResults(localLeh, remoteLeh, 8, "Leh");
    // Distinct Leh (city) and Leh (administrative) are both preserved in relevance order, above Lehra and Piplehda.
    expect(rankedLeh.map((p) => `${p.label}:${p.placeType}`)).toEqual([
      "Leh:city",
      "Leh:administrative",
      "Lehra:locality",
      "Piplehda:locality",
    ]);

    // Verify tier ordering directly: exact > exact-with-context > prefix > substring.
    const exactLeh = remoteLeh[1];
    expect(scoreSearchPlace(exactLeh, "Leh")).toBeGreaterThan(scoreSearchPlace(remoteLeh[0], "Leh"));
    expect(scoreSearchPlace(remoteLeh[0], "Leh")).toBeGreaterThan(scoreSearchPlace(localLeh[0], "Leh"));
    expect(scoreSearchPlace(localLeh[0], "Leh")).toBeGreaterThan(scoreSearchPlace(localLeh[1], "Leh"));
    expect(scoreSearchPlace(exactLeh, "Leh, Ladakh")).toBeGreaterThan(
      scoreSearchPlace(localLeh[0], "Leh, Ladakh")
    );
  });

  it("preserves distinct nearby identical-name places while collapsing true duplicates across grid boundaries", () => {
    // Two distinct NH44 segments ~3.3 km apart inside the same 0.1-degree cell must both remain visible.
    const nhSegments = [
      {
        id: "geo:nh44-gumgaon",
        label: "NH44",
        subtitle: "Gumgaon, Nagpur Rural Taluka, Nagpur",
        kind: "geocoded" as const,
        placeType: "trunk",
        lon: 79.041,
        lat: 21.031,
        crashes: 0,
      },
      {
        id: "geo:nh44-rui",
        label: "NH44",
        subtitle: "Rui, Nagpur Rural Taluka, Nagpur",
        kind: "geocoded" as const,
        placeType: "trunk",
        lon: 79.049,
        lat: 21.048,
        crashes: 0,
      },
    ];
    expect(mergeSearchResults([], nhSegments, 8, "NH 44 Nagpur")).toHaveLength(2);

    // Distinct nearby POIs with identical name (~0.8 km apart, different type & subtitle) stay visible.
    const charminarPois = [
      {
        id: "geo:charminar-tourism",
        label: "Charminar",
        subtitle: "Charminar Circle, Laad Bazaar, Khilwat",
        kind: "geocoded" as const,
        placeType: "tourism",
        lon: 78.4747,
        lat: 17.3616,
        crashes: 0,
      },
      {
        id: "geo:charminar-rail",
        label: "Charminar",
        subtitle: "Darul Shifa Road, Alijah Kotla, Purani Haveli",
        kind: "geocoded" as const,
        placeType: "railway",
        lon: 78.481,
        lat: 17.365,
        crashes: 0,
      },
    ];
    expect(mergeSearchResults([], charminarPois, 8, "Charminar").map((p) => p.placeType)).toEqual([
      "tourism",
      "railway",
    ]);

    // True duplicates 0.002 deg (~220 m) apart across a 0.1-deg rounding boundary (34.149 vs 34.151) collapse.
    const boundaryDupes = [
      {
        id: "geo:dup-a",
        label: "Sample Point",
        subtitle: "Area A, India",
        kind: "geocoded" as const,
        placeType: "city",
        lon: 77.549,
        lat: 34.149,
        crashes: 0,
      },
      {
        id: "geo:dup-b",
        label: "Sample Point",
        subtitle: "Area B, India",
        kind: "geocoded" as const,
        placeType: "city",
        lon: 77.551,
        lat: 34.151,
        crashes: 0,
      },
    ];
    expect(mergeSearchResults([], boundaryDupes, 8, "Sample Point")).toHaveLength(1);

    // Cross-source local centroid vs geocoded city within ~2 km collapses to higher-ranked city.
    const crossSource = mergeSearchResults(
      [
        {
          id: "loc:pune",
          label: "Pune",
          subtitle: "Maharashtra",
          kind: "location" as const,
          placeType: "locality",
          lon: 73.8567,
          lat: 18.5204,
          crashes: 10,
        },
      ],
      [
        {
          id: "geo:pune",
          label: "Pune",
          subtitle: "Pune District, Maharashtra, India",
          kind: "geocoded" as const,
          placeType: "city",
          lon: 73.87,
          lat: 18.53,
          crashes: 0,
        },
      ],
      8,
      "Pune"
    );
    expect(crossSource).toHaveLength(1);
    expect(crossSource[0].placeType).toBe("city");
  });

  it("ranks remote exact cities and normalized highways ahead of high-crash partial locals", () => {
    const localMumbai = [
      {
        id: "loc:mumbai naka",
        label: "Mumbai Naka",
        subtitle: "Maharashtra",
        kind: "location" as const,
        placeType: "locality",
        lon: 73.78,
        lat: 19.98,
        crashes: 4,
      },
      {
        id: "loc:mumbai-agra",
        label: "Mumbai-Agra Highway",
        subtitle: "Maharashtra",
        kind: "location" as const,
        placeType: "locality",
        lon: 74.0,
        lat: 20.1,
        crashes: 2,
      },
    ];
    const remoteMumbai = [
      {
        id: "geo:mumbai",
        label: "Mumbai",
        subtitle: "Mumbai Suburban District, Maharashtra, India",
        kind: "geocoded" as const,
        placeType: "city",
        lon: 72.8777,
        lat: 19.076,
        crashes: 0,
      },
    ];
    const rankedMumbai = mergeSearchResults(localMumbai, remoteMumbai, 8, "Mumbai");
    expect(rankedMumbai[0].label).toBe("Mumbai");
    expect(rankedMumbai[1].label).toBe("Mumbai Naka");

    const localChennai = [
      {
        id: "loc:trichy-chennai",
        label: "Trichy-Chennai Highway",
        subtitle: "Tamil Nadu",
        kind: "location" as const,
        placeType: "locality",
        lon: 79.8,
        lat: 12.5,
        crashes: 1,
      },
    ];
    const remoteChennai = [
      {
        id: "geo:chennai",
        label: "Chennai",
        subtitle: "Chennai District, Tamil Nadu, India",
        kind: "geocoded" as const,
        placeType: "city",
        lon: 80.2707,
        lat: 13.0827,
        crashes: 0,
      },
    ];
    expect(mergeSearchResults(localChennai, remoteChennai, 8, "Chennai")[0].label).toBe("Chennai");

    const nhCandidates = [
      {
        id: "geo:nagpur-city",
        label: "Nagpur",
        subtitle: "Maharashtra, India",
        kind: "geocoded" as const,
        placeType: "city",
        lon: 79.0882,
        lat: 21.1458,
        crashes: 0,
      },
      {
        id: "geo:nh44",
        label: "NH44",
        subtitle: "Gumgaon, Nagpur Rural Taluka, Nagpur",
        kind: "geocoded" as const,
        placeType: "trunk",
        lon: 79.05,
        lat: 21.04,
        crashes: 0,
      },
    ];
    expect(mergeSearchResults([], nhCandidates, 8, "NH 44 Nagpur")[0].label).toBe("NH44");

    const mysuruCandidates = [
      {
        id: "geo:mysuru-dist",
        label: "Mysuru District",
        subtitle: "Karnataka, India",
        kind: "geocoded" as const,
        placeType: "state_district",
        lon: 76.6,
        lat: 12.25,
        crashes: 0,
      },
      {
        id: "geo:mysuru-city",
        label: "Mysuru",
        subtitle: "Mysuru District, Karnataka, India",
        kind: "geocoded" as const,
        placeType: "city",
        lon: 76.6394,
        lat: 12.2958,
        crashes: 0,
      },
    ];
    expect(mergeSearchResults([], mysuruCandidates, 8, "Mysuru").map((p) => p.label)).toEqual([
      "Mysuru",
      "Mysuru District",
    ]);
  });

  it("preserves default order when query is empty", () => {
    const local = [
      {
        id: "st:Maharashtra",
        label: "Maharashtra",
        subtitle: "State / UT boundary",
        kind: "state" as const,
        placeType: "state",
        lon: 76,
        lat: 19,
        crashes: 428,
      },
    ];
    const remote = [
      {
        id: "geo:x",
        label: "Alpha",
        subtitle: "India",
        kind: "geocoded" as const,
        placeType: "city",
        lon: 77,
        lat: 28,
        crashes: 0,
      },
    ];
    expect(mergeSearchResults(local, remote, 8, "").map((p) => p.label)).toEqual([
      "Maharashtra",
      "Alpha",
    ]);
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
