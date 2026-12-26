import type { ReactNode } from "react";
import { shortenSourceLabel } from "../utils/mapBasemap";

interface ChartCardProps {
  title: string;
  finding: string;
  source: string;
  years: string;
  recordCount: number;
  hint?: string;
  tag?: string;
  action?: ReactNode;
  children: ReactNode;
}

export function ChartCard({
  title,
  finding,
  source,
  years,
  recordCount,
  hint,
  tag,
  action,
  children,
}: ChartCardProps) {
  const shortSrc = shortenSourceLabel(source);
  const shortYears = years.includes(" to ")
    ? `${years.slice(0, 4)}–${years.split(" to ")[1].slice(0, 4)}`
    : years;

  return (
    <article className="analytics-card flex flex-col p-3.5 transition-shadow">
      <div className="mb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13.5px] font-semibold leading-snug tracking-tight">
            {title}
          </h3>
          <div className="flex items-center gap-2">
            {tag && (
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: "var(--surface-subtle)",
                  color: "var(--text-muted)",
                  border: "1px solid var(--border-color)",
                }}
              >
                {tag}
              </span>
            )}
            {hint && (
              <span className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                {hint}
              </span>
            )}
            {action}
          </div>
        </div>
        <p className="mt-0.5 text-[11.5px] leading-snug" style={{ color: "var(--text-muted)" }}>
          {finding}
        </p>
      </div>

      <div className="min-w-0 flex-1">{children}</div>

      <footer
        className="mt-2 flex items-center justify-between gap-2 border-t pt-1.5 text-[10.5px]"
        style={{
          borderColor: "var(--border-color)",
          color: "var(--text-muted)",
        }}
        title={`Source: ${source} · Years: ${years} · n = ${recordCount.toLocaleString()}`}
      >
        <span className="truncate">
          {shortSrc} &middot; {shortYears}
        </span>
        <span className="shrink-0 font-medium tabular-nums">
          n = {recordCount.toLocaleString()}
        </span>
      </footer>
    </article>
  );
}
