/** Pure basemap, vector style sanitization, bounding-box, and search helpers for MapPage.
 *
 * Uses key-free open/public tile services:
 * - OpenFreeMap vector tiles (`liberty` / `positron`) for crisp street-level roads,
 *   localities, rivers, buildings, and landmarks (no API key, open academic use).
 * - Esri World Street Map / Light-Dark Gray Canvas raster tiles as `Classic` & dark mode.
 * - Explicit `Offline` mode using only local Survey of India boundaries.
 *
 * Avoids `tile.openstreetmap.org` to respect OSM's public raster tile usage policy.
 * Note: Esri raster URLs use `{z}/{y}/{x}` order; MapLibre & GeoJSON use `[lon, lat]`.
 */

import type { StyleSpecification } from "maplibre-gl";
import type { CrashFeature } from "../api/client";
import type { ResolvedTheme } from "./display";
import { getChoroplethStateName } from "./mapTooltips";

export type BasemapId = "streets" | "classic" | "minimal" | "offline";

export interface BasemapOption {
  id: BasemapId;
  label: string;
  description: string;
}

export const BASEMAP_OPTIONS: BasemapOption[] = [
  { id: "streets", label: "Streets", description: "Vector streets, localities & landmarks" },
  { id: "classic", label: "Classic", description: "Esri raster street map" },
  { id: "minimal", label: "Minimal", description: "Neutral backdrop for overlays" },
  { id: "offline", label: "Offline", description: "Local Survey of India boundaries only" },
];

export const OPENFREEMAP_LIBERTY_STYLE = "https://tiles.openfreemap.org/styles/liberty";
export const OPENFREEMAP_POSITRON_STYLE = "https://tiles.openfreemap.org/styles/positron";

export const OPENFREEMAP_ATTRIBUTION =
  "OpenFreeMap © OpenMapTiles · Data © OpenStreetMap contributors · Official boundaries overlay";
export const ESRI_ATTRIBUTION = "Tiles © Esri · Official boundaries overlay";
export const OFFLINE_ATTRIBUTION = "Official state boundaries (Survey of India)";

export interface BasemapTileConfig {
  kind: "vector" | "raster" | "offline";
  styleUrl: string | null;
  baseTiles: string[] | null;
  labelTiles: string[] | null;
  attribution: string;
  tileSize: number;
}

export function getBasemapConfig(id: BasemapId, theme: ResolvedTheme): BasemapTileConfig {
  const isDark = theme === "dark";
  if (id === "offline") {
    return {
      kind: "offline",
      styleUrl: null,
      baseTiles: null,
      labelTiles: null,
      attribution: OFFLINE_ATTRIBUTION,
      tileSize: 256,
    };
  }
  if (id === "classic") {
    if (isDark) {
      return {
        kind: "raster",
        styleUrl: null,
        baseTiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
        ],
        labelTiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
        ],
        attribution: ESRI_ATTRIBUTION,
        tileSize: 256,
      };
    }
    return {
      kind: "raster",
      styleUrl: null,
      baseTiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      ],
      labelTiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
      ],
      attribution: ESRI_ATTRIBUTION,
      tileSize: 256,
    };
  }
  if (id === "minimal") {
    if (isDark) {
      return {
        kind: "raster",
        styleUrl: null,
        baseTiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
        ],
        labelTiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
        ],
        attribution: ESRI_ATTRIBUTION,
        tileSize: 256,
      };
    }
    return {
      kind: "vector",
      styleUrl: OPENFREEMAP_POSITRON_STYLE,
      baseTiles: null,
      labelTiles: null,
      attribution: OPENFREEMAP_ATTRIBUTION,
      tileSize: 256,
    };
  }
  // "streets" (default): OpenFreeMap liberty vector tiles in light mode (full street-level
  // roads, localities, rivers, buildings, POIs & landmarks); Esri Dark Gray Canvas in dark mode.
  if (isDark) {
    return {
      kind: "raster",
      styleUrl: null,
      baseTiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      ],
      labelTiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
      ],
      attribution: ESRI_ATTRIBUTION,
      tileSize: 256,
    };
  }
  return {
    kind: "vector",
    styleUrl: OPENFREEMAP_LIBERTY_STYLE,
    baseTiles: null,
    labelTiles: null,
    attribution: OPENFREEMAP_ATTRIBUTION,
    tileSize: 256,
  };
}

/**
 * Strip OSM country/disputed boundary lines from an OpenFreeMap vector style so
 * DHV-CAP's official Survey of India state/UT boundaries remain authoritative.
 * Keeps subtle district-level lines (`admin_level` 5–6) at zoom >= 7.
 */
