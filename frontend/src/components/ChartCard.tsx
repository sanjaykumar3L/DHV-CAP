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
      className="flex flex-col rounded-lg border p-4"
      style={{
        backgroundColor: "var(--surface-card)",
        borderColor: "var(--border-color)",
      }}
    >
      <div className="mb-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">{title}</h3>
          {hint && (
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              {hint}
            </span>
          )}
        </div>
        <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
          {finding}
        </p>
      </div>

      <div className="min-w-0 flex-1">{children}</div>

      <footer
        className="mt-2 border-t pt-2 text-[11px] leading-snug"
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
