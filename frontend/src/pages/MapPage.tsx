import { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";

maplibregl.setWorkerUrl(workerUrl);

import {
  fetchBoundaries,
  fetchChoropleth,
  fetchCrashes,
  fetchHotspots,
  type BoundariesResponse,
  type ChoroplethResponse,
  type CrashesGeoJsonResponse,
  type CrashFeatureProperties,
  type HotspotsResponse,
  type PrimaryFilters,
} from "../api/client";
import { useResolvedTheme } from "../components/ThemeSelect";
import {
  formatFatalityBand,
  formatRoadType,
  formatStrikingObject,
  formatVictimMode,
  getSemanticColors,
} from "../utils/display";
import {
  buildChoroplethDetailRows,
  buildClusterDetailRows,
  formatClusterTooltipData,
  getChoroplethStateName,
} from "../utils/mapTooltips";

interface MapPageProps {
  filters: PrimaryFilters;
}

type LayerMode = "points" | "density" | "clusters" | "choropleth";

const CHOROPLETH_METRICS = [
  { id: "rate_per_lakh_pop", label: "Rate per lakh population" },
  { id: "accidents", label: "Total accidents (count)" },
  { id: "share", label: "National share (%)" },
  { id: "rate_per_10k_veh", label: "Rate per 10,000 vehicles" },
  { id: "rate_per_10k_km", label: "Rate per 10,000 km roads (2016–2018)" },
];

const INDIA_BOUNDS: [[number, number], [number, number]] = [
  [67.5, 6.0],
  [98.0, 37.6],
];

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function MapPage({ filters }: MapPageProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const theme = useResolvedTheme();
  const colors = useMemo(() => getSemanticColors(theme), [theme]);

  const [mode, setMode] = useState<LayerMode>("points");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [boundaries, setBoundaries] = useState<BoundariesResponse | null>(null);
  const [crashes, setCrashes] = useState<CrashesGeoJsonResponse | null>(null);
  const [hotspots, setHotspots] = useState<HotspotsResponse | null>(null);
  const [choropleth, setChoropleth] = useState<ChoroplethResponse | null>(null);

  const [epsKm, setEpsKm] = useState<number>(15);
  const [minSamples, setMinSamples] = useState<number>(10);
  const [chMetric, setChMetric] = useState<string>("rate_per_lakh_pop");
  const [chYear, setChYear] = useState<number>(2019);

  const [selectedCrash, setSelectedCrash] = useState<CrashFeatureProperties | null>(null);
  const [selectedState, setSelectedState] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Track browser fullscreen state so map resizes cleanly.
  useEffect(() => {
    const onFsChange = () => {
      const active = document.fullscreenElement === wrapperRef.current;
      setIsFullscreen(active);
      setTimeout(() => {
        mapRef.current?.resize();
        mapRef.current?.fitBounds(INDIA_BOUNDS, { padding: active ? 28 : 12, duration: 250 });
      }, 120);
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
      // Fallback if fullscreen API is blocked in an embedded preview pane.
      setIsFullscreen((prev) => {
        const next = !prev;
        setTimeout(() => {
          mapRef.current?.resize();
          mapRef.current?.fitBounds(INDIA_BOUNDS, { padding: next ? 28 : 12, duration: 250 });
        }, 120);
        return next;
      });
    }
  };

  // Load static post-2020 official boundaries once.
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

  // Load primary crashes when filters change.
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

  // Load city-level clusters.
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

  // Load official 2016-2019 choropleth (switch 2019->2018 automatically for per_10k_km).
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

  // Render MapLibre GL map offline using local official Survey of India GeoJSON.
  useEffect(() => {
    const el = mapDivRef.current;
    if (!el || !boundaries) return;

    const isDark = theme === "dark";
    const bg = isDark ? "#0f172a" : "#eff6ff";
    const landFill = isDark ? "#1e293b" : "#f8fafc";
    const borderLine = isDark ? "#475569" : "#64748b";
    const activeField = choropleth?.value_field ?? "";

    const sources: Record<string, maplibregl.SourceSpecification> = {};
    const layers: maplibregl.LayerSpecification[] = [
      { id: "bg", type: "background", paint: { "background-color": bg } },
    ];

    if (mode === "choropleth" && choropleth?.geojson) {
      const numericVals = choropleth.rows
        .map((r) => r[activeField])
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const maxVal = numericVals.length ? Math.max(...numericVals) : 1;

      sources["choro"] = { type: "geojson", data: choropleth.geojson };
      layers.push({
        id: "choro-fill",
        type: "fill",
        source: "choro",
        paint: {
          "fill-color": [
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
          ],
          "fill-opacity": 0.9,
        },
      });
      layers.push({
        id: "choro-line",
        type: "line",
        source: "choro",
        paint: { "line-color": isDark ? "#0f172a" : "#475569", "line-width": 0.9 },
      });
    } else {
      sources["india"] = { type: "geojson", data: boundaries.geojson };
      layers.push({
        id: "india-fill",
        type: "fill",
        source: "india",
        paint: { "fill-color": landFill },
      });
      layers.push({
        id: "india-line",
        type: "line",
        source: "india",
        paint: { "line-color": borderLine, "line-width": 0.8 },
      });

      if (mode === "points" && crashes) {
        sources["crashes"] = {
          type: "geojson",
          data: crashes as unknown as GeoJSON.FeatureCollection,
        };
        // Smaller, semi-transparent points so overlapping city crashes stay readable.
        layers.push({
          id: "crash-points",
          type: "circle",
          source: "crashes",
          paint: {
            "circle-radius": [
              "match",
              ["get", "fatality_band"],
              "4+", 4.4,
              "2-3", 3.3,
              2.5,
            ],
            "circle-color": [
              "match",
              ["get", "fatality_band"],
              "4+", colors.fatalityBand["4+"],
              "2-3", colors.fatalityBand["2-3"],
              colors.fatalityBand["1"],
            ],
            "circle-opacity": 0.45,
            "circle-stroke-width": 0.3,
            "circle-stroke-color": isDark ? "#0f172a" : "#ffffff",
            "circle-stroke-opacity": 0.55,
          },
        });
      }

      if (mode === "density" && crashes) {
        sources["crashes"] = {
          type: "geojson",
          data: crashes as unknown as GeoJSON.FeatureCollection,
        };
        layers.push({
          id: "crash-heat",
          type: "heatmap",
          source: "crashes",
          paint: {
            "heatmap-weight": 1,
            "heatmap-intensity": 0.45,
            "heatmap-radius": 14,
            "heatmap-opacity": 0.85,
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
        });
      }

      if (mode === "clusters" && hotspots) {
        const fc: GeoJSON.FeatureCollection = {
          type: "FeatureCollection",
          features: hotspots.clusters.map((c) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: [c.centroid_lon, c.centroid_lat] },
            properties: c,
          })),
        };
        sources["clusters"] = { type: "geojson", data: fc };
        layers.push({
          id: "cluster-circles",
          type: "circle",
          source: "clusters",
          paint: {
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["get", "crashes"],
              10, 6,
              60, 13,
              180, 24,
            ],
            "circle-color": colors.crashes,
            "circle-opacity": 0.72,
            "circle-stroke-width": 1.5,
            "circle-stroke-color": "#ffffff",
          },
        });
      }
    }

    const style: maplibregl.StyleSpecification = {
      version: 8,
      sources,
      layers,
    };

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const map = new maplibregl.Map({
      container: el,
      style,
      bounds: INDIA_BOUNDS,
      fitBoundsOptions: { padding: 12 },
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 10,
      maxWidth: "260px",
    });

    const tooltipBg = isDark ? "#0f172a" : "#ffffff";
    const tooltipFg = isDark ? "#f1f5f9" : "#0f172a";
    const wrapTip = (html: string) =>
      `<div style="font-size:11px;line-height:1.35;color:${tooltipFg};background:${tooltipBg};padding:2px 3px;">${html}</div>`;

    map.on("mousemove", "crash-points", (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      map.getCanvas().style.cursor = "pointer";
      const p = f.properties as unknown as CrashFeatureProperties;
      popup
        .setLngLat(e.lngLat)
        .setHTML(
          wrapTip(
            `<strong>${escapeHtml(p.location)}</strong> (${escapeHtml(p.state)})<br>` +
              `${escapeHtml(p.crash_date)} &middot; ${escapeHtml(formatRoadType(p.road_type))}<br>` +
              `${escapeHtml(p.crash_type)} &middot; <strong>${escapeHtml(p.killed)} killed</strong>`
          )
        )
        .addTo(map);
    });
    map.on("mouseleave", "crash-points", () => {
      map.getCanvas().style.cursor = "";
      popup.remove();
    });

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
              `${escapeHtml(tip.crashes)} crashes &middot; <strong>${escapeHtml(tip.killed)} killed</strong>`
          )
        )
        .addTo(map);
    });
    map.on("mouseleave", "cluster-circles", () => {
      map.getCanvas().style.cursor = "";
      popup.remove();
    });

    map.on("mousemove", "choro-fill", (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f?.properties) return;
      map.getCanvas().style.cursor = "pointer";
      const p = f.properties as Record<string, unknown>;
      const stateName = getChoroplethStateName(p);
      const rawVal = p[activeField];
      const metricLabel =
        CHOROPLETH_METRICS.find((m) => m.id === chMetric)?.label ?? chMetric;
      const valText =
        typeof rawVal === "number" && Number.isFinite(rawVal)
          ? rawVal.toLocaleString(undefined, { maximumFractionDigits: 2 })
          : "Not available";
      popup
        .setLngLat(e.lngLat)
        .setHTML(
          wrapTip(
            `<strong>${escapeHtml(stateName)}</strong><br>${escapeHtml(metricLabel)} (${chYear}): <strong>${escapeHtml(valText)}</strong>`
          )
        )
        .addTo(map);
    });
    map.on("mouseleave", "choro-fill", () => {
      map.getCanvas().style.cursor = "";
      popup.remove();
    });

    map.on("click", "crash-points", (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (f?.properties) {
        setSelectedCrash(f.properties as unknown as CrashFeatureProperties);
        setSelectedState(null);
      }
    });
    map.on("click", "choro-fill", (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (f?.properties) {
        setSelectedState(f.properties as Record<string, unknown>);
        setSelectedCrash(null);
      }
    });
    map.on("click", "cluster-circles", (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (f?.properties) {
        setSelectedState(f.properties as Record<string, unknown>);
        setSelectedCrash(null);
      }
    });

    const onResize = () => map.resize();
    window.addEventListener("resize", onResize);
    mapRef.current = map;

    return () => {
      window.removeEventListener("resize", onResize);
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
  }, [boundaries, crashes, hotspots, choropleth, mode, theme, chMetric, chYear, colors]);

  const selectStyle = {
    backgroundColor: "var(--surface)",
    borderColor: "var(--border-color)",
    color: "var(--text-primary)",
  };

  return (
    <div className="space-y-2">
      {/* Compact single-row layer switcher */}
      <section
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5"
        style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}
      >
        <div className="flex flex-wrap gap-1.5">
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
                setSelectedState(null);
              }}
              className="rounded border px-2.5 py-1 text-xs font-medium"
              style={{
                borderColor: mode === id ? "var(--accent)" : "var(--border-color)",
                backgroundColor: mode === id ? "var(--surface)" : "transparent",
                color: mode === id ? "var(--accent)" : "var(--text-primary)",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === "clusters" && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              <span>Radius:</span>
              <select
                value={epsKm}
                onChange={(e) => setEpsKm(Number(e.target.value))}
                className="h-7 rounded border px-1.5 text-xs"
                style={selectStyle}
              >
                {[5, 10, 15, 25, 50].map((v) => (
                  <option key={v} value={v}>
                    {v} km
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span>Min crashes:</span>
              <select
                value={minSamples}
                onChange={(e) => setMinSamples(Number(e.target.value))}
                className="h-7 rounded border px-1.5 text-xs"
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
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              <span>Metric:</span>
              <select
                value={chMetric}
                onChange={(e) => setChMetric(e.target.value)}
                className="h-7 rounded border px-1.5 text-xs"
                style={selectStyle}
              >
                {CHOROPLETH_METRICS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span>Year:</span>
              <select
                value={chYear}
                onChange={(e) => setChYear(Number(e.target.value))}
                className="h-7 rounded border px-1.5 text-xs"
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
            </label>
          </div>
        )}
      </section>

      {error && (
        <section
          role="alert"
          className="rounded-lg border p-3 text-xs"
          style={{ borderColor: "var(--status-warn)", backgroundColor: "var(--surface-card)" }}
        >
          {error}
        </section>
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
        {/* Full-height Map Canvas fitting all of India inside 1366x768 with no page scroll */}
        <section
          ref={wrapperRef}
          className={
            isFullscreen
              ? "fixed inset-0 z-50 overflow-hidden"
              : "relative overflow-hidden rounded-lg border lg:col-span-3"
          }
          style={{ borderColor: "var(--border-color)", backgroundColor: "var(--surface-card)" }}
        >
          <div
            ref={mapDivRef}
            className={isFullscreen ? "h-dvh w-full" : "h-[calc(100dvh-186px)] min-h-[420px] w-full"}
            aria-label="Interactive road safety map of India"
          />

          <div className="absolute top-2.5 left-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={toggleFullscreen}
              className="rounded border px-2.5 py-1 text-xs font-medium shadow-sm hover:opacity-90"
              style={{
                backgroundColor: "var(--surface-card)",
                borderColor: "var(--border-color)",
                color: "var(--text-primary)",
              }}
            >
              {isFullscreen ? "Exit full screen" : "Full screen"}
            </button>
            <button
              type="button"
              onClick={() =>
                mapRef.current?.fitBounds(INDIA_BOUNDS, { padding: 12, duration: 250 })
              }
              className="rounded border px-2.5 py-1 text-xs font-medium shadow-sm hover:opacity-90"
              style={{
                backgroundColor: "var(--surface-card)",
                borderColor: "var(--border-color)",
                color: "var(--text-primary)",
              }}
            >
              Reset view
            </button>
            {loading && (
              <div
                className="rounded border px-2.5 py-1 text-xs shadow-sm"
                style={{
                  backgroundColor: "var(--surface-card)",
                  borderColor: "var(--border-color)",
                }}
              >
                Updating…
              </div>
            )}
          </div>
        </section>

        {/* Legend & Selection Details */}
        <aside
          className="flex flex-col justify-between gap-2 overflow-y-auto rounded-lg border p-3 text-xs lg:max-h-[calc(100dvh-184px)]"
          style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}
        >
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold">Legend</h3>
              {mode === "points" && (
                <ul className="mt-2 space-y-1.5">
                  <li className="flex items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: colors.fatalityBand["1"] }}
                    />
                    {formatFatalityBand("1")}
                  </li>
                  <li className="flex items-center gap-2">
                    <span
                      className="inline-block h-3 w-3 rounded-full"
                      style={{ backgroundColor: colors.fatalityBand["2-3"] }}
                    />
                    {formatFatalityBand("2-3")}
                  </li>
                  <li className="flex items-center gap-2">
                    <span
                      className="inline-block h-3.5 w-3.5 rounded-full"
                      style={{ backgroundColor: colors.fatalityBand["4+"] }}
                    />
                    {formatFatalityBand("4+")}
                  </li>
                  <li className="pt-1 text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Semi-transparent dots reduce overlap. Hover or click any dot for details.
                  </li>
                </ul>
              )}
              {mode === "density" && (
                <div className="mt-2 space-y-1">
                  <div
                    className="h-3 w-full rounded"
                    style={{
                      background:
                        "linear-gradient(90deg, #99f6e4, #2dd4bf, #5b5091, #6d28d9, #701a75)",
                    }}
                  />
                  <div className="flex justify-between text-[11px]" style={{ color: "var(--text-muted)" }}>
                    <span>Lower</span>
                    <span>Higher</span>
                  </div>
                  <p className="pt-1 leading-relaxed" style={{ color: "var(--text-muted)" }}>
                    Reported crash concentration (scaled to current view), not confirmed risk hotspots. Shaped by news coverage and city density.
                  </p>
                </div>
              )}
              {mode === "clusters" && (
                <p className="mt-1 leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  Indigo circle size shows reported crashes grouped within {epsKm} km ({hotspots?.cluster_count ?? 0} city-level clusters;{" "}
                  {hotspots?.excluded_mismatch_count ?? 0} border mismatches &gt;25 km left out). Not confirmed road-risk hotspots.
                </p>
              )}
              {mode === "choropleth" && (
                <div className="mt-2 space-y-1">
                  <div
                    className="h-3 w-full rounded"
                    style={{
                      background:
                        "linear-gradient(90deg, #ffffcc, #a1dab4, #41b6c4, #2c7fb8, #253494)",
                    }}
                  />
                  <div className="flex justify-between text-[11px]" style={{ color: "var(--text-muted)" }}>
                    <span>Low</span>
                    <span>High</span>
                  </div>
                  <p className="pt-1 leading-relaxed" style={{ color: "var(--text-muted)" }}>
                    Gray = rate not available. Old Jammu &amp; Kashmir (incl. Ladakh) shown combined; DNH+DD combined using counts only.
                  </p>
                </div>
              )}
            </div>

            <div className="border-t pt-3" style={{ borderColor: "var(--border-color)" }}>
              <h3 className="text-sm font-semibold">Selection Details</h3>
              {selectedCrash ? (
                <dl className="mt-2 space-y-1">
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
                    <dt className="inline font-semibold">Map boundary state: </dt>
                    <dd className="inline">
                      {selectedCrash.spatial_state}
                      {!selectedCrash.spatial_state_match ? " (differs from report)" : ""}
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
                  {selectedCrash.is_proxy_location && (
                    <p className="pt-1 font-medium" style={{ color: "var(--status-warn)" }}>
                      Reported at a hospital or police station ({selectedCrash.proxy_location_keyword})
                    </p>
                  )}
                </dl>
              ) : selectedState ? (
                <dl className="mt-2 space-y-1">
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
              ) : (
                <p className="mt-1 leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  Hover over any point, cluster, or state for a quick summary, or click to pin its details here.
                </p>
              )}
            </div>
          </div>

          <div
            className="border-t pt-2.5 text-[11px] leading-snug"
            style={{ borderColor: "var(--border-color)", color: "var(--text-muted)" }}
          >
            {mode === "choropleth" ? (
              <>
                Source: {choropleth?.source ?? "RA2019_A2.csv"} &middot; 2016–2019 &middot;{" "}
                {choropleth?.record_count ?? 35} areas.
              </>
            ) : mode === "clusters" ? (
              <>
                Source: {hotspots?.source ?? "News Crashes.xlsx"} &middot;{" "}
                {hotspots?.years ?? "2021-12-30 to 2023-12-30"} &middot; n ={" "}
                {hotspots?.record_count?.toLocaleString() ?? "2,892"}.
              </>
            ) : (
              <>
                Source: {crashes?.source ?? "News Crashes.xlsx"} &middot;{" "}
                {crashes?.years ?? "2021-12-30 to 2023-12-30"} &middot; n ={" "}
                {crashes?.record_count?.toLocaleString() ?? "2,898"}.
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