export function sanitizeVectorStyleBoundaries(raw: StyleSpecification): StyleSpecification {
  const cloned = JSON.parse(JSON.stringify(raw)) as StyleSpecification;
  cloned.layers = (cloned.layers ?? [])
    .filter((layer) => layer.id !== "boundary_2" && layer.id !== "boundary_disputed")
    .map((layer) => {
      if (layer.id === "boundary_3" && layer.type === "line") {
        return {
          ...layer,
          minzoom: 7,
          filter: [
            "all",
            ["==", ["typeof", ["get", "admin_level"]], "number"],
            [">=", ["get", "admin_level"], 5],
            ["<=", ["get", "admin_level"], 6],
            ["!=", ["get", "maritime"], 1],
            ["!=", ["get", "disputed"], 1],
            ["!", ["has", "claimed_by"]],
          ],
          paint: {
            ...(layer.paint ?? {}),
            "line-opacity": 0.42,
          },
        } as typeof layer;
      }
      return layer;
    });

  // Attach explicit attribution to vector sources so it always appears in MapLibre & fullscreen.
  for (const src of Object.values(cloned.sources ?? {})) {
    if (src && typeof src === "object" && "type" in src && (src.type === "vector" || src.type === "raster")) {
      (src as { attribution?: string }).attribution = OPENFREEMAP_ATTRIBUTION;
    }
  }
  return cloned;
}

/** Find the first place/highway/POI label layer so underlay fills sit beneath readable map text. */
export function findFirstLabelLayerId(layers: Array<{ id: string; type?: string }>): string | undefined {
  const preferred = layers.find(
    (l) =>
      l.type === "symbol" &&
      (l.id.startsWith("label_") ||
        l.id.startsWith("place_") ||
        l.id.startsWith("highway-name") ||
        l.id.startsWith("poi"))
  );
  if (preferred) return preferred.id;
  return layers.find((l) => l.type === "symbol")?.id;
}

export type LngLatBoundsTuple = [[number, number], [number, number]];

function extendBoundsFromCoords(coords: unknown, acc: [number, number, number, number]) {
  if (!Array.isArray(coords) || coords.length === 0) return;
  if (typeof coords[0] === "number" && typeof coords[1] === "number") {
    const lon = coords[0];
    const lat = coords[1];
    if (lon < acc[0]) acc[0] = lon;
    if (lat < acc[1]) acc[1] = lat;
    if (lon > acc[2]) acc[2] = lon;
    if (lat > acc[3]) acc[3] = lat;
    return;
  }
  for (const child of coords) {
    extendBoundsFromCoords(child, acc);
  }
}

export function computeGeometryBounds(geom: GeoJSON.Geometry | null | undefined): LngLatBoundsTuple | null {
  if (!geom) return null;
  const acc: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  if ("coordinates" in geom) {
    extendBoundsFromCoords(geom.coordinates, acc);
  } else if (geom.type === "GeometryCollection") {
    for (const g of geom.geometries) {
      const b = computeGeometryBounds(g);
      if (b) {
        acc[0] = Math.min(acc[0], b[0][0]);
        acc[1] = Math.min(acc[1], b[0][1]);
        acc[2] = Math.max(acc[2], b[1][0]);
        acc[3] = Math.max(acc[3], b[1][1]);
      }
    }
  }
  if (!Number.isFinite(acc[0])) return null;
  return [
    [acc[0], acc[1]],
    [acc[2], acc[3]],
  ];
}

export function findStateBounds(
  fc: GeoJSON.FeatureCollection | null | undefined,
  stateName: string
): LngLatBoundsTuple | null {
  if (!fc || !stateName.trim()) return null;
  const target = stateName.trim().toLowerCase();
  const hit = fc.features.find((f) => {
    const props = (f.properties ?? {}) as Record<string, unknown>;
    const candidate = getChoroplethStateName(props).toLowerCase();
    const raw = String(
      props.state_ut ?? props.state_name ?? props.STATE ?? props.State ?? ""
    ).toLowerCase();
    return candidate === target || raw === target;
  });
  return hit ? computeGeometryBounds(hit.geometry) : null;
}

export function formatApproxCoords(lat: number, lon: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "Not available";
  return `${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E`;
}

export type SearchPlaceKind = "state" | "location" | "geocoded";

export interface SearchPlace {
  id: string;
  label: string;
  subtitle: string;
  kind: SearchPlaceKind;
  placeType?: string;
  lon: number;
  lat: number;
  crashes: number;
  bounds?: LngLatBoundsTuple;
}

