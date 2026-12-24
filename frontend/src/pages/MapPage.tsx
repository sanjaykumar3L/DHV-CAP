import { useEffect, useRef, useState } from "react";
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

export function MapPage({ filters }: MapPageProps) {
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const theme = useResolvedTheme();

  const [mode, setMode] = useState<LayerMode>("points");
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

  // Load DBSCAN city-level clusters.
  useEffect(() => {
    if (mode !== "clusters") return;
    let cancelled = false;
    setLoading(true);
    fetchHotspots(epsKm, minSamples, filters.exclude_proxy_locations, filters.exclude_duplicates, filters.include_2021)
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
  }, [mode, epsKm, minSamples, filters.exclude_proxy_locations, filters.exclude_duplicates, filters.include_2021]);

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

  // Render MapLibre GL map cleanly offline using local official Survey of India GeoJSON.
  useEffect(() => {
    const el = mapDivRef.current;
    if (!el || !boundaries) return;

    const isDark = theme === "dark";
    const bg = isDark ? "#0f172a" : "#eff6ff";
    const landFill = isDark ? "#1e293b" : "#f8fafc";
    const borderLine = isDark ? "#475569" : "#64748b";

    const sources: Record<string, maplibregl.SourceSpecification> = {};
    const layers: maplibregl.LayerSpecification[] = [
      { id: "bg", type: "background", paint: { "background-color": bg } },
    ];

    if (mode === "choropleth" && choropleth?.geojson) {
      const field = choropleth.value_field;
      const numericVals = choropleth.rows
        .map((r) => r[field])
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
            ["==", ["typeof", ["get", field]], "number"],
            [
              "interpolate",
              ["linear"],
              ["get", field],
              0, "#ffffcc",
              maxVal * 0.25, "#a1dab4",
              maxVal * 0.5, "#41b6c4",
              maxVal * 0.75, "#2c7fb8",
              maxVal, "#253494",
            ],
            isDark ? "#334155" : "#cbd5e1", // Missing / not available (e.g. Telangana, combined DNH+DD rates)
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
        layers.push({
          id: "crash-points",
          type: "circle",
          source: "crashes",
          paint: {
            "circle-radius": [
              "match",
              ["get", "fatality_band"],
              "4+", 5.5,
              "2-3", 4.2,
              3.2,
            ],
            "circle-color": [
              "match",
              ["get", "fatality_band"],
              "4+", "#d55e00",
              "2-3", "#e69f00",
              "#0072b2",
            ],
            "circle-opacity": 0.78,
            "circle-stroke-width": 0.5,
            "circle-stroke-color": isDark ? "#0f172a" : "#ffffff",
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
            "heatmap-intensity": 1.1,
            "heatmap-radius": 18,
            "heatmap-opacity": 0.82,
            "heatmap-color": [
              "interpolate",
              ["linear"],
              ["heatmap-density"],
              0, "rgba(0,0,0,0)",
              0.2, "#41b6c4",
              0.5, "#e69f00",
              0.8, "#d55e00",
              1, "#991b1b",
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
              10, 7,
              60, 14,
              180, 26,
            ],
            "circle-color": "#d55e00",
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
      bounds: [
        [67.5, 6.2],
        [98.0, 37.5],
      ],
      fitBoundsOptions: { padding: 18 },
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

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

    map.on("mouseenter", "crash-points", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "crash-points", () => { map.getCanvas().style.cursor = ""; });
    map.on("mouseenter", "choro-fill", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "choro-fill", () => { map.getCanvas().style.cursor = ""; });
    map.on("mouseenter", "cluster-circles", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "cluster-circles", () => { map.getCanvas().style.cursor = ""; });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [boundaries, crashes, hotspots, choropleth, mode, theme]);

  const selectStyle = {
    backgroundColor: "var(--surface)",
    borderColor: "var(--border-color)",
    color: "var(--text-primary)",
  };

  return (
    <div className="space-y-4">
      {/* Layer switcher & mode-specific controls */}
      <section className="rounded-lg border p-4" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["points", "Reported Fatal Points"],
              ["density", "Density Heatmap"],
              ["clusters", "City-level clusters of reported fatal crashes"],
              ["choropleth", "Official Choropleth (2016–2019)"],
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
              className="rounded border px-3 py-1.5 text-xs font-medium"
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
          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2">
              <span>Radius (km):</span>
              <select value={epsKm} onChange={(e) => setEpsKm(Number(e.target.value))} className="rounded border px-2 py-1" style={selectStyle}>
                {[5, 10, 15, 25, 50].map((v) => <option key={v} value={v}>{v} km</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2">
              <span>Min crashes:</span>
              <select value={minSamples} onChange={(e) => setMinSamples(Number(e.target.value))} className="rounded border px-2 py-1" style={selectStyle}>
                {[5, 10, 15, 20].map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
            {hotspots && (
              <span style={{ color: "var(--text-muted)" }}>
                <strong>{hotspots.cluster_count}</strong> clusters &middot; {hotspots.clustered_crashes.toLocaleString()} clustered &middot; {hotspots.excluded_mismatch_count} mismatches &gt; 25 km excluded (2 J&amp;K→Ladakh kept).
              </span>
            )}
          </div>
        )}

        {mode === "choropleth" && (
          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2">
              <span>Metric:</span>
              <select value={chMetric} onChange={(e) => setChMetric(e.target.value)} className="rounded border px-2 py-1" style={selectStyle}>
                {CHOROPLETH_METRICS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2">
              <span>Year:</span>
              <select value={chYear} onChange={(e) => setChYear(Number(e.target.value))} className="rounded border px-2 py-1" style={selectStyle}>
                {[2016, 2017, 2018, 2019].map((yr) => (
                  <option key={yr} value={yr} disabled={chMetric === "rate_per_10k_km" && yr === 2019}>
                    {yr}{chMetric === "rate_per_10k_km" && yr === 2018 ? "(P)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <span style={{ color: "var(--text-muted)" }}>
              Separate dataset (RA2019_A2.csv, 2016–2019). Gray = rate not available (Telangana pop rate; combined DNH+DD rates).
            </span>
          </div>
        )}
      </section>

      {error && (
        <section role="alert" className="rounded-lg border p-4 text-sm" style={{ borderColor: "var(--status-warn)", backgroundColor: "var(--surface-card)" }}>
          {error}
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Map Canvas */}
        <section className="relative overflow-hidden rounded-lg border lg:col-span-2" style={{ borderColor: "var(--border-color)", backgroundColor: "var(--surface-card)" }}>
          <div ref={mapDivRef} style={{ width: "100%", height: "500px" }} aria-label="Interactive road safety map of India" />
          {loading && (
            <div className="pointer-events-none absolute top-3 left-3 rounded border px-2.5 py-1 text-xs" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
              Updating layer…
            </div>
          )}
        </section>

        {/* Legend & Detail Panel */}
        <aside className="space-y-4 rounded-lg border p-4 text-xs" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
          <div>
            <h3 className="text-sm font-semibold">Legend</h3>
            {mode === "points" && (
              <ul className="mt-2 space-y-1.5">
                <li className="flex items-center gap-2"><span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: "#0072b2" }} /> 1 killed (fatality band)</li>
                <li className="flex items-center gap-2"><span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: "#e69f00" }} /> 2–3 killed</li>
                <li className="flex items-center gap-2"><span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: "#d55e00" }} /> 4+ killed</li>
              </ul>
            )}
            {mode === "density" && (
              <p className="mt-1" style={{ color: "var(--text-muted)" }}>Low (teal) → Medium (amber) → High (dark red) density of reported fatal crashes. Reflects media reporting &amp; city coverage.</p>
            )}
            {mode === "clusters" && (
              <p className="mt-1" style={{ color: "var(--text-muted)" }}>Circle size reflects crash count inside each <strong>city-level cluster of reported fatal crashes</strong> (DBSCAN in metric CRS EPSG:7755).</p>
            )}
            {mode === "choropleth" && (
              <div className="mt-2 space-y-1">
                <div className="h-3 w-full rounded" style={{ background: "linear-gradient(90deg, #ffffcc, #a1dab4, #41b6c4, #2c7fb8, #253494)" }} />
                <div className="flex justify-between text-[11px]" style={{ color: "var(--text-muted)" }}>
                  <span>Low</span>
                  <span>High</span>
                </div>
                <p className="pt-1" style={{ color: "var(--text-muted)" }}>Gray = not available. Old Jammu &amp; Kashmir incl. Ladakh combined; DNH+DD combined using counts only.</p>
              </div>
            )}
          </div>

          <div className="border-t pt-3" style={{ borderColor: "var(--border-color)" }}>
            <h3 className="text-sm font-semibold">Selection Details</h3>
            {selectedCrash ? (
              <dl className="mt-2 space-y-1">
                <div><dt className="inline font-semibold">Location: </dt><dd className="inline">{selectedCrash.location}</dd></div>
                <div><dt className="inline font-semibold">Date: </dt><dd className="inline">{selectedCrash.crash_date} ({selectedCrash.crash_weekday})</dd></div>
                <div><dt className="inline font-semibold">Reported state: </dt><dd className="inline">{selectedCrash.state}</dd></div>
                <div><dt className="inline font-semibold">Spatial polygon: </dt><dd className="inline">{selectedCrash.spatial_state} {!selectedCrash.spatial_state_match ? "(mismatch flagged)" : ""}</dd></div>
                <div><dt className="inline font-semibold">Road / Crash: </dt><dd className="inline">{selectedCrash.road_type} · {selectedCrash.crash_type}</dd></div>
                <div><dt className="inline font-semibold">Vehicles: </dt><dd className="inline">{selectedCrash.vehicle_1} / {selectedCrash.vehicle_object_2}</dd></div>
                <div><dt className="inline font-semibold">Killed / Injured: </dt><dd className="inline">{selectedCrash.killed} / {selectedCrash.injured}</dd></div>
                {selectedCrash.is_proxy_location && (
                  <p className="pt-1 font-medium" style={{ color: "var(--status-warn)" }}>
                    Flagged proxy location ({selectedCrash.proxy_location_keyword})
                  </p>
                )}
              </dl>
            ) : selectedState ? (
              <dl className="mt-2 space-y-1">
                {Object.entries(selectedState).slice(0, 8).map(([k, v]) => (
                  <div key={k}><dt className="inline font-semibold">{k}: </dt><dd className="inline">{v === null || v === "" ? "not available" : String(v)}</dd></div>
                ))}
              </dl>
            ) : (
              <p className="mt-1" style={{ color: "var(--text-muted)" }}>Click a crash point, cluster circle, or choropleth state to inspect details.</p>
            )}
          </div>

          <div className="border-t pt-3 text-[11px] leading-snug" style={{ borderColor: "var(--border-color)", color: "var(--text-muted)" }}>
            {mode === "choropleth" ? (
              <>Source: {choropleth?.source ?? "RA2019_A2.csv"} &middot; Years: 2016–2019 &middot; n = {choropleth?.record_count ?? 35} units.</>
            ) : mode === "clusters" ? (
              <>Source: {hotspots?.source ?? "News Crashes.xlsx"} &middot; Years: {hotspots?.years ?? "2021-12-30 to 2023-12-30"} &middot; n = {hotspots?.record_count?.toLocaleString() ?? "2,892"} clustered input.</>
            ) : (
              <>Source: {crashes?.source ?? "News Crashes.xlsx"} &middot; Years: {crashes?.years ?? "2021-12-30 to 2023-12-30"} &middot; n = {crashes?.record_count?.toLocaleString() ?? "2,898"}. Boundary: official Survey of India outline (separate Ladakh).</>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
