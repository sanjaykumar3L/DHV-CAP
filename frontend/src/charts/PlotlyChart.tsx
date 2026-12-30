import { useEffect, useRef } from "react";
import Plotly from "plotly.js-dist-min";
import { useResolvedTheme } from "../components/ThemeSelect";

interface PlotlyChartProps {
  data: Plotly.Data[];
  layout?: Partial<Plotly.Layout>;
  ariaLabel: string;
  height?: number;
  onBarClick?: (label: string) => void;
  onSegmentClick?: (seriesName: string) => void;
}

export function PlotlyChart({
  data,
  layout = {},
  ariaLabel,
  height = 250,
  onBarClick,
  onSegmentClick,
}: PlotlyChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const theme = useResolvedTheme();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const isDark = theme === "dark";
    const textColor = isDark ? "#e2e8f0" : "#0f172a";
    const gridColor = isDark ? "#334155" : "#e2e8f0";

    const mergedLayout: Partial<Plotly.Layout> = {
      autosize: true,
      height,
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "rgba(0,0,0,0)",
      font: {
        family: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        size: 12,
        color: textColor,
      },
      margin: { l: 44, r: 14, t: 10, b: 36 },
      hoverlabel: {
        bgcolor: isDark ? "#0f172a" : "#ffffff",
        bordercolor: isDark ? "#475569" : "#cbd5e1",
        font: { color: textColor, size: 12 },
      },
      ...layout,
      xaxis: {
        gridcolor: gridColor,
        zerolinecolor: gridColor,
        automargin: true,
        ...(layout.xaxis ?? {}),
      },
      yaxis: {
        gridcolor: gridColor,
        zerolinecolor: gridColor,
        automargin: true,
        ...(layout.yaxis ?? {}),
      },
      ...(layout.yaxis2
        ? {
            yaxis2: {
              gridcolor: gridColor,
              zerolinecolor: gridColor,
              automargin: true,
              ...layout.yaxis2,
            },
          }
        : {}),
    };

    const config: Partial<Plotly.Config> = {
      displayModeBar: false,
      responsive: true,
    };

    Plotly.react(el, data, mergedLayout, config);

    const plotEl = el as HTMLDivElement & {
      on?: (
        event: string,
        cb: (ev: {
          points?: Array<{
            x?: unknown;
            y?: unknown;
            label?: unknown;
            data?: { name?: string };
          }>;
        }) => void
      ) => void;
      removeAllListeners?: (event: string) => void;
    };
    if ((onBarClick || onSegmentClick) && typeof plotEl.on === "function") {
      plotEl.removeAllListeners?.("plotly_click");
      plotEl.on("plotly_click", (ev) => {
        const pt = ev.points?.[0];
        if (!pt) return;
        if (onSegmentClick && pt.data?.name) {
          onSegmentClick(String(pt.data.name));
          return;
        }
        if (!onBarClick) return;
        const firstTrace = data[0] as { type?: string; orientation?: string } | undefined;
        const raw =
          firstTrace?.type === "treemap"
            ? pt.label
            : firstTrace?.orientation === "h"
            ? pt.y
            : pt.x;
        if (raw !== undefined && raw !== null) {
          onBarClick(String(raw));
        }
      });
    }

    const observer = new ResizeObserver(() => {
      if (el.isConnected && el.offsetWidth > 0 && el.offsetHeight > 0) {
        Plotly.Plots.resize(el);
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      plotEl.removeAllListeners?.("plotly_click");
    };
  }, [data, layout, height, theme, onBarClick, onSegmentClick]);

  useEffect(() => {
    const el = containerRef.current;
    return () => {
      if (el) Plotly.purge(el);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      className={onBarClick ? "w-full cursor-pointer" : "w-full"}
      style={{ minHeight: `${height}px` }}
    />
  );
}