/** Build a lightweight search index strictly from real dataset features and state boundaries. */
export function buildPlaceIndex(
  features: CrashFeature[],
  boundaries: GeoJSON.FeatureCollection | null
): SearchPlace[] {
  const locMap = new Map<string, { lonSum: number; latSum: number; count: number; state: string }>();
  const stateCount = new Map<string, number>();

  for (const f of features) {
    const [lon, lat] = f.geometry.coordinates;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const st = f.properties.state || "";
    if (st) stateCount.set(st, (stateCount.get(st) ?? 0) + 1);
    const loc = (f.properties.location || "").trim();
    if (!loc) continue;
    const key = `${loc.toLowerCase()}|${st.toLowerCase()}`;
    const prev = locMap.get(key) ?? { lonSum: 0, latSum: 0, count: 0, state: st };
    prev.lonSum += lon;
    prev.latSum += lat;
    prev.count += 1;
    locMap.set(key, prev);
  }

  const results: SearchPlace[] = [];

  if (boundaries) {
    for (const f of boundaries.features) {
      const props = (f.properties ?? {}) as Record<string, unknown>;
      const name = getChoroplethStateName(props);
      if (name === "Unknown area") continue;
      const b = computeGeometryBounds(f.geometry);
      if (!b) continue;
      results.push({
        id: `st:${name}`,
        label: name,
        subtitle: "State / UT boundary",
        kind: "state",
        placeType: "state",
        lon: (b[0][0] + b[1][0]) / 2,
        lat: (b[0][1] + b[1][1]) / 2,
        crashes: stateCount.get(name) ?? 0,
        bounds: b,
      });
    }
  }

  for (const [key, info] of locMap.entries()) {
    const rawLoc = key.split("|")[0];
    const displayLoc =
      features.find(
        (ft) =>
          ft.properties.location.trim().toLowerCase() === rawLoc &&
          ft.properties.state === info.state
      )?.properties.location ?? rawLoc;
    results.push({
      id: `loc:${key}`,
      label: displayLoc,
      subtitle: info.state || "Reported crash area",
      kind: "location",
      placeType: "locality",
      lon: info.lonSum / info.count,
      lat: info.latSum / info.count,
      crashes: info.count,
    });
  }

  return results.sort((a, b) => b.crashes - a.crashes || a.label.localeCompare(b.label));
}

