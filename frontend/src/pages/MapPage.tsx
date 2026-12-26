import { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { LayerSpecification, SourceSpecification, StyleSpecification } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";

maplibregl.setWorkerUrl(workerUrl);

import {
  fetchBoundaries,
  fetchChoropleth,
  fetchCrashes,
  fetchHotspots,
  hasActiveFilters,
  type BoundariesResponse,
  type ChoroplethResponse,
  type CrashesGeoJsonResponse,
  type CrashFeatureProperties,
  type HotspotsResponse,
  type PrimaryFilters,
} from "../api/client";
import { ExternalLinkIcon, SearchIcon } from "../components/Icons";
import { useResolvedTheme } from "../components/ThemeSelect";
import {
  formatFatalityBand,
  formatRoadType,
  formatStrikingObject,
  formatVictimMode,
  getSemanticColors,
  type ResolvedTheme,
  type SemanticColors,
} from "../utils/display";
import { geocodeIndiaPlace } from "../utils/geocoding";
import {
  BASEMAP_OPTIONS,
  buildOpenStreetMapUrl,
  buildPlaceIndex,
  computeGeometryBounds,
  computeSearchZoom,
  ESRI_ATTRIBUTION,
  findFirstLabelLayerId,
  findStateBounds,
  formatApproxCoords,
  getBasemapConfig,
  mergeSearchResults,
  scoreSearchPlace,
  OFFLINE_ATTRIBUTION,
  sanitizeVectorStyleBoundaries,
  type BasemapId,
  type SearchPlace,
} from "../utils/mapBasemap";
import {
  buildChoroplethDetailRows,
  buildClusterDetailRows,
  formatClusterTooltipData,
  formatPolygonOverlapWarning,
  getChoroplethStateName,
} from "../utils/mapTooltips";

interface MapPageProps {
  filters: PrimaryFilters;
  onFilterState?: (stateName: string) => void;
  onNavigate?: (pageId: string) => void;
}

type LayerMode = "points" | "density" | "clusters" | "choropleth";

const CHOROPLETH_METRICS = [
  { id: "rate_per_lakh_pop", label: "Rate / lakh pop." },
  { id: "accidents", label: "Total accidents" },
  { id: "share", label: "National share (%)" },
  { id: "rate_per_10k_veh", label: "Rate / 10k vehicles" },
  { id: "rate_per_10k_km", label: "Rate / 10k km (2016–18)" },
];

const INDIA_BOUNDS: [[number, number], [number, number]] = [
  [67.5, 6.0],
  [98.0, 37.6],
];

const EMPTY_FC: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

const vectorStyleCache = new Map<string, StyleSpecification>();

async function loadSanitizedVectorStyle(url: string): Promise<StyleSpecification> {
  const cached = vectorStyleCache.get(url);
  if (cached) return cached;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Vector style HTTP ${res.status}`);
  const raw = (await res.json()) as StyleSpecification;
  const sanitized = sanitizeVectorStyleBoundaries(raw);
  vectorStyleCache.set(url, sanitized);
  return sanitized;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function setVisibility(map: maplibregl.Map, layerId: string, visible: boolean) {
  if (map.getLayer(layerId)) {
    map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
  }
}

function singlePointFc(coords: [number, number] | null): GeoJSON.FeatureCollection {
  if (!coords) return EMPTY_FC;
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: coords },
        properties: {},
      },
    ],
  };
}

function buildStateHighlightFilters(stateName: string): {
  dim: maplibregl.FilterSpecification;
  selected: maplibregl.FilterSpecification;
} {
  const target = stateName.trim().toLowerCase();
  if (!target) {
    return {
      dim: ["==", ["get", "state_ut"], "__none__"],
      selected: ["==", ["get", "state_ut"], "__none__"],
    };
  }
  return {
    dim: ["!=", ["downcase", ["coalesce", ["get", "state_ut"], ""]], target],
    selected: ["==", ["downcase", ["coalesce", ["get", "state_ut"], ""]], target],
  };
}

function buildChoroplethFillExpression(
  choropleth: ChoroplethResponse | null,
  isDark: boolean
): maplibregl.ExpressionSpecification | string {
  if (!choropleth) return isDark ? "#334155" : "#cbd5e1";
  const activeField = choropleth.value_field;
  const numericVals = choropleth.rows
    .map((r) => r[activeField])
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const maxVal = numericVals.length ? Math.max(...numericVals) : 1;
  return [
    "case",
    ["==", ["typeof", ["get", activeField]], "number"],
    [
      "interpolate",
      ["linear"],
      ["get", activeField],
      0, "#ffffcc",
      maxVal * 0.25, "#a1dab4",
      maxVal * 0.5, "#41b6c4",
      maxVal * 0.75, "#2c7fb8",
      maxVal, "#253494",
    ],
    isDark ? "#334155" : "#cbd5e1",
  ] as unknown as maplibregl.ExpressionSpecification;
}

interface ComposeStyleArgs {
  baseVectorStyle: StyleSpecification | null;
  basemap: BasemapId;
  theme: ResolvedTheme;
  mode: LayerMode;
  groupPoints: boolean;
  tileFailed: boolean;
  colors: SemanticColors;
  stateFilter: string;
  indiaData: GeoJSON.FeatureCollection;
  crashesData: GeoJSON.FeatureCollection;
  clustersData: GeoJSON.FeatureCollection;
  choropleth: ChoroplethResponse | null;
  selectedCoords: [number, number] | null;
  searchCoords: [number, number] | null;
}

function composeMapStyle(args: ComposeStyleArgs): StyleSpecification {
  const {
    baseVectorStyle,
    basemap,
    theme,
    mode,
    groupPoints,
    tileFailed,
    colors,
    stateFilter,
    indiaData,
    crashesData,
    clustersData,
    choropleth,
    selectedCoords,
    searchCoords,
  } = args;

  const isDark = theme === "dark";
  const isVector = Boolean(baseVectorStyle) && !tileFailed;
  const stateFilters = buildStateHighlightFilters(stateFilter);
  const showGrouped = mode === "points" && groupPoints;
  const showRaw = mode === "points" && !groupPoints;
  const choroData = (choropleth?.geojson as GeoJSON.FeatureCollection | undefined) ?? EMPTY_FC;

  const sources: Record<string, SourceSpecification> = {
    ...(isVector && baseVectorStyle?.sources ? baseVectorStyle.sources : {}),
    india: { type: "geojson", data: indiaData },
    "crashes-raw": { type: "geojson", data: crashesData },
    "crashes-grouped": {
      type: "geojson",
      data: crashesData,
      cluster: true,
      clusterMaxZoom: 9,
      clusterRadius: 38,
    },
    clusters: { type: "geojson", data: clustersData },
    choro: { type: "geojson", data: choroData },
    "selected-crash": { type: "geojson", data: singlePointFc(selectedCoords) },
    "search-pin": { type: "geojson", data: singlePointFc(searchCoords) },
  };

  let showRasterTiles = false;
  let rasterLabelTiles: string[] | null = null;
  let rasterBaseLayer: LayerSpecification | null = null;

  if (!isVector && basemap !== "offline" && !tileFailed) {
    const cfg = getBasemapConfig(basemap, theme);
    // Avoid doubled city labels in light Classic raster Density/Choropleth modes.
    const useGrayBase =
      !isDark && basemap === "classic" && (mode === "choropleth" || mode === "density");
    const baseTiles = useGrayBase
      ? [
          "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
        ]
      : cfg.baseTiles;
    const labelTiles = useGrayBase
      ? [
          "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
        ]
      : cfg.labelTiles;

    if (baseTiles) {
      showRasterTiles = true;
      sources["basemap-base"] = {
        type: "raster",
        tiles: baseTiles,
        tileSize: cfg.tileSize,
        attribution: cfg.attribution || ESRI_ATTRIBUTION,
      };
      rasterBaseLayer = {
        id: "basemap-base-layer",
        type: "raster",
        source: "basemap-base",
        paint: { "raster-opacity": mode === "choropleth" ? 0.92 : 0.96 },
      };
      if (labelTiles && (mode === "choropleth" || mode === "density" || isDark)) {
        rasterLabelTiles = labelTiles;
        sources["basemap-labels"] = {
          type: "raster",
          tiles: labelTiles,
          tileSize: cfg.tileSize,
        };
      }
    }
  } else if (!isVector && (basemap === "offline" || tileFailed)) {
    sources.india = {
      type: "geojson",
      data: indiaData,
      attribution: OFFLINE_ATTRIBUTION,
    } as SourceSpecification;
  }

  const hasTiles = isVector || showRasterTiles;
  const strokeClr = isDark ? "#0f172a" : "#ffffff";
  const indiaLineClr = isDark
    ? hasTiles ? "#94a3b8" : "#475569"
    : hasTiles ? "#334155" : "#64748b";

  const underlayLayers: LayerSpecification[] = [
    {
      id: "india-fill",
      type: "fill",
      source: "india",
      layout: { visibility: mode === "choropleth" ? "none" : "visible" },
      paint: {
        "fill-color": isDark ? "#172033" : "#f8fafc",
        "fill-opacity": hasTiles ? 0.06 : 1,
      },
    },
    {
      id: "india-dim-fill",
      type: "fill",
      source: "india",
      filter: stateFilters.dim,
      layout: { visibility: mode === "choropleth" ? "none" : "visible" },
      paint: {
        "fill-color": isDark ? "#020617" : "#64748b",
        "fill-opacity": hasTiles ? 0.24 : 0.14,
      },
    },
    {
      id: "india-selected-fill",
      type: "fill",
      source: "india",
      filter: stateFilters.selected,
      layout: { visibility: mode === "choropleth" ? "none" : "visible" },
      paint: {
        "fill-color": isDark ? "#38bdf8" : "#0f766e",
        "fill-opacity": 0.09,
      },
    },
    {
      id: "choro-fill",
      type: "fill",
      source: "choro",
      layout: { visibility: mode === "choropleth" ? "visible" : "none" },
      paint: {
        "fill-color": buildChoroplethFillExpression(choropleth, isDark) as never,
        "fill-opacity": hasTiles ? 0.62 : 0.9,
      },
    },
    {
      id: "choro-line",
      type: "line",
      source: "choro",
      layout: { visibility: mode === "choropleth" ? "visible" : "none" },
      paint: {
        "line-color": isDark ? "#cbd5e1" : "#334155",
        "line-width": 1.1,
      },
    },
    {
      id: "india-line",
      type: "line",
      source: "india",
      layout: { visibility: mode === "choropleth" ? "none" : "visible" },
      paint: {
        "line-color": indiaLineClr,
        "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.0, 9, 1.6],
        "line-opacity": hasTiles ? 0.72 : 1,
      },
    },
    {
      id: "india-selected-line",
      type: "line",
      source: "india",
      filter: stateFilters.selected,
      layout: { visibility: mode === "choropleth" ? "none" : "visible" },
      paint: {
        "line-color": isDark ? "#38bdf8" : "#0f766e",
        "line-width": ["interpolate", ["linear"], ["zoom"], 4, 2.2, 9, 3.0],
        "line-opacity": 0.95,
      },
    },
    {
      id: "crash-heat",
      type: "heatmap",
      source: "crashes-raw",
      layout: { visibility: mode === "density" ? "visible" : "none" },
      paint: {
        "heatmap-weight": 1,
        "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 4, 0.45, 9, 0.95, 13, 1.3],
        "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 4, 14, 9, 22, 13, 28],
        "heatmap-opacity": 0.72,
        "heatmap-color": [
          "interpolate",
          ["linear"],
          ["heatmap-density"],
          0, "rgba(0,0,0,0)",
          0.2, "#99f6e4",
          0.45, "#2dd4bf",
          0.7, "#5b5091",
          0.88, "#6d28d9",
          1, "#701a75",
        ],
      },
    },
  ];

  const overlayLayers: LayerSpecification[] = [
    // Auto-grouped crash bubbles (zoom-dependent clustering)
    {
      id: "grouped-circles",
      type: "circle",
      source: "crashes-grouped",
      filter: ["has", "point_count"],
      layout: { visibility: showGrouped ? "visible" : "none" },
      paint: {
        "circle-color": colors.crashes,
        "circle-opacity": 0.8,
        "circle-stroke-width": 1.8,
        "circle-stroke-color": strokeClr,
        "circle-radius": [
          "step",
          ["get", "point_count"],
          11, 20, 15, 75, 20, 200, 26,
        ],
      },
    },
    {
      id: "grouped-counts",
      type: "symbol",
      source: "crashes-grouped",
      filter: ["has", "point_count"],
      layout: {
        visibility: showGrouped ? "visible" : "none",
        "text-field": ["get", "point_count_abbreviated"],
        ...(isVector ? { "text-font": ["Noto Sans Regular"] } : {}),
        "text-size": 11,
        "text-allow-overlap": true,
      },
      paint: { "text-color": "#ffffff" },
    },
    {
      id: "grouped-points",
      type: "circle",
      source: "crashes-grouped",
      filter: ["!", ["has", "point_count"]],
      layout: { visibility: showGrouped ? "visible" : "none" },
      paint: {
        "circle-radius": [
          "interpolate", ["linear"], ["zoom"],
          4, ["match", ["get", "fatality_band"], "4+", 4.4, "2-3", 3.3, 2.6],
          9, ["match", ["get", "fatality_band"], "4+", 7.2, "2-3", 5.8, 4.6],
          14, ["match", ["get", "fatality_band"], "4+", 11.0, "2-3", 9.0, 7.5],
        ],
        "circle-color": [
          "match", ["get", "fatality_band"],
          "4+", colors.fatalityBand["4+"],
          "2-3", colors.fatalityBand["2-3"],
          colors.fatalityBand["1"],
        ],
        "circle-opacity": ["interpolate", ["linear"], ["zoom"], 4, 0.65, 10, 0.88],
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 4, 0.7, 11, 1.6],
        "circle-stroke-color": strokeClr,
        "circle-stroke-opacity": 0.94,
      },
    },
    // Raw ungrouped points (when user disables auto-grouping)
    {
      id: "crash-points",
      type: "circle",
      source: "crashes-raw",
      layout: { visibility: showRaw ? "visible" : "none" },
      paint: {
        "circle-radius": [
          "interpolate", ["linear"], ["zoom"],
          4, ["match", ["get", "fatality_band"], "4+", 4.4, "2-3", 3.3, 2.5],
          9, ["match", ["get", "fatality_band"], "4+", 7.0, "2-3", 5.5, 4.4],
          14, ["match", ["get", "fatality_band"], "4+", 10.5, "2-3", 8.5, 7.0],
        ],
        "circle-color": [
          "match", ["get", "fatality_band"],
          "4+", colors.fatalityBand["4+"],
          "2-3", colors.fatalityBand["2-3"],
          colors.fatalityBand["1"],
        ],
        "circle-opacity": ["interpolate", ["linear"], ["zoom"], 4, 0.58, 10, 0.86],
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 4, 0.6, 11, 1.5],
        "circle-stroke-color": strokeClr,
        "circle-stroke-opacity": 0.92,
      },
    },
    // DBSCAN city-level clusters
    {
      id: "cluster-circles",
      type: "circle",
      source: "clusters",
      layout: { visibility: mode === "clusters" ? "visible" : "none" },
      paint: {
        "circle-radius": [
          "interpolate", ["linear"], ["get", "crashes"],
          5, 9, 30, 14, 90, 21, 200, 28,
        ],
        "circle-color": colors.crashes,
        "circle-opacity": 0.78,
        "circle-stroke-width": 2,
        "circle-stroke-color": isDark ? "#f8fafc" : "#ffffff",
      },
    },
    {
      id: "cluster-labels",
      type: "symbol",
      source: "clusters",
      layout: {
        visibility: mode === "clusters" ? "visible" : "none",
        "text-field": ["to-string", ["get", "crashes"]],
        ...(isVector ? { "text-font": ["Noto Sans Regular"] } : {}),
        "text-size": 11,
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": "#ffffff",
        "text-halo-color": "rgba(15, 23, 42, 0.45)",
        "text-halo-width": 0.8,
      },
    },
    // Distinct selected-crash highlight ring (never uses fatality-band hues)
    {
      id: "selected-crash-ring",
      type: "circle",
      source: "selected-crash",
      paint: {
        "circle-radius": 14,
        "circle-color": "rgba(15, 118, 110, 0.16)",
        "circle-stroke-color": isDark ? "#2dd4bf" : "#0f766e",
        "circle-stroke-width": 2.6,
      },
    },
    // Temporary geographic search marker (teal pin distinct from fatality colors)
    {
      id: "search-pin-halo",
      type: "circle",
      source: "search-pin",
      paint: {
        "circle-radius": 15,
        "circle-color": isDark ? "rgba(45, 212, 191, 0.24)" : "rgba(15, 118, 110, 0.18)",
        "circle-stroke-color": isDark ? "#5eead4" : "#0f766e",
        "circle-stroke-width": 1.6,
      },
    },
    {
      id: "search-pin-dot",
      type: "circle",
      source: "search-pin",
      paint: {
        "circle-radius": 6.5,
        "circle-color": isDark ? "#2dd4bf" : "#0f766e",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2.2,
      },
    },
  ];

  // Compose final layer list preserving readable basemap labels above fills/heatmaps!
  if (isVector && baseVectorStyle) {
    const baseLayers = [...(baseVectorStyle.layers ?? [])];
    const firstLabelId = findFirstLabelLayerId(baseLayers);
    const splitIdx = firstLabelId ? baseLayers.findIndex((l) => l.id === firstLabelId) : -1;
    const layers =
      splitIdx >= 0
        ? [
            ...baseLayers.slice(0, splitIdx),
            ...underlayLayers,
            ...baseLayers.slice(splitIdx),
            ...overlayLayers,
          ]
        : [...baseLayers, ...underlayLayers, ...overlayLayers];

    return {
      version: 8,
      sprite: baseVectorStyle.sprite,
      glyphs: baseVectorStyle.glyphs,
      sources,
      layers,
    };
  }

  const layers: LayerSpecification[] = [
    { id: "bg", type: "background", paint: { "background-color": isDark ? "#0b1220" : "#e6f0fa" } },
    ...(rasterBaseLayer ? [rasterBaseLayer] : []),
    ...underlayLayers,
    ...(rasterLabelTiles
      ? [
          {
            id: "basemap-labels-layer",
            type: "raster" as const,
            source: "basemap-labels",
            paint: { "raster-opacity": mode === "density" ? 0.92 : 0.96 },
          },
        ]
      : []),
    ...overlayLayers,
  ];

  return {
    version: 8,
    sources,
    layers,
  };
}

export function MapPage({ filters, onFilterState }: MapPageProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const searchPopupRef = useRef<maplibregl.Popup | null>(null);
  const mapReadyRef = useRef<boolean>(false);
  const prevStateFilterRef = useRef<string>(filters.state);
  const appliedStyleKeyRef = useRef<string>("");

  const theme = useResolvedTheme();
  const colors = useMemo(() => getSemanticColors(theme), [theme]);

  const [mode, setMode] = useState<LayerMode>("points");
  const [basemap, setBasemap] = useState<BasemapId>("streets");
  const [groupPoints, setGroupPoints] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [tileFailed, setTileFailed] = useState(false);
  const [styleFallbackNotice, setStyleFallbackNotice] = useState<string | null>(null);

  const [boundaries, setBoundaries] = useState<BoundariesResponse | null>(null);
  const [crashes, setCrashes] = useState<CrashesGeoJsonResponse | null>(null);
  const [hotspots, setHotspots] = useState<HotspotsResponse | null>(null);
  const [choropleth, setChoropleth] = useState<ChoroplethResponse | null>(null);

  const [epsKm, setEpsKm] = useState<number>(15);
  const [minSamples, setMinSamples] = useState<number>(10);
  const [chMetric, setChMetric] = useState<string>("rate_per_lakh_pop");
  const [chYear, setChYear] = useState<number>(2019);

  const [selectedCrash, setSelectedCrash] = useState<CrashFeatureProperties | null>(null);
  const [selectedCoords, setSelectedCoords] = useState<[number, number] | null>(null);
  const [selectedState, setSelectedState] = useState<Record<string, unknown> | null>(null);
  const [searchPin, setSearchPin] = useState<SearchPlace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(4.2);

  // Geographic search state (instant local index + explicit-submit backend geocoding proxy)
  const searchAbortRef = useRef<AbortController | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [remoteResults, setRemoteResults] = useState<SearchPlace[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchNote, setSearchNote] = useState<string | null>(null);
  const [submittedQuery, setSubmittedQuery] = useState<string | null>(null);

  // Refs so persistent single-instance listeners and atomic style swaps always read fresh state.
  const activeFieldRef = useRef<string>("");
  const chMetricRef = useRef<string>(chMetric);
  const chYearRef = useRef<number>(chYear);
  const basemapRef = useRef<BasemapId>(basemap);
  const modeRef = useRef<LayerMode>(mode);
  const groupPointsRef = useRef<boolean>(groupPoints);
  const stateFilterRef = useRef<string>(filters.state);
  const boundariesDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY_FC);
  const crashesDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY_FC);
  const clustersDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY_FC);
  const choroplethRef = useRef<ChoroplethResponse | null>(null);
  const selectedCoordsRef = useRef<[number, number] | null>(null);
  const searchPinRef = useRef<SearchPlace | null>(null);
  const colorsRef = useRef<SemanticColors>(colors);

  activeFieldRef.current = choropleth?.value_field ?? "";
  chMetricRef.current = chMetric;
  chYearRef.current = chYear;
  basemapRef.current = basemap;
  modeRef.current = mode;
  groupPointsRef.current = groupPoints;
  stateFilterRef.current = filters.state;
  boundariesDataRef.current = boundaries?.geojson ?? EMPTY_FC;
  crashesDataRef.current = (crashes as unknown as GeoJSON.FeatureCollection | null) ?? EMPTY_FC;
  clustersDataRef.current = hotspots
    ? {
        type: "FeatureCollection",
        features: hotspots.clusters.map((c) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [c.centroid_lon, c.centroid_lat] },
          properties: c,
        })),
      }
    : EMPTY_FC;
  choroplethRef.current = choropleth;
  selectedCoordsRef.current = selectedCoords;
  searchPinRef.current = searchPin;
  colorsRef.current = colors;

  const placeIndex = useMemo(
    () => buildPlaceIndex(crashes?.features ?? [], boundaries?.geojson ?? null),
    [crashes, boundaries]
  );

  const localSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return placeIndex.slice(0, 6);
    return placeIndex
      .filter(
        (p) => p.label.toLowerCase().includes(q) || p.subtitle.toLowerCase().includes(q)
      )
      .map((p, index) => ({ p, index, score: scoreSearchPlace(p, q) }))
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, 6)
      .map((entry) => entry.p);
  }, [placeIndex, searchQuery]);

  const searchSuggestions = useMemo(
    () => mergeSearchResults(localSuggestions, remoteResults, 8, searchQuery),
    [localSuggestions, remoteResults, searchQuery]
  );

  // Abort any in-flight geocoding lookup on unmount (never auto-search on typing).
  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const submitSearch = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setSearchOpen(true);
      setSearchNote("Enter a state, district, city, road, or landmark.");
      return;
    }
    if (trimmed.length < 3) {
      setSearchOpen(true);
      setRemoteResults([]);
      setSubmittedQuery(null);
      setSearchNote("Enter at least 3 characters to search India locations.");
      return;
    }
    const normalizedKey = trimmed.toLowerCase();
    // If results for this exact submitted query are already displayed, pressing submit flies to top match.
    if (submittedQuery === normalizedKey && !searchBusy && searchSuggestions[0]) {
      flyToPlace(searchSuggestions[0]);
      return;
    }
    if (searchPin && trimmed === searchPin.label) {
      setSearchOpen(false);
      return;
    }

    searchAbortRef.current?.abort();
    const ctrl = new AbortController();
    searchAbortRef.current = ctrl;
    setSearchOpen(true);
    setSearchBusy(true);
    setSearchNote(null);
    setSubmittedQuery(normalizedKey);
    try {
      const res = await geocodeIndiaPlace(trimmed, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setRemoteResults(res.results);
      if (res.error) {
        setSearchNote(res.error);
      } else if (res.results.length === 0 && localSuggestions.length === 0) {
        setSearchNote("No matching India locations found.");
      } else {
        setSearchNote(null);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setSearchNote("Offline or search unavailable. Showing local matches.");
    } finally {
      if (!ctrl.signal.aborted) setSearchBusy(false);
      if (searchAbortRef.current === ctrl) searchAbortRef.current = null;
    }
  };

  const topJumpItems = useMemo(() => {
    if (mode === "clusters" && hotspots?.clusters?.length) {
      return hotspots.clusters.slice(0, 5).map((c) => ({
        id: `cl-${c.cluster_id}`,
        title: c.most_common_location || `Cluster #${c.cluster_id}`,
        subtitle: c.dominant_spatial_state,
        count: c.crashes,
        lon: c.centroid_lon,
        lat: c.centroid_lat,
        zoom: 11.2,
      }));
    }
    return placeIndex
      .filter((p) => p.kind === "location")
      .slice(0, 5)
      .map((p) => ({
        id: p.id,
        title: p.label,
        subtitle: p.subtitle,
        count: p.crashes,
        lon: p.lon,
        lat: p.lat,
        zoom: 12.5,
      }));
  }, [mode, hotspots, placeIndex]);

  const liveStats = useMemo(() => {
    if (mode === "choropleth" && choropleth) {
      const f = choropleth.value_field;
      const vals = choropleth.rows
        .map((r) => r[f])
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const min = vals.length ? Math.min(...vals) : null;
      const max = vals.length ? Math.max(...vals) : null;
      return {
        label1: "Areas",
        val1: String(choropleth.record_count),
        label2: "With data",
        val2: String(vals.length),
        min,
        max,
      };
    }
    if (mode === "clusters" && hotspots) {
      return {
        label1: "Clusters",
        val1: String(hotspots.cluster_count),
        label2: "Clustered",
        val2: hotspots.clustered_crashes.toLocaleString(),
        min: null,
        max: null,
      };
    }
    const feats = crashes?.features ?? [];
    const totalKilled = feats.reduce((s, f) => s + (Number(f.properties.killed) || 0), 0);
    return {
      label1: "Crashes",
      val1: feats.length.toLocaleString(),
      label2: "Killed",
      val2: totalKilled.toLocaleString(),
      min: null,
      max: null,
    };
  }, [mode, choropleth, hotspots, crashes]);

  // Track browser fullscreen state so map resizes cleanly.
  useEffect(() => {
    const onFsChange = () => {
      const active = document.fullscreenElement === wrapperRef.current;
      setIsFullscreen(active);
      setTimeout(() => mapRef.current?.resize(), 120);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    const target = wrapperRef.current;
    if (!target) return;
    try {
      if (document.fullscreenElement === target) {
        await document.exitFullscreen();
      } else {
        await target.requestFullscreen();
      }
    } catch {
      setIsFullscreen((prev) => {
        const next = !prev;
        setTimeout(() => mapRef.current?.resize(), 120);
        return next;
      });
    }
  };

  const clearSearchPin = () => {
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    setSearchPin(null);
    setSearchQuery("");
    setRemoteResults([]);
    setSubmittedQuery(null);
    setSearchBusy(false);
    setSearchNote(null);
    const prevPopup = searchPopupRef.current;
    searchPopupRef.current = null;
    prevPopup?.remove();
  };

  const flyToPlace = (place: SearchPlace) => {
    const map = mapRef.current;
    if (!map) return;
    setSearchPin(place);
    setSearchQuery(place.label);
    setSearchOpen(false);
    setSelectedCrash(null);
    setSelectedCoords(null);

    if (place.bounds) {
      map.fitBounds(place.bounds, {
        padding: 40,
        maxZoom: place.kind === "state" ? 8.5 : 13,
        duration: 750,
      });
    } else {
      map.flyTo({
        center: [place.lon, place.lat],
        zoom: computeSearchZoom(place),
        duration: 750,
      });
    }

    // Clear ref BEFORE remove() so old popup's synchronous "close" event does not clear the new pin.
    const prevPopup = searchPopupRef.current;
    searchPopupRef.current = null;
    prevPopup?.remove();

    const kindTag =
      place.kind === "state"
        ? "Official boundary"
        : place.kind === "geocoded"
          ? "Geocoded place (Nominatim)"
          : "Reported crash area";
    const popup = new maplibregl.Popup({
      closeButton: true,
      closeOnClick: false,
      offset: 14,
      maxWidth: "240px",
    })
      .setLngLat([place.lon, place.lat])
      .setHTML(
        `<div style="font-size:11px;line-height:1.4;">` +
          `<strong>${escapeHtml(place.label)}</strong><br>` +
          `<span style="opacity:0.8">${escapeHtml(place.subtitle)}</span><br>` +
          `<span style="opacity:0.7">${escapeHtml(kindTag)} · ${escapeHtml(formatApproxCoords(place.lat, place.lon))}</span>` +
          `</div>`
      )
      .addTo(map);
    searchPopupRef.current = popup;
    popup.on("close", () => {
      if (searchPopupRef.current === popup) {
        searchPopupRef.current = null;
        setSearchPin(null);
      }
    });
  };

  const zoomToPoint = (lon: number, lat: number, zoom = 12.5) => {
    mapRef.current?.flyTo({ center: [lon, lat], zoom, duration: 700 });
  };

  // Data fetching effects (completely decoupled from map instance lifecycle)
  useEffect(() => {
    let cancelled = false;
    fetchBoundaries()
      .then((res) => {
        if (!cancelled) setBoundaries(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load boundaries.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchCrashes(filters, 3000)
      .then((res) => {
        if (!cancelled) setCrashes(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load crashes.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filters]);

  useEffect(() => {
    if (mode !== "clusters") return;
    let cancelled = false;
    setLoading(true);
    fetchHotspots(
      epsKm,
      minSamples,
      filters.exclude_proxy_locations,
      filters.exclude_duplicates,
      filters.include_2021
    )
      .then((res) => {
        if (!cancelled) setHotspots(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to compute clusters.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    mode,
    epsKm,
    minSamples,
    filters.exclude_proxy_locations,
    filters.exclude_duplicates,
    filters.include_2021,
  ]);

  useEffect(() => {
    if (mode !== "choropleth") return;
    const safeYear = chMetric === "rate_per_10k_km" && chYear === 2019 ? 2018 : chYear;
    if (safeYear !== chYear) {
      setChYear(safeYear);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchChoropleth(chMetric, safeYear, true)
      .then((res) => {
        if (!cancelled) setChoropleth(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load choropleth.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, chMetric, chYear]);

  // 1) MOUNT EFFECT: Create MapLibre instance ONCE, bind all listeners ONCE, clean up on unmount.
  useEffect(() => {
    const el = mapDivRef.current;
    if (!el) return;

    const initialStyle = composeMapStyle({
      baseVectorStyle: null,
      basemap: "offline",
      theme,
      mode: modeRef.current,
      groupPoints: groupPointsRef.current,
      tileFailed: false,
      colors: colorsRef.current,
      stateFilter: stateFilterRef.current,
      indiaData: boundariesDataRef.current,
      crashesData: crashesDataRef.current,
      clustersData: clustersDataRef.current,
      choropleth: choroplethRef.current,
      selectedCoords: selectedCoordsRef.current,
      searchCoords: searchPinRef.current ? [searchPinRef.current.lon, searchPinRef.current.lat] : null,
    });
    appliedStyleKeyRef.current = "bootstrap-offline";

    const map = new maplibregl.Map({
      container: el,
      style: initialStyle,
      bounds: INDIA_BOUNDS,
      fitBoundsOptions: { padding: 14 },
      doubleClickZoom: true,
      attributionControl: { compact: false },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      maxWidth: "260px",
    });
    const wrapTip = (html: string) => `<div style="font-size:11px;line-height:1.4;">${html}</div>`;

    map.on("zoomend", () => {
      setZoomLevel(Number(map.getZoom().toFixed(1)));
    });

    // Graceful tile-error handling (never crashes map; stops retrying and falls back cleanly)
    map.on("error", (ev) => {
      const evObj = ev as unknown as { sourceId?: string; error?: { status?: number } };
      const sid = evObj.sourceId ?? "";
      if (
        basemapRef.current !== "offline" &&
        (sid === "basemap-base" || sid === "basemap-labels" || sid === "openmaptiles" || sid === "ne2_shaded")
      ) {
        setTileFailed(true);
      }
    });

    const handlePointHover = (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      map.getCanvas().style.cursor = "pointer";
      const p = f.properties as unknown as CrashFeatureProperties;
      popup
        .setLngLat(e.lngLat)
        .setHTML(
          wrapTip(
            `<strong>${escapeHtml(p.location)}</strong> · ${escapeHtml(p.state)}<br>` +
              `${escapeHtml(p.crash_date)} · ${escapeHtml(formatRoadType(p.road_type))}<br>` +
              `${escapeHtml(p.crash_type)} · <strong>${escapeHtml(p.killed)} killed</strong>`
          )
        )
        .addTo(map);
    };
    const handlePointLeave = () => {
      map.getCanvas().style.cursor = "";
      popup.remove();
    };
    const handlePointClick = (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      setSelectedCrash(f.properties as unknown as CrashFeatureProperties);
      if (f.geometry?.type === "Point") {
        const [lon, lat] = f.geometry.coordinates;
        setSelectedCoords([lon, lat]);
        map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 11.5), duration: 600 });
      }
      setSelectedState(null);
    };

    for (const lid of ["crash-points", "grouped-points"]) {
      map.on("mousemove", lid, handlePointHover);
      map.on("mouseleave", lid, handlePointLeave);
      map.on("click", lid, handlePointClick);
    }

    // Grouped bubble hover & click-to-expand
    map.on("mousemove", "grouped-circles", (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      map.getCanvas().style.cursor = "pointer";
      const count = Number(f.properties.point_count ?? 0);
      popup
        .setLngLat(e.lngLat)
        .setHTML(
          wrapTip(
            `<strong>${count.toLocaleString()} reported crashes</strong><br>` +
              `<span style="opacity:0.75">Click to zoom in &amp; separate</span>`
          )
        )
        .addTo(map);
    });
    map.on("mouseleave", "grouped-circles", handlePointLeave);
    map.on("click", "grouped-circles", async (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      const clusterId = f?.properties?.cluster_id;
      if (clusterId === undefined || f?.geometry?.type !== "Point") return;
      const src = map.getSource("crashes-grouped") as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      try {
        const zoom = await src.getClusterExpansionZoom(Number(clusterId));
        const [lon, lat] = f.geometry.coordinates;
        map.easeTo({ center: [lon, lat], zoom: Math.max(zoom, map.getZoom() + 1.5), duration: 550 });
      } catch {
        // Source updated mid-click.
      }
    });

    // DBSCAN cluster hover & click
    map.on("mousemove", "cluster-circles", (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      map.getCanvas().style.cursor = "pointer";
      const tip = formatClusterTooltipData(f.properties as Record<string, unknown>);
      const locLine = tip.state ? `${tip.location}, ${tip.state}` : tip.location;
      popup
        .setLngLat(e.lngLat)
        .setHTML(
          wrapTip(
            `<strong>${escapeHtml(tip.title)}</strong> (${escapeHtml(locLine)})<br>` +
              `${escapeHtml(tip.crashes)} crashes · <strong>${escapeHtml(tip.killed)} killed</strong><br>` +
              `<span style="opacity:0.75">Click to zoom in</span>`
          )
        )
        .addTo(map);
    });
    map.on("mouseleave", "cluster-circles", handlePointLeave);
    map.on("click", "cluster-circles", (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      const props = f.properties as Record<string, unknown>;
      setSelectedState(props);
      setSelectedCrash(null);
      setSelectedCoords(null);
      const lon = Number(props.centroid_lon);
      const lat = Number(props.centroid_lat);
      if (Number.isFinite(lon) && Number.isFinite(lat)) {
        map.flyTo({ center: [lon, lat], zoom: 11.2, duration: 700 });
      }
    });

    // Choropleth hover & click
    map.on("mousemove", "choro-fill", (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      map.getCanvas().style.cursor = "pointer";
      const p = f.properties as Record<string, unknown>;
      const stateName = getChoroplethStateName(p);
      const rawVal = p[activeFieldRef.current];
      const metricId = chMetricRef.current;
      const metricLabel = CHOROPLETH_METRICS.find((m) => m.id === metricId)?.label ?? metricId;
      const valText =
        typeof rawVal === "number" && Number.isFinite(rawVal)
          ? rawVal.toLocaleString(undefined, { maximumFractionDigits: 2 })
          : "Not available";
      popup
        .setLngLat(e.lngLat)
        .setHTML(
          wrapTip(
            `<strong>${escapeHtml(stateName)}</strong><br>` +
              `${escapeHtml(metricLabel)} (${chYearRef.current}): <strong>${escapeHtml(valText)}</strong>`
          )
        )
        .addTo(map);
    });
    map.on("mouseleave", "choro-fill", handlePointLeave);
    map.on("click", "choro-fill", (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      setSelectedState(f.properties as Record<string, unknown>);
      setSelectedCrash(null);
      setSelectedCoords(null);
      const b = computeGeometryBounds(f.geometry as GeoJSON.Geometry);
      if (b) map.fitBounds(b, { padding: 36, maxZoom: 8.5, duration: 650 });
    });

    const onResize = () => map.resize();
    window.addEventListener("resize", onResize);
    map.on("load", () => {
      mapReadyRef.current = true;
    });
    mapRef.current = map;

    return () => {
      window.removeEventListener("resize", onResize);
      popup.remove();
      searchPopupRef.current?.remove();
      searchPopupRef.current = null;
      mapReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
    // Intentionally mounted once — all updates flow through targeted effects below!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2) BASEMAP / THEME STYLE EFFECT: Atomic style swap preserving exact camera & all data.
  //    Only triggers on basemap/theme/tileFailed changes (or Classic light raster density/choropleth).
  const needsClassicGrayVariant =
    theme === "light" &&
    basemap === "classic" &&
    !tileFailed &&
    (mode === "choropleth" || mode === "density");
  const styleKey = `${basemap}|${theme}|${tileFailed ? "fail" : "ok"}|${needsClassicGrayVariant ? "gray" : "std"}`;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedStyleKeyRef.current === styleKey) return;
    let cancelled = false;

    const applyStyle = (vectorStyle: StyleSpecification | null, fallbackBasemap?: BasemapId) => {
      if (cancelled || !mapRef.current) return;
      const effectiveBasemap = fallbackBasemap ?? basemap;
      const composed = composeMapStyle({
        baseVectorStyle: vectorStyle,
        basemap: effectiveBasemap,
        theme,
        mode: modeRef.current,
        groupPoints: groupPointsRef.current,
        tileFailed,
        colors: colorsRef.current,
        stateFilter: stateFilterRef.current,
        indiaData: boundariesDataRef.current,
        crashesData: crashesDataRef.current,
        clustersData: clustersDataRef.current,
        choropleth: choroplethRef.current,
        selectedCoords: selectedCoordsRef.current,
        searchCoords: searchPinRef.current ? [searchPinRef.current.lon, searchPinRef.current.lat] : null,
      });
      appliedStyleKeyRef.current = styleKey;
      // diff:false replaces style atomically while preserving center, zoom, bearing, pitch & listeners!
      map.setStyle(composed, { diff: false });
    };

    const cfg = getBasemapConfig(basemap, theme);
    if (cfg.kind === "vector" && cfg.styleUrl && !tileFailed) {
      loadSanitizedVectorStyle(cfg.styleUrl)
        .then((vec) => {
          if (cancelled) return;
          setStyleFallbackNotice(null);
          applyStyle(vec);
        })
        .catch(() => {
          if (cancelled) return;
          // Graceful fallback: OpenFreeMap unreachable -> Esri Classic raster tiles!
          setStyleFallbackNotice("Vector basemap unavailable — showing Esri Classic tiles.");
          applyStyle(null, "classic");
        });
    } else {
      setStyleFallbackNotice(null);
      applyStyle(null);
    }

    return () => {
      cancelled = true;
    };
  }, [styleKey, basemap, theme, tileFailed]);

  // 3) IN-PLACE DATA SYNC EFFECTS (never recreate map, never call setStyle, camera untouched!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !boundaries) return;
    const apply = () => {
      (map.getSource("india") as maplibregl.GeoJSONSource | undefined)?.setData(boundaries.geojson);
    };
    if (map.getSource("india")) apply();
    else map.once("style.load", apply);
  }, [boundaries]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !crashes) return;
    const fc = crashes as unknown as GeoJSON.FeatureCollection;
    const apply = () => {
      (map.getSource("crashes-raw") as maplibregl.GeoJSONSource | undefined)?.setData(fc);
      (map.getSource("crashes-grouped") as maplibregl.GeoJSONSource | undefined)?.setData(fc);
    };
    if (map.getSource("crashes-raw")) apply();
    else map.once("style.load", apply);
  }, [crashes]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !hotspots) return;
    const fc = clustersDataRef.current;
    const apply = () => {
      (map.getSource("clusters") as maplibregl.GeoJSONSource | undefined)?.setData(fc);
    };
    if (map.getSource("clusters")) apply();
    else map.once("style.load", apply);
  }, [hotspots]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !choropleth?.geojson) return;
    const isDark = theme === "dark";
    const apply = () => {
      (map.getSource("choro") as maplibregl.GeoJSONSource | undefined)?.setData(
        choropleth.geojson as GeoJSON.FeatureCollection
      );
      if (map.getLayer("choro-fill")) {
        map.setPaintProperty(
          "choro-fill",
          "fill-color",
          buildChoroplethFillExpression(choropleth, isDark) as never
        );
      }
    };
    if (map.getSource("choro")) apply();
    else map.once("style.load", apply);
  }, [choropleth, theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("selected-crash") as maplibregl.GeoJSONSource | undefined;
    src?.setData(singlePointFc(selectedCoords));
  }, [selectedCoords]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("search-pin") as maplibregl.GeoJSONSource | undefined;
    src?.setData(singlePointFc(searchPin ? [searchPin.lon, searchPin.lat] : null));
  }, [searchPin]);

  // 4) LAYER VISIBILITY EFFECT (instant in-place toggles, camera untouched!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      const showGrouped = mode === "points" && groupPoints;
      const showRaw = mode === "points" && !groupPoints;
      setVisibility(map, "grouped-circles", showGrouped);
      setVisibility(map, "grouped-counts", showGrouped);
      setVisibility(map, "grouped-points", showGrouped);
      setVisibility(map, "crash-points", showRaw);
      setVisibility(map, "crash-heat", mode === "density");
      setVisibility(map, "cluster-circles", mode === "clusters");
      setVisibility(map, "cluster-labels", mode === "clusters");
      setVisibility(map, "choro-fill", mode === "choropleth");
      setVisibility(map, "choro-line", mode === "choropleth");
      setVisibility(map, "india-fill", mode !== "choropleth");
      setVisibility(map, "india-dim-fill", mode !== "choropleth");
      setVisibility(map, "india-selected-fill", mode !== "choropleth");
      setVisibility(map, "india-line", mode !== "choropleth");
      setVisibility(map, "india-selected-line", mode !== "choropleth");
    };
    if (map.getLayer("grouped-circles")) apply();
    else map.once("style.load", apply);
  }, [mode, groupPoints]);

  // 5) STATE HIGHLIGHT & NAVIGATION EFFECT: Highlight selected state & fly ONLY when state changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const applyHighlight = () => {
      const stateFilters = buildStateHighlightFilters(filters.state);
      if (map.getLayer("india-dim-fill")) map.setFilter("india-dim-fill", stateFilters.dim);
      if (map.getLayer("india-selected-fill")) map.setFilter("india-selected-fill", stateFilters.selected);
      if (map.getLayer("india-selected-line")) map.setFilter("india-selected-line", stateFilters.selected);
    };
    if (map.getLayer("india-selected-line")) applyHighlight();
    else map.once("style.load", applyHighlight);

    if (!boundaries || prevStateFilterRef.current === filters.state) return;
    prevStateFilterRef.current = filters.state;

    if (!filters.state) {
      map.fitBounds(INDIA_BOUNDS, { padding: 14, duration: 650 });
      return;
    }
    const b = findStateBounds(boundaries.geojson, filters.state);
    if (b) {
      map.fitBounds(b, { padding: 38, maxZoom: 9, duration: 700 });
    }
  }, [filters.state, boundaries]);

  const selectStyle = {
    backgroundColor: "var(--surface-subtle)",
    borderColor: "var(--border-color)",
    color: "var(--text-primary)",
  };

  return (
    <div className="space-y-2">
      {/* Compact single-row map toolbar */}
      <section className="analytics-card flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
        <div className="flex flex-wrap gap-1">
          {(
            [
              ["points", "Points"],
              ["density", "Density"],
              ["clusters", "City-level clusters of reported fatal crashes"],
              ["choropleth", "Official state rates (2016–2019)"],
            ] as Array<[LayerMode, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setMode(id);
                setSelectedCrash(null);
                setSelectedCoords(null);
                setSelectedState(null);
              }}
              className="rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors hover:opacity-90"
              style={{
                borderColor: mode === id ? "var(--accent)" : "var(--border-color)",
                backgroundColor: mode === id ? "var(--accent-soft)" : "transparent",
                color: mode === id ? "var(--accent)" : "var(--text-primary)",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === "points" && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
              <input
                type="checkbox"
                checked={groupPoints}
                onChange={(e) => setGroupPoints(e.target.checked)}
              />
              <span>Group dots</span>
            </label>
          )}

          {mode === "clusters" && (
            <div className="flex items-center gap-2 text-[11.5px]">
              <label className="flex items-center gap-1">
                <span style={{ color: "var(--text-muted)" }}>Radius</span>
                <select
                  value={epsKm}
                  onChange={(e) => setEpsKm(Number(e.target.value))}
                  className="h-7 rounded-md border px-1.5 text-[11.5px]"
                  style={selectStyle}
                >
                  {[5, 10, 15, 25, 50].map((v) => (
                    <option key={v} value={v}>
                      {v} km
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1">
                <span style={{ color: "var(--text-muted)" }}>Min</span>
                <select
                  value={minSamples}
                  onChange={(e) => setMinSamples(Number(e.target.value))}
                  className="h-7 rounded-md border px-1.5 text-[11.5px]"
                  style={selectStyle}
                >
                  {[5, 10, 15, 20].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {mode === "choropleth" && (
            <div className="flex items-center gap-2 text-[11.5px]">
              <select
                aria-label="Choropleth metric"
                value={chMetric}
                onChange={(e) => setChMetric(e.target.value)}
                className="h-7 rounded-md border px-1.5 text-[11.5px]"
                style={selectStyle}
              >
                {CHOROPLETH_METRICS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Choropleth year"
                value={chYear}
                onChange={(e) => setChYear(Number(e.target.value))}
                className="h-7 rounded-md border px-1.5 text-[11.5px]"
                style={selectStyle}
              >
                {[2016, 2017, 2018, 2019].map((yr) => (
                  <option
                    key={yr}
                    value={yr}
                    disabled={chMetric === "rate_per_10k_km" && yr === 2019}
                  >
                    {yr}
                    {chMetric === "rate_per_10k_km" && yr === 2018 ? "(P)" : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Geographic place search (instant local matches + explicit-submit India geocoding proxy) */}
          <form
            className="relative flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              void submitSearch(searchQuery);
            }}
          >
            <div className="relative">
              <label className="sr-only" htmlFor="map-place-search">
                Search Indian state, district, city, road, or landmark
              </label>
              <span
                className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2"
                style={{ color: "var(--text-muted)" }}
              >
                <SearchIcon />
              </span>
              <input
                id="map-place-search"
                type="text"
                autoComplete="off"
                value={searchQuery}
                placeholder="Search place, road, landmark…"
                onFocus={() => setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  setSearchOpen(true);
                  if (val.trim().toLowerCase() !== submittedQuery) {
                    searchAbortRef.current?.abort();
                    searchAbortRef.current = null;
                    setRemoteResults([]);
                    setSubmittedQuery(null);
                    setSearchBusy(false);
                    setSearchNote(null);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSearchOpen(false);
                  }
                }}
                className="h-7 w-44 rounded-lg border ps-7 pe-6 text-[11.5px] sm:w-48"
                style={selectStyle}
              />
              {(searchQuery || searchPin) && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={clearSearchPin}
                  className="absolute end-1.5 top-1/2 -translate-y-1/2 rounded px-1 text-[12px] leading-none hover:opacity-80"
                  style={{ color: "var(--text-muted)" }}
                >
                  ×
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={searchBusy}
              onMouseDown={(e) => e.preventDefault()}
              aria-label="Search location"
              className="h-7 shrink-0 rounded-lg border px-2 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:opacity-60"
              style={{
                backgroundColor: "var(--accent)",
                borderColor: "var(--accent)",
                color: "#ffffff",
              }}
            >
              {searchBusy ? "…" : "Search"}
            </button>
            {searchOpen && (searchSuggestions.length > 0 || searchBusy || searchNote || searchQuery.trim().length > 0) && (
              <div className="analytics-popover absolute end-0 top-8 z-30 w-72 overflow-hidden py-1 text-xs">
                {searchSuggestions.length > 0 && (
                  <ul role="listbox" aria-label="Search results">
                    {searchSuggestions.map((item) => {
                      const badge =
                        item.kind === "state"
                          ? "State"
                          : item.kind === "geocoded"
                            ? item.placeType ?? "Place"
                            : `${item.crashes}`;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              flyToPlace(item);
                            }}
                            className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-start hover:bg-[var(--surface-subtle)]"
                          >
                            <span className="min-w-0">
                              <span className="block truncate font-medium">{item.label}</span>
                              <span className="block truncate text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                                {item.subtitle}
                              </span>
                            </span>
                            <span
                              className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium capitalize tabular-nums"
                              style={{
                                backgroundColor:
                                  item.kind === "geocoded" ? "var(--accent-soft)" : "var(--surface-subtle)",
                                color: item.kind === "geocoded" ? "var(--accent)" : "var(--text-muted)",
                              }}
                            >
                              {badge}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {searchBusy && (
                  <div className="px-3 py-1 text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                    Searching India locations…
                  </div>
                )}
                {searchNote && (
                  <div className="px-3 py-1 text-[10.5px]" style={{ color: "var(--status-warn)" }}>
                    {searchNote}
                  </div>
                )}
                {!searchBusy && !searchNote && submittedQuery !== searchQuery.trim().toLowerCase() && searchQuery.trim().length >= 3 && (
                  <div className="px-3 py-1 text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                    Press Enter or click Search for India-wide lookup
                  </div>
                )}
                <div
                  className="mt-0.5 border-t px-3 pt-1 text-[9.5px]"
                  style={{ borderColor: "var(--border-color)", color: "var(--text-muted)" }}
                >
                  Data © OpenStreetMap contributors (Nominatim)
                </div>
              </div>
            )}
          </form>
        </div>
      </section>

      {error && (
        <section
          role="alert"
          className="analytics-card p-3 text-xs"
          style={{ borderColor: "var(--status-warn)" }}
        >
          {error}
        </section>
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
        {/* Persistent Interactive MapLibre Canvas */}
        <section
          ref={wrapperRef}
          className={
            isFullscreen
              ? "fixed inset-0 z-50 overflow-hidden"
              : "analytics-card relative overflow-hidden lg:col-span-3"
          }
        >
          <div
            ref={mapDivRef}
            className={
              isFullscreen
                ? "h-dvh w-full"
                : hasActiveFilters(filters)
                  ? "h-[calc(100dvh-234px)] min-h-[380px] w-full"
                  : "h-[calc(100dvh-194px)] min-h-[420px] w-full"
            }
            aria-label="Interactive road safety map of India"
          />

          <div className="pointer-events-none absolute top-2.5 left-2.5 right-14 flex flex-wrap items-center gap-1.5">
            <div
              className="pointer-events-auto inline-flex rounded-lg border p-0.5 shadow-sm"
              style={{
                backgroundColor: "color-mix(in srgb, var(--surface-card) 94%, transparent)",
                borderColor: "var(--border-strong)",
              }}
              role="group"
              aria-label="Basemap style"
            >
              {BASEMAP_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.description}
                  onClick={() => {
                    setTileFailed(false);
                    setStyleFallbackNotice(null);
                    setBasemap(opt.id);
                  }}
                  className="rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors"
                  style={{
                    backgroundColor: basemap === opt.id ? "var(--accent-soft)" : "transparent",
                    color: basemap === opt.id ? "var(--accent)" : "var(--text-primary)",
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="pointer-events-auto rounded-lg border px-2 py-1 text-[11px] font-medium shadow-sm hover:opacity-90"
              style={{
                backgroundColor: "color-mix(in srgb, var(--surface-card) 94%, transparent)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              {isFullscreen ? "Exit full screen" : "Full screen"}
            </button>
            <button
              type="button"
              onClick={() => {
                setTileFailed(false);
                setStyleFallbackNotice(null);
                mapRef.current?.fitBounds(INDIA_BOUNDS, { padding: 14, duration: 500 });
              }}
              className="pointer-events-auto rounded-lg border px-2 py-1 text-[11px] font-medium shadow-sm hover:opacity-90"
              style={{
                backgroundColor: "color-mix(in srgb, var(--surface-card) 94%, transparent)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              Reset view
            </button>

            {loading && (
              <div
                className="rounded-lg border px-2 py-1 text-[11px] shadow-sm"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--surface-card) 94%, transparent)",
                  borderColor: "var(--border-strong)",
                }}
              >
                Updating…
              </div>
            )}

            {styleFallbackNotice && basemap !== "offline" && !tileFailed && (
              <div
                className="rounded-lg border px-2 py-1 text-[11px] font-medium shadow-sm"
                style={{
                  backgroundColor: "var(--status-warn-soft)",
                  borderColor: "var(--status-warn)",
                  color: "var(--status-warn)",
                }}
              >
                {styleFallbackNotice}
              </div>
            )}

            {tileFailed && basemap !== "offline" && (
              <div
                className="rounded-lg border px-2 py-1 text-[11px] font-medium shadow-sm"
                style={{
                  backgroundColor: "var(--status-warn-soft)",
                  borderColor: "var(--status-warn)",
                  color: "var(--status-warn)",
                }}
              >
                Basemap unavailable — local boundaries shown
              </div>
            )}
          </div>
        </section>

        {/* Connected Exploration Sidebar */}
        <aside
          className={
            hasActiveFilters(filters)
              ? "analytics-card flex flex-col justify-between gap-2.5 overflow-y-auto p-3 text-xs lg:max-h-[calc(100dvh-232px)]"
              : "analytics-card flex flex-col justify-between gap-2.5 overflow-y-auto p-3 text-xs lg:max-h-[calc(100dvh-192px)]"
          }
        >
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div
                className="rounded-lg border px-2.5 py-1.5"
                style={{ backgroundColor: "var(--surface-subtle)", borderColor: "var(--border-color)" }}
              >
                <div className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                  {liveStats.label1}
                </div>
                <div className="text-base font-bold tabular-nums leading-tight">
                  {liveStats.val1}
                </div>
              </div>
              <div
                className="rounded-lg border px-2.5 py-1.5"
                style={{ backgroundColor: "var(--surface-subtle)", borderColor: "var(--border-color)" }}
              >
                <div className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                  {liveStats.label2}
                </div>
                <div className="text-base font-bold tabular-nums leading-tight">
                  {liveStats.val2}
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-[12px] font-semibold">Legend</h3>
                <span className="text-[10px] tabular-nums" style={{ color: "var(--text-muted)" }}>
                  Zoom {zoomLevel.toFixed(1)}
                </span>
              </div>

              {mode === "points" && (
                <ul className="mt-1.5 space-y-1">
                  <li className="flex items-center gap-2">
                    <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colors.fatalityBand["1"] }} />
                    <span>{formatFatalityBand("1")}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: colors.fatalityBand["2-3"] }} />
                    <span>{formatFatalityBand("2-3")}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="inline-block h-3.5 w-3.5 rounded-full" style={{ backgroundColor: colors.fatalityBand["4+"] }} />
                    <span>{formatFatalityBand("4+")}</span>
                  </li>
                  {groupPoints && (
                    <li className="flex items-center gap-2">
                      <span className="inline-block h-3 w-3 rounded-full border border-white" style={{ backgroundColor: colors.crashes }} />
                      <span>Grouped count (click to zoom)</span>
                    </li>
                  )}
                  {searchPin && (
                    <li className="flex items-center gap-2">
                      <span className="inline-block h-3 w-3 rounded-full border border-white" style={{ backgroundColor: "#0f766e" }} />
                      <span className="truncate">Search pin: {searchPin.label}</span>
                    </li>
                  )}
                  <li className="pt-0.5 text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                    {groupPoints
                      ? "Zoom past 9.5 for individual markers & street labels."
                      : "Zoom in for streets, localities & landmarks."}
                  </li>
                </ul>
              )}

              {mode === "density" && (
                <div className="mt-1.5 space-y-1">
                  <div
                    className="h-2.5 w-full rounded-full"
                    style={{
                      background: "linear-gradient(90deg, #99f6e4, #2dd4bf, #5b5091, #6d28d9, #701a75)",
                    }}
                  />
                  <div className="flex justify-between text-[10px]" style={{ color: "var(--text-muted)" }}>
                    <span>Lower</span>
                    <span>Higher</span>
                  </div>
                  <p className="text-[10.5px] leading-snug" style={{ color: "var(--text-muted)" }}>
                    Reported concentration (scaled to zoom), not confirmed road risk.
                  </p>
                </div>
              )}

              {mode === "clusters" && (
                <p className="mt-1 text-[11px] leading-snug" style={{ color: "var(--text-muted)" }}>
                  Indigo circles group crashes within {epsKm} km ({hotspots?.excluded_mismatch_count ?? 0} border mismatches &gt;25 km left out). Click any circle to zoom in.
                </p>
              )}

              {mode === "choropleth" && (
                <div className="mt-1.5 space-y-1">
                  <div
                    className="h-2.5 w-full rounded-full"
                    style={{
                      background: "linear-gradient(90deg, #ffffcc, #a1dab4, #41b6c4, #2c7fb8, #253494)",
                    }}
                  />
                  <div className="flex justify-between text-[10px] font-medium tabular-nums" style={{ color: "var(--text-muted)" }}>
                    <span>{liveStats.min !== null ? liveStats.min.toFixed(1) : "Low"}</span>
                    <span>{liveStats.max !== null ? liveStats.max.toFixed(1) : "High"}</span>
                  </div>
                  <p className="text-[10.5px] leading-snug" style={{ color: "var(--text-muted)" }}>
                    Gray = unavailable. J&amp;K+Ladakh combined; DNH+DD by counts only.
                  </p>
                </div>
              )}
            </div>

            <div className="border-t pt-2.5" style={{ borderColor: "var(--border-color)" }}>
              {selectedCrash ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[12px] font-semibold">Incident Details</h3>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCrash(null);
                        setSelectedCoords(null);
                      }}
                      className="text-[10.5px] hover:underline"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Clear
                    </button>
                  </div>
                  <dl className="space-y-1 text-[11px]">
                    <div>
                      <dt className="inline font-semibold">Location: </dt>
                      <dd className="inline">{selectedCrash.location}</dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold">Date: </dt>
                      <dd className="inline">
                        {selectedCrash.crash_date} ({selectedCrash.crash_weekday})
                      </dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold">Reported state: </dt>
                      <dd className="inline">{selectedCrash.state}</dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold">Boundary check: </dt>
                      <dd className="inline">
                        {selectedCrash.spatial_state}
                        {!selectedCrash.spatial_state_match ? " (differs)" : ""}
                        {selectedCrash.has_polygon_overlap ? " (overlap)" : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold">Road: </dt>
                      <dd className="inline">{formatRoadType(selectedCrash.road_type)}</dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold">Crash type: </dt>
                      <dd className="inline">{selectedCrash.crash_type}</dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold">Victim&apos;s mode / other: </dt>
                      <dd className="inline">
                        {formatVictimMode(selectedCrash.vehicle_1)} / {formatStrikingObject(selectedCrash.vehicle_object_2)}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold">Killed / Injured: </dt>
                      <dd className="inline">
                        {selectedCrash.killed} / {selectedCrash.injured}
                      </dd>
                    </div>
                    {selectedCoords && (
                      <div className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                        {formatApproxCoords(selectedCoords[1], selectedCoords[0])} (approx. news location)
                      </div>
                    )}
                  </dl>
                  {selectedCrash.is_proxy_location && (
                    <p
                      className="rounded-md px-2 py-1 text-[10.5px] font-medium"
                      style={{ backgroundColor: "var(--status-warn-soft)", color: "var(--status-warn)" }}
                    >
                      Reported at a hospital or police station ({selectedCrash.proxy_location_keyword})
                    </p>
                  )}
                  {(() => {
                    const overlapWarning = formatPolygonOverlapWarning(selectedCrash);
                    return overlapWarning ? (
                      <p
                        className="rounded-md px-2 py-1 text-[10.5px] font-medium"
                        data-testid="polygon-overlap-warning"
                        style={{ backgroundColor: "var(--status-warn-soft)", color: "var(--status-warn)" }}
                      >
                        {overlapWarning}
                      </p>
                    ) : null;
                  })()}
                  {selectedCoords && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => zoomToPoint(selectedCoords[0], selectedCoords[1], 15)}
                        className="rounded-md border px-2 py-1 text-[10.5px] font-medium hover:opacity-85"
                        style={{
                          borderColor: "var(--accent)",
                          backgroundColor: "var(--accent-soft)",
                          color: "var(--accent)",
                        }}
                      >
                        Zoom to street
                      </button>
                      <a
                        href={buildOpenStreetMapUrl(selectedCoords[1], selectedCoords[0])}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-medium hover:opacity-85"
                        style={{ borderColor: "var(--border-color)", color: "var(--text-primary)" }}
                      >
                        <span>OSM</span>
                        <ExternalLinkIcon />
                      </a>
                    </div>
                  )}
                </div>
              ) : selectedState ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[12px] font-semibold">
                      {"cluster_id" in selectedState ? "Cluster Details" : "State Summary"}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSelectedState(null)}
                      className="text-[10.5px] hover:underline"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Clear
                    </button>
                  </div>
                  <dl className="space-y-1 text-[11px]">
                    {("cluster_id" in selectedState
                      ? buildClusterDetailRows(selectedState)
                      : buildChoroplethDetailRows(
                          selectedState,
                          CHOROPLETH_METRICS.find((m) => m.id === chMetric)?.label ?? chMetric,
                          chYear,
                          choropleth?.value_field ?? ""
                        )
                    ).map((row) => (
                      <div key={row.label}>
                        <dt className="inline font-semibold">{row.label}: </dt>
                        <dd className="inline">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                  {"cluster_id" in selectedState ? (
                    <button
                      type="button"
                      onClick={() => {
                        const lon = Number(selectedState.centroid_lon);
                        const lat = Number(selectedState.centroid_lat);
                        if (Number.isFinite(lon) && Number.isFinite(lat)) {
                          mapRef.current?.flyTo({ center: [lon, lat], zoom: 11.5, duration: 550 });
                        }
                        setMode("points");
                        setSelectedState(null);
                      }}
                      className="rounded-md border px-2 py-1 text-[10.5px] font-medium hover:opacity-85"
                      style={{
                        borderColor: "var(--accent)",
                        backgroundColor: "var(--accent-soft)",
                        color: "var(--accent)",
                      }}
                    >
                      View points here →
                    </button>
                  ) : (
                    onFilterState && (
                      <button
                        type="button"
                        onClick={() => onFilterState(getChoroplethStateName(selectedState))}
                        className="rounded-md border px-2 py-1 text-[10.5px] font-medium hover:opacity-85"
                        style={{
                          borderColor: "var(--accent)",
                          backgroundColor: "var(--accent-soft)",
                          color: "var(--accent)",
                        }}
                      >
                        Filter news to state →
                      </button>
                    )
                  )}
                </div>
              ) : (
                <div>
                  <h3 className="text-[11.5px] font-semibold">
                    {mode === "clusters" ? "Top clusters (click to zoom)" : "Top reported areas"}
                  </h3>
                  <ul className="mt-1.5 space-y-1">
                    {topJumpItems.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => zoomToPoint(item.lon, item.lat, item.zoom)}
                          className="flex w-full items-center justify-between gap-2 rounded-md border px-2 py-1 text-start text-[11px] transition-colors hover:bg-[var(--surface-subtle)]"
                          style={{ borderColor: "var(--border-color)" }}
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{item.title}</span>
                            <span className="block truncate text-[10px]" style={{ color: "var(--text-muted)" }}>
                              {item.subtitle}
                            </span>
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums" style={{ color: "var(--accent)" }}>
                            {item.count}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div
            className="border-t pt-2 text-[10px] leading-snug"
            style={{ borderColor: "var(--border-color)", color: "var(--text-muted)" }}
          >
            {mode === "choropleth" ? (
              <>Official RA2019 &middot; 2016–2019 &middot; {choropleth?.record_count ?? 35} areas.</>
            ) : mode === "clusters" ? (
              <>News reports &middot; DBSCAN EPSG:7755 &middot; n = {hotspots?.record_count?.toLocaleString() ?? "2,892"}.</>
            ) : (
              <>News reports &middot; 2021–2023 &middot; n = {crashes?.record_count?.toLocaleString() ?? "2,898"}.</>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
