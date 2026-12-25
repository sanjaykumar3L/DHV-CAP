import { useState } from "react";

interface AboutDataPanelProps {
  source?: string;
  years?: string;
  recordCount?: number;
  flagged2021?: number;
  possibleDuplicates?: number;
  hospitalPoliceLocations?: number;
  stateMismatches?: number;
}

/** Always keeps "fatal crashes, news reports" visible while tucking longer notes into a collapsible panel. */
export function AboutDataPanel({
  source,
  years,
  recordCount,
  flagged2021,
  possibleDuplicates,
  hospitalPoliceLocations,
  stateMismatches,
}: AboutDataPanelProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
          style={{
            borderColor: "var(--status-warn)",
            color: "var(--status-warn)",
            backgroundColor: "var(--surface-card)",
          }}
        >
          Fatal crashes, news reports
        </span>
        {recordCount !== undefined && (
          <span style={{ color: "var(--text-muted)" }}>
            {recordCount.toLocaleString()} records{years ? ` · ${years}` : ""}
          </span>
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="rounded border px-2 py-0.5 text-[11px] font-medium hover:opacity-85"
          style={{
            borderColor: "var(--border-color)",
            backgroundColor: "var(--surface-card)",
            color: "var(--accent)",
          }}
        >
          {open ? "Hide notes" : "About this data"}
        </button>
      </div>

      {open && (
        <div
          className="mt-2 rounded-lg border p-3 leading-relaxed shadow-sm"
          style={{
            backgroundColor: "var(--surface-card)",
            borderColor: "var(--border-color)",
            color: "var(--text-muted)",
          }}
        >
          <p style={{ color: "var(--text-primary)" }}>
            <strong>Source:</strong> {source ?? "News Crashes.xlsx (Times of India media reports)"}
            {years ? ` · Years: ${years}` : ""}
            {recordCount !== undefined ? ` · Records in view: ${recordCount.toLocaleString()}` : ""}
          </p>
          <ul className="mt-1.5 list-disc space-y-1 ps-4">
            <li>
              Covers <strong>fatal crashes only</strong> reported in <em>The Times of India</em> — not all crashes in India, and shaped by news coverage.
            </li>
            <li>
              Time of day, junction type, lighting, and weather are <em>not available</em> in these news reports.
            </li>
            <li>
              Patterns show statistical <strong>associations, never causes</strong>. Separate historical government datasets are kept strictly apart.
            </li>
            {flagged2021 !== undefined && (
              <li>
                In this view: <strong>{flagged2021}</strong> dated 2021,{" "}
                <strong>{possibleDuplicates ?? 0}</strong> possible duplicate rows,{" "}
                <strong>{hospitalPoliceLocations ?? 0}</strong> hospital or police station locations, and{" "}
                <strong>{stateMismatches ?? 0}</strong> border-check mismatches (original reported state unchanged).
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
