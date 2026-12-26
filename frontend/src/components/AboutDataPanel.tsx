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

/** Always keeps "Fatal crashes, news reports" visible; opens details in an overlay popover. */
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
    <div className="relative text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
          style={{
            backgroundColor: "var(--status-warn-soft)",
            color: "var(--status-warn)",
          }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: "currentColor" }}
            aria-hidden="true"
          />
          Fatal crashes, news reports
        </span>
        {recordCount !== undefined && (
          <span className="text-[11px] font-medium tabular-nums" style={{ color: "var(--text-muted)" }}>
            {recordCount.toLocaleString()} records
            {years && !years.toLowerCase().includes("various") ? ` · ${years}` : ""}
          </span>
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium hover:opacity-85"
          style={{
            borderColor: "var(--border-color)",
            backgroundColor: "var(--surface-card)",
            color: "var(--accent)",
          }}
        >
          {open ? "Close notes" : "About this data"}
        </button>
      </div>

      {open && (
        <div
          className="analytics-popover absolute end-0 top-8 z-40 w-[min(92vw,420px)] p-3.5 text-xs leading-relaxed"
          style={{ color: "var(--text-muted)" }}
        >
          <p className="font-semibold" style={{ color: "var(--text-primary)" }}>
            {source ?? "News Crashes.xlsx (Times of India media reports)"}
          </p>
          <p className="mt-0.5 text-[11px]">
            {years ? `${years}` : "2021-12-30 to 2023-12-30"}
            {recordCount !== undefined ? ` · ${recordCount.toLocaleString()} records in view` : ""}
          </p>
          <ul className="mt-2 list-disc space-y-1 ps-4">
            <li>
              <strong>Fatal crashes only</strong> reported in <em>The Times of India</em> — not all Indian crashes.
            </li>
            <li>
              Time of day, junction, lighting, and weather are <strong>not available</strong> in this source.
            </li>
            <li>
              Shows <strong>associations, never causes</strong>. Government datasets stay strictly separate.
            </li>
            {flagged2021 !== undefined && (
              <li>
                Flags in view: <strong>{flagged2021}</strong> from 2021,{" "}
                <strong>{possibleDuplicates ?? 0}</strong> dup rows,{" "}
                <strong>{hospitalPoliceLocations ?? 0}</strong> hospital/police sites,{" "}
                <strong>{stateMismatches ?? 0}</strong> border checks.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