/** Parse real Nominatim `jsonv2` results strictly within India bounds in `[lon, lat]` order. */
export function parseNominatimResults(raw: unknown): SearchPlace[] {
  if (!Array.isArray(raw)) return [];
  const results: SearchPlace[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const lon = Number(rec.lon);
    const lat = Number(rec.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    // Sanity check: keep matches inside India geographic envelope.
    if (lon < 66 || lon > 99 || lat < 5 || lat > 39) continue;

    const displayName = String(rec.display_name ?? "").trim();
    const parts = displayName.split(",").map((s) => s.trim()).filter(Boolean);
    const label = String(rec.name ?? parts[0] ?? "").trim() || parts[0] || displayName;
    const context = parts.slice(1, 4).filter((p) => p !== label).join(", ");
    const addressType = String(rec.addresstype ?? rec.type ?? "place").toLowerCase();

    let bounds: LngLatBoundsTuple | undefined;
    if (Array.isArray(rec.boundingbox) && rec.boundingbox.length === 4) {
      const [south, north, west, east] = rec.boundingbox.map(Number);
      if ([south, north, west, east].every(Number.isFinite)) {
        const span = Math.max(Math.abs(north - south), Math.abs(east - west));
        // Only use bounds for wider areas (states, districts, cities); point-zoom streets/landmarks.
        if (span >= 0.03) {
          bounds = [
            [west, south],
            [east, north],
          ];
        }
      }
    }

    results.push({
      id: `geo:${String(rec.place_id ?? `${lon.toFixed(4)}_${lat.toFixed(4)}`)}`,
      label,
      subtitle: context || "India",
      kind: "geocoded",
      placeType: addressType,
      lon,
      lat,
      crashes: 0,
      bounds,
    });
  }
  return results;
}

/**
 * Normalize spaced/hyphenated Indian highway codes so OSM Nominatim matches
 * canonical tags such as `NH44`, `SH12`, `NE1`, `MDR12`, and `AH43`.
 */
export function normalizeIndiaHighwayQuery(query: string): string {
  return query.replace(
    /\b(NH|SH|NE|MDR|AH)[\s-]+(\d+[A-Za-z]?)\b/gi,
    (_, prefix: string, num: string) => `${prefix.toUpperCase()}${num.toUpperCase()}`
  );
}

/** Pick an appropriate street/city/district zoom level for a selected search result. */
export function computeSearchZoom(place: SearchPlace): number {
  const t = (place.placeType ?? "").toLowerCase();
  if (place.kind === "state" || t === "state" || t === "region") return 6.5;
  if (t.includes("district") || t === "county" || t === "state_district") return 9.2;
  if (t === "city" || t === "municipality" || t === "town") return 11.8;
  if (t === "suburb" || t === "neighbourhood" || t === "quarter" || t === "locality" || t === "village") {
    return 13.5;
  }
  if (t === "motorway" || t === "trunk") return 13.5;
  if (
    t === "road" ||
    t === "street" ||
    t === "highway" ||
    t === "primary" ||
    t === "secondary" ||
    t === "tertiary" ||
    t === "residential" ||
    t === "unclassified"
  ) {
    return 15;
  }
  if (place.kind === "location") return 12.5;
  // Landmarks, beaches, stations, parks, hospitals, buildings, etc.
  return 15.2;
}

function tokenizePlaceText(text: string): string[] {
  return normalizeIndiaHighwayQuery(text)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Universal place-type relevance priority (zero city-specific hardcoding). */
function placeTypePriority(place: SearchPlace): number {
  const t = (place.placeType ?? "").toLowerCase();
  if (place.kind === "state" || t === "state" || t === "union_territory") return 50;
  if (t === "city" || t === "municipality" || t === "town") return 46;
  if (t.includes("district") || t === "county" || t === "state_district") return 42;
  if (
    t === "monument" ||
    t === "historic" ||
    t === "attraction" ||
    t === "landmark" ||
    t === "tourism" ||
    t === "beach" ||
    t === "park" ||
    t === "museum" ||
    t === "temple" ||
    t === "aerodrome" ||
    t === "airport" ||
    t === "station" ||
    t === "railway" ||
    t === "university" ||
    t === "hospital"
  ) {
    return 40;
  }
  if (
    t === "motorway" ||
    t === "trunk" ||
    t === "primary" ||
    t === "secondary" ||
    t === "road" ||
    t === "highway"
  ) {
    return 38;
  }
  if (
    t === "suburb" ||
    t === "neighbourhood" ||
    t === "quarter" ||
    t === "locality" ||
    t === "village"
  ) {
    return 30;
  }
  if (t === "administrative" || t === "region" || t === "boundary") return 22;
  return 15;
}

/**
 * Score a local or geocoded search candidate against a user query.
 * Tier order:
 *   5000+: Exact location-name match
 *   4000+: Exact location-name match with matching geographic context
 *   3000+: Strong partial location-name match (whole-word, prefix, or multi-token)
 *   2000+: Relevant state, district, city, town, or landmark partial/context match
 *   1000+: Other substring matches (e.g. mid-word substring or subtitle-only)
 */
export function scoreSearchPlace(place: SearchPlace, query: string): number {
  const qTokens = tokenizePlaceText(query);
  if (qTokens.length === 0) return 0;

  const qNorm = qTokens.join(" ");
  const labelTokens = tokenizePlaceText(place.label);
  const subtitleTokens = tokenizePlaceText(place.subtitle);
  const labelNorm = labelTokens.join(" ");
  const subtitleNorm = subtitleTokens.join(" ");
  const labelTokenSet = new Set(labelTokens);
  const combinedTokenSet = new Set([...labelTokens, ...subtitleTokens]);

  const typeScore = placeTypePriority(place);
  const hasSpecificContext =
    subtitleTokens.length > 0 &&
    subtitleNorm !== "india" &&
    subtitleNorm !== "reported crash area";
  const contextBonus = hasSpecificContext ? 12 : 0;
  // Tiny crash-count tie-breaker only (max 2.5): never overrides relevance tier or place type.
  const crashTieBreaker = Math.min(Math.max(place.crashes, 0), 50) * 0.05;
  const tail = typeScore + contextBonus + crashTieBreaker;

  // Tier 1: Exact location-name match (e.g. "Leh" === "Leh", "New Delhi" === "New Delhi").
  if (labelNorm === qNorm) {
    return 5000 + tail;
  }

  const allQueryTokensInCombined = qTokens.every((t) => combinedTokenSet.has(t));
  const labelFullyInQuery =
    labelTokens.length > 0 && labelTokens.every((t) => qTokens.includes(t));

  // Tier 2: Exact location-name match with geographic context (e.g. "Leh, Ladakh", "NH 44 Nagpur").
  if (qTokens.length >= 2 && allQueryTokensInCombined && labelFullyInQuery) {
    const startsWithLabel = qNorm.startsWith(labelNorm);
    const contextMatches = qTokens.filter((t) => !labelTokenSet.has(t) && subtitleTokens.includes(t)).length;
    return 4000 + (startsWithLabel ? 40 : 0) + Math.min(contextMatches, 4) * 10 + tail;
  }

  const allQueryTokensInLabel = qTokens.every((t) => labelTokenSet.has(t));
  const labelStartsWithQuery = labelNorm.startsWith(qNorm);
  const labelHasWordPrefix = labelTokens.some((lt) => lt.startsWith(qTokens[0]));
  const anyQueryTokenInLabel = qTokens.some((t) => labelTokenSet.has(t));

  // Tier 3: Strong partial location-name match.
  if (allQueryTokensInLabel || labelStartsWithQuery || (allQueryTokensInCombined && anyQueryTokenInLabel)) {
    let strength = 0;
    if (allQueryTokensInLabel) strength += 120;
    if (labelStartsWithQuery) strength += 80;
    else if (labelHasWordPrefix && anyQueryTokenInLabel) strength += 40;
    if (allQueryTokensInCombined) strength += 20;
    return 3000 + strength + tail;
  }

  const labelSubstring = labelNorm.includes(qNorm) || qTokens.some((t) => labelNorm.includes(t));
  const subtitleSubstring =
    subtitleNorm.includes(qNorm) || qTokens.some((t) => subtitleNorm.includes(t));

  // Tier 4: Relevant district, city, town, state, or landmark partial/context match.
  if ((labelSubstring || subtitleSubstring) && typeScore >= 40) {
    return 2000 + (labelSubstring ? 60 : 20) + tail;
  }

  // Tier 5: Other substring matches (e.g. "Piplehda" containing "leh").
  if (labelSubstring) {
    return 1000 + 50 + tail;
  }
  if (subtitleSubstring) {
    return 1000 + tail;
  }
  return 0;
}

function isNearDuplicatePlace(existing: SearchPlace, candidate: SearchPlace): boolean {
  const labelA = existing.label.trim().toLowerCase();
  const labelB = candidate.label.trim().toLowerCase();
  if (labelA !== labelB) return false;

  const distDeg = Math.hypot(existing.lat - candidate.lat, existing.lon - candidate.lon);
  const subA = existing.subtitle.trim().toLowerCase();
  const subB = candidate.subtitle.trim().toLowerCase();
  const typeA = (existing.placeType ?? "").toLowerCase();
  const typeB = (candidate.placeType ?? "").toLowerCase();

  // Cross-source duplicate (e.g., local dataset centroid vs geocoded city/state within ~5.5 km).
  if (existing.kind !== candidate.kind && distDeg <= 0.05) {
    return true;
  }

  // Same-source exact/near-identical coordinate & matching type or context (~1.1 km).
  if (distDeg <= 0.01 && (typeA === typeB || subA === subB)) {
    return true;
  }

  // Identical label, type, and subtitle within ~5.5 km (independent of rounding grid boundaries).
  if (distDeg <= 0.05 && typeA === typeB && subA === subB) {
    return true;
  }

  return false;
}

/**
 * Merge and rank local state/dataset matches with live geocoded matches together
 * by universal relevance score, removing near-duplicates while keeping the best match
 * and preserving distinct nearby locations with identical names.
 */
export function mergeSearchResults(
  local: SearchPlace[],
  remote: SearchPlace[],
  maxTotal = 8,
  query = ""
): SearchPlace[] {
  const hasQuery = tokenizePlaceText(query).length > 0;
  const combined = [...local, ...remote];

  const ordered = hasQuery
    ? combined
        .map((place, index) => ({
          place,
          index,
          score: scoreSearchPlace(place, query),
        }))
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map((entry) => entry.place)
    : combined;

  const merged: SearchPlace[] = [];
  for (const candidate of ordered) {
    if (merged.length >= maxTotal) break;
    if (merged.some((existing) => isNearDuplicatePlace(existing, candidate))) continue;
    merged.push(candidate);
  }
  return merged;
}

export function buildOpenStreetMapUrl(lat: number, lon: number, zoom = 15): string {
  return `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)}#map=${zoom}/${lat.toFixed(5)}/${lon.toFixed(5)}`;
}

/** Shorten verbose dataset source strings for crisp per-card footers. */
export function shortenSourceLabel(source: string): string {
  const s = source.toLowerCase();
  if (s.includes("morth") && s.includes("2025")) return "Official MoRTH 2025";
  if (s.includes("news crashes")) return "News reports";
  if (s.includes("ra2019")) return "Official RA2019";
  if (s.includes("road_accidents_india")) return "Official national";
  if (s.includes("data3")) return "Official 3-hr bands";
  if (s.includes("month2")) return "Official monthly";
  return source;
}
