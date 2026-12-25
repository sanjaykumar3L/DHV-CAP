import { useState } from "react";
import {
  buildExportUrl,
  hasActiveFilters,
  type MetaResponse,
  type PrimaryFilters,
} from "../api/client";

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

  const controlStyle = {
    backgroundColor: "var(--surface)",
    borderColor: "var(--border-color)",
    color: "var(--text-primary)",
  };

  return (
    <section
      aria-label="Filters"
      className="sticky top-0 z-20 mb-3 rounded-lg border px-2.5 py-2 shadow-sm backdrop-blur"
      style={{
        backgroundColor: "color-mix(in srgb, var(--surface-card) 94%, transparent)",
        borderColor: "var(--border-color)",
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Filter by state"
          value={filters.state}
          onChange={(e) => onChange({ ...filters, state: e.target.value })}
          className="h-8 min-w-[130px] flex-1 rounded border px-2 text-xs sm:flex-none"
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
          className="h-8 min-w-[140px] flex-1 rounded border px-2 text-xs sm:flex-none"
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
          className="h-8 min-w-[115px] flex-1 rounded border px-2 text-xs sm:flex-none"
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
          className="h-8 min-w-[100px] flex-1 rounded border px-2 text-xs sm:flex-none"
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
            className="h-8 rounded border px-2.5 text-xs font-medium hover:opacity-85"
            style={{
              borderColor: extraActiveCount > 0 ? "var(--accent)" : "var(--border-color)",
              backgroundColor: "var(--surface)",
              color: extraActiveCount > 0 ? "var(--accent)" : "var(--text-primary)",
            }}
          >
            Data options{extraActiveCount > 0 ? ` (${extraActiveCount})` : ""}
          </button>

          {showOptions && (
            <div
              className="absolute start-0 top-9 z-30 w-72 space-y-2 rounded-lg border p-3 text-xs shadow-lg sm:start-auto sm:end-0"
              style={{
                backgroundColor: "var(--surface-card)",
                borderColor: "var(--border-color)",
              }}
            >
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={filters.include_2021}
                  onChange={(e) => onChange({ ...filters, include_2021: e.target.checked })}
                  className="mt-0.5"
                />
                <span>Include 2021-dated crashes ({meta?.flags.crashes_2021_flagged ?? 10})</span>
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={filters.exclude_duplicates}
                  onChange={(e) => onChange({ ...filters, exclude_duplicates: e.target.checked })}
                  className="mt-0.5"
                />
                <span>Hide extra possible duplicates (11)</span>
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={filters.exclude_proxy_locations}
                  onChange={(e) => onChange({ ...filters, exclude_proxy_locations: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  Hide hospital or police station locations ({meta?.flags.proxy_location_rows_flagged ?? 29})
                </span>
              </label>
              <p className="border-t pt-2 text-[11px]" style={{ borderColor: "var(--border-color)", color: "var(--text-muted)" }}>
                Your current filter selection can be shared by copying the page link.
              </p>
            </div>
          )}
        </div>

        <div className="ms-auto flex items-center gap-1.5">
          <a
            href={buildExportUrl(filters)}
            className="flex h-8 items-center rounded border px-2.5 text-xs font-medium hover:opacity-85"
            style={{
              borderColor: "var(--border-color)",
              color: "var(--accent)",
            }}
          >
            Export CSV
          </a>
          <button
            type="button"
            onClick={onReset}
            disabled={!active}
            className="h-8 rounded border px-2.5 text-xs font-medium disabled:opacity-45"
            style={{
              borderColor: "var(--border-color)",
              backgroundColor: active ? "var(--surface)" : "transparent",
              color: "var(--text-primary)",
            }}
          >
            Reset
          </button>
        </div>
      </div>
    </section>
  );
}
