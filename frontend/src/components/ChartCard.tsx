import type { ReactNode } from "react";

interface ChartCardProps {
  title: string;
  finding: string;
  source: string;
  years: string;
  recordCount: number;
  hint?: string;
  children: ReactNode;
}

export function ChartCard({
  title,
  finding,
  source,
  years,
  recordCount,
  hint,
  children,
}: ChartCardProps) {
  return (
    <article
      className="flex flex-col rounded-lg border p-3"
      style={{
        backgroundColor: "var(--surface-card)",
        borderColor: "var(--border-color)",
      }}
    >
      <div className="mb-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold leading-snug">{title}</h3>
          {hint && (
            <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              {hint}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-[11px] leading-snug" style={{ color: "var(--text-muted)" }}>
          {finding}
        </p>
      </div>

      <div className="min-w-0 flex-1">{children}</div>

      <footer
        className="mt-1.5 border-t pt-1.5 text-[11px] leading-snug"
        style={{
          borderColor: "var(--border-color)",
          color: "var(--text-muted)",
        }}
      >
        <span>Source: {source}</span>
        <span> &middot; Years: {years}</span>
        <span> &middot; n = {recordCount.toLocaleString()}</span>
      </footer>
    </article>
  );
}
