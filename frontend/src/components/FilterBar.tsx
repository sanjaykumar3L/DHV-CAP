import { useState } from "react";
import {
  buildExportUrl,
  hasActiveFilters,
  type MetaResponse,
  type PrimaryFilters,
} from "../api/client";
import { formatFatalityBand, formatRoadType } from "../utils/display";

interface FilterBarProps {
  filters: PrimaryFilters;
  meta: MetaResponse | null;
  onChange: (next: PrimaryFilters) => void;
  onReset: () => void;
}

export function FilterBar({ filters, meta, onChange, onReset }: FilterBarProps) {
  const [showOptions, setShowOptions] = useState(false);
  const options = meta?.filter_options;
  const active = hasActiveFilters(filters);

  const extraActiveCount =
    (!filters.include_2021 ? 1 : 0) +
    (filters.exclude_duplicates ? 1 : 0) +
    (filters.exclude_proxy_locations ? 1 : 0);

  const chips: Array<{ key: string; label: string; onClear: () => void }> = [];
  if (filters.state) {
    chips.push({
      key: "state",
      label: filters.state,
      onClear: () => onChange({ ...filters, state: "" }),
    });
  }
  if (filters.road_type) {
    chips.push({
      key: "road",
      label: formatRoadType(filters.road_type),
      onClear: () => onChange({ ...filters, road_type: "" }),
    });
  }
  if (filters.fatality_band) {
    chips.push({
      key: "band",
      label: formatFatalityBand(filters.fatality_band),
      onClear: () => onChange({ ...filters, fatality_band: "" }),
    });
  }
  if (filters.year) {
    chips.push({
      key: "year",
      label: `Year: ${filters.year}`,
      onClear: () => onChange({ ...filters, year: "" }),
    });
  }
  if (!filters.include_2021) {
    chips.push({
      key: "no2021",
      label: "2021 hidden",
      onClear: () => onChange({ ...filters, include_2021: true }),
    });
  }
  if (filters.exclude_duplicates) {
    chips.push({
      key: "nodup",
      label: "Duplicates hidden",
      onClear: () => onChange({ ...filters, exclude_duplicates: false }),
    });
  }
  if (filters.exclude_proxy_locations) {
    chips.push({
      key: "noproxy",
      label: "Hospital/police hidden",
      onClear: () => onChange({ ...filters, exclude_proxy_locations: false }),
    });
  }

  const controlStyle = {
    backgroundColor: "var(--surface-subtle)",
    borderColor: "var(--border-color)",
    color: "var(--text-primary)",
  };

  return (
    <section
      aria-label="Filters"
      className="sticky top-0 z-20 mb-3 rounded-xl border px-3 py-2 backdrop-blur-md"
      style={{
        backgroundColor: "color-mix(in srgb, var(--surface-card) 92%, transparent)",
        borderColor: "var(--border-color)",
        boxShadow: "var(--shadow-card)",
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Filter by state"
          value={filters.state}
          onChange={(e) => onChange({ ...filters, state: e.target.value })}
          className="h-8 min-w-[130px] flex-1 rounded-lg border px-2 text-xs font-medium sm:flex-none"
          style={controlStyle}
        >
          <option value="">All states</option>
          {(options?.states ?? []).map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by road type"
          value={filters.road_type}
          onChange={(e) => onChange({ ...filters, road_type: e.target.value })}
          className="h-8 min-w-[140px] flex-1 rounded-lg border px-2 text-xs font-medium sm:flex-none"
          style={controlStyle}
        >
          <option value="">All road types</option>
          <option value="NH">National highway</option>
          <option value="SH">State highway</option>
          <option value="OR">Other roads</option>
        </select>

        <select
          aria-label="Filter by fatality band"
          value={filters.fatality_band}
          onChange={(e) => onChange({ ...filters, fatality_band: e.target.value })}
          className="h-8 min-w-[115px] flex-1 rounded-lg border px-2 text-xs font-medium sm:flex-none"
          style={controlStyle}
        >
          <option value="">All fatalities</option>
          <option value="1">1 killed</option>
          <option value="2-3">2–3 killed</option>
          <option value="4+">4+ killed</option>
        </select>

        <select
          aria-label="Filter by crash year"
          value={filters.year}
          onChange={(e) => onChange({ ...filters, year: e.target.value })}
          className="h-8 min-w-[95px] flex-1 rounded-lg border px-2 text-xs font-medium sm:flex-none"
          style={controlStyle}
        >
          <option value="">All years</option>
          <option value="2021">2021</option>
          <option value="2022">2022</option>
          <option value="2023">2023</option>
        </select>

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            aria-expanded={showOptions}
            className="h-8 rounded-lg border px-2.5 text-xs font-medium hover:opacity-85"
            style={{
              borderColor: extraActiveCount > 0 ? "var(--accent)" : "var(--border-color)",
              backgroundColor: extraActiveCount > 0 ? "var(--accent-soft)" : "var(--surface-subtle)",
              color: extraActiveCount > 0 ? "var(--accent)" : "var(--text-primary)",
            }}
          >
            Data options{extraActiveCount > 0 ? ` (${extraActiveCount})` : ""}
          </button>

          {showOptions && (
            <div className="analytics-popover absolute start-0 top-10 z-30 w-72 space-y-2.5 p-3.5 text-xs sm:start-auto sm:end-0">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Record flags</span>
                <button
                  type="button"
                  onClick={() => setShowOptions(false)}
                  className="text-[11px] hover:underline"
                  style={{ color: "var(--text-muted)" }}
                >
                  Close
                </button>
              </div>
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  checked={filters.include_2021}
                  onChange={(e) => onChange({ ...filters, include_2021: e.target.checked })}
                  className="mt-0.5"
                />
                <span>Include 2021-dated crashes ({meta?.flags.crashes_2021_flagged ?? 10})</span>
              </label>
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  checked={filters.exclude_duplicates}
                  onChange={(e) => onChange({ ...filters, exclude_duplicates: e.target.checked })}
                  className="mt-0.5"
                />
                <span>Hide extra possible duplicates (11)</span>
              </label>
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  checked={filters.exclude_proxy_locations}
                  onChange={(e) =>
                    onChange({ ...filters, exclude_proxy_locations: e.target.checked })
                  }
                  className="mt-0.5"
                />
                <span>
                  Hide hospital or police station sites ({meta?.flags.proxy_location_rows_flagged ?? 29})
                </span>
              </label>
              <p
                className="border-t pt-2 text-[11px]"
                style={{ borderColor: "var(--border-color)", color: "var(--text-muted)" }}
              >
                Copy the browser URL to share this exact view.
              </p>
            </div>
          )}
        </div>

        <div className="ms-auto flex items-center gap-1.5">
          <a
            href={buildExportUrl(filters)}
            className="flex h-8 items-center rounded-lg border px-2.5 text-xs font-medium hover:opacity-85"
            style={{
              borderColor: "var(--border-color)",
              backgroundColor: "var(--surface-subtle)",
              color: "var(--accent)",
            }}
          >
            Export CSV
          </a>
          <button
            type="button"
            onClick={onReset}
            disabled={!active}
            className="h-8 rounded-lg border px-2.5 text-xs font-medium disabled:opacity-40"
            style={{
              borderColor: active ? "var(--accent)" : "var(--border-color)",
              backgroundColor: active ? "var(--accent-soft)" : "transparent",
              color: active ? "var(--accent)" : "var(--text-primary)",
            }}
          >
            Reset
          </button>
        </div>
      </div>

      {chips.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-2" style={{ borderColor: "var(--border-color)" }}>
          <span className="text-[10.5px] font-medium" style={{ color: "var(--text-muted)" }}>
            Active:
          </span>
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={c.onClear}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium hover:opacity-80"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent)",
              }}
              aria-label={`Remove filter ${c.label}`}
            >
              <span>{c.label}</span>
              <span aria-hidden="true">&times;</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
