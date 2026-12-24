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
  const options = meta?.filter_options;
  const active = hasActiveFilters(filters);

  const selectStyle = {
    backgroundColor: "var(--surface)",
    borderColor: "var(--border-color)",
    color: "var(--text-primary)",
  };

  return (
    <section
      aria-label="Primary dataset filters"
      className="mb-5 rounded-lg border p-4"
      style={{
        backgroundColor: "var(--surface-card)",
        borderColor: "var(--border-color)",
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
            Shared Filters (Primary dataset, synced in URL)
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={buildExportUrl(filters)}
            className="rounded border px-2.5 py-1 text-xs font-medium hover:opacity-85"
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
            className="rounded border px-2.5 py-1 text-xs font-medium disabled:opacity-45"
            style={{
              borderColor: "var(--border-color)",
              backgroundColor: active ? "var(--surface)" : "transparent",
              color: "var(--text-primary)",
            }}
          >
            Reset filters
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1 text-xs">
          <span style={{ color: "var(--text-muted)" }}>State</span>
          <select
            value={filters.state}
            onChange={(e) => onChange({ ...filters, state: e.target.value })}
            className="rounded border px-2 py-1.5 text-sm"
            style={selectStyle}
          >
            <option value="">All states</option>
            {(options?.states ?? []).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span style={{ color: "var(--text-muted)" }}>Road type</span>
          <select
            value={filters.road_type}
            onChange={(e) => onChange({ ...filters, road_type: e.target.value })}
            className="rounded border px-2 py-1.5 text-sm"
            style={selectStyle}
          >
            <option value="">All road types</option>
            <option value="NH">NH (National Highway)</option>
            <option value="SH">SH (State Highway)</option>
            <option value="OR">OR (Other Road)</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span style={{ color: "var(--text-muted)" }}>Fatality band</span>
          <select
            value={filters.fatality_band}
            onChange={(e) => onChange({ ...filters, fatality_band: e.target.value })}
            className="rounded border px-2 py-1.5 text-sm"
            style={selectStyle}
          >
            <option value="">All bands</option>
            <option value="1">1 killed</option>
            <option value="2-3">2-3 killed</option>
            <option value="4+">4+ killed</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span style={{ color: "var(--text-muted)" }}>Crash year</span>
          <select
            value={filters.year}
            onChange={(e) => onChange({ ...filters, year: e.target.value })}
            className="rounded border px-2 py-1.5 text-sm"
            style={selectStyle}
          >
            <option value="">All years</option>
            <option value="2021">2021 (10 Dec crashes)</option>
            <option value="2022">2022</option>
            <option value="2023">2023</option>
          </select>
        </label>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={filters.include_2021}
            onChange={(e) => onChange({ ...filters, include_2021: e.target.checked })}
          />
          <span>Include 2021-dated crashes ({meta?.flags.crashes_2021_flagged ?? 10})</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={filters.exclude_duplicates}
            onChange={(e) => onChange({ ...filters, exclude_duplicates: e.target.checked })}
          />
          <span>Exclude extra possible duplicates (11)</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={filters.exclude_proxy_locations}
            onChange={(e) => onChange({ ...filters, exclude_proxy_locations: e.target.checked })}
          />
          <span>Exclude hospital/police proxy locations ({meta?.flags.proxy_location_rows_flagged ?? 29})</span>
        </label>
      </div>
    </section>
  );
}
