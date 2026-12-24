import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useResolvedTheme } from "./ThemeSelect";

maplibregl.setWorkerUrl(workerUrl);

interface EvalStimulusMapProps {
  mode: "point" | "density";
  boundaries: GeoJSON.FeatureCollection;
  crashes: GeoJSON.FeatureCollection;
}

/**
 * Simplified non-popup stimulus map for Evaluation Lab (Point vs Density).
 * No exact counts or hover details are exposed during timed trials.
 */
export function EvalStimulusMap({ mode, boundaries, crashes }: EvalStimulusMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const theme = useResolvedTheme();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const isDark = theme === "dark";
    const sources: Record<string, maplibregl.SourceSpecification> = {
      india: { type: "geojson", data: boundaries },
      crashes: { type: "geojson", data: crashes },
    };

    const layers: maplibregl.LayerSpecification[] = [
      { id: "bg", type: "background", paint: { "background-color": isDark ? "#0f172a" : "#eff6ff" } },
      { id: "india-fill", type: "fill", source: "india", paint: { "fill-color": isDark ? "#1e293b" : "#f8fafc" } },
      { id: "india-line", type: "line", source: "india", paint: { "line-color": isDark ? "#64748b" : "#475569", "line-width": 1.0 } },
    ];

    if (mode === "point") {
      layers.push({
        id: "eval-points",
        type: "circle",
        source: "crashes",
        paint: {
          "circle-radius": 3.8,
          "circle-color": "#0072b2",
          "circle-opacity": 0.72,
          "circle-stroke-width": 0.4,
          "circle-stroke-color": isDark ? "#0f172a" : "#ffffff",
        },
      });
    } else {
      layers.push({
        id: "eval-density",
        type: "heatmap",
        source: "crashes",
        paint: {
          "heatmap-weight": 1,
          "heatmap-intensity": 1.25,
          "heatmap-radius": 20,
          "heatmap-opacity": 0.85,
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

    const map = new maplibregl.Map({
      container: el,
      style: { version: 8, sources, layers },
      bounds: [
        [67.5, 6.2],
        [98.0, 37.5],
      ],
      fitBoundsOptions: { padding: 14 },
      attributionControl: false,
      interactive: true,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    return () => {
      map.remove();
    };
  }, [mode, boundaries, crashes, theme]);

  return (
    <div
      ref={containerRef}
      style={{ width: "100%", height: "390px" }}
      className="rounded border"
      aria-label={mode === "point" ? "Point map of reported fatal crashes" : "Density heatmap of reported fatal crashes"}
    />
  );
}
