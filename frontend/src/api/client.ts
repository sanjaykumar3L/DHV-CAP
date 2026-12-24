/** Shared typed API client and URL-synced filter helpers. */

export interface HealthResponse {
  status: string;
  phase: string;
  raw_data_dir: string;
  raw_files_found: string[];
  raw_files_count: number;
  message: string;
}

export interface MetaResponse {
  source: string;
  years: string;
  record_count: number;
  limitations: string[];
  flags: {
    crashes_2021_flagged: number;
    possible_duplicate_groups: number;
    possible_duplicate_rows: number;
    proxy_location_rows_flagged: number;
    spatial_state_mismatches_flagged: number;
  };
  filter_options: {
    states: string[];
    road_types: string[];
    crash_types: string[];
    vehicle_1: string[];
    fatality_bands: string[];
    years: number[];
    min_date: string;
    max_date: string;
  };
}

export interface SummaryResponse {
  source: string;
  years: string;
  record_count: number;
  limitations: string[];
  summary: {
    crashes: number;
    total_killed: number;
    total_injured: number;
    mean_killed_per_crash: number | null;
    median_killed_per_crash: number | null;
    max_killed_single_crash: number | null;
    flagged_2021_in_view: number;
    possible_duplicates_in_view: number;
    proxy_locations_in_view: number;
    state_mismatches_in_view: number;
  };
}

export interface DistributionItem {
  label: string;
  count: number;
  share_pct: number;
}

export interface DistributionsResponse {
  source: string;
  years: string;
  record_count: number;
  limitations: string[];
  distributions: {
    fatality_band?: DistributionItem[];
    killed_histogram?: DistributionItem[];
    road_type?: DistributionItem[];
    crash_type?: DistributionItem[];
    vehicle_1?: DistributionItem[];
    state_top15?: DistributionItem[];
    crash_weekday?: DistributionItem[];
    day_type?: DistributionItem[];
    million_plus_city_flag?: DistributionItem[];
  };
}

export interface PrimaryFilters {
  state: string;
  road_type: string;
  fatality_band: string;
  year: string;
  include_2021: boolean;
  exclude_duplicates: boolean;
  exclude_proxy_locations: boolean;
}

export const DEFAULT_FILTERS: PrimaryFilters = {
  state: "",
  road_type: "",
  fatality_band: "",
  year: "",
  include_2021: true,
  exclude_duplicates: false,
  exclude_proxy_locations: false,
};

export function filtersToApiQuery(filters: PrimaryFilters): string {
  const params = new URLSearchParams();
  if (filters.state) params.set("state", filters.state);
  if (filters.road_type) params.set("road_type", filters.road_type);
  if (filters.fatality_band) params.set("fatality_band", filters.fatality_band);
  if (filters.year) params.set("year", filters.year);
  if (!filters.include_2021) params.set("include_2021", "false");
  if (filters.exclude_duplicates) params.set("exclude_duplicates", "true");
  if (filters.exclude_proxy_locations) params.set("exclude_proxy_locations", "true");
  return params.toString();
}

export function searchParamsToFilters(params: URLSearchParams): PrimaryFilters {
  return {
    state: params.get("state") ?? "",
    road_type: params.get("road_type") ?? "",
    fatality_band: params.get("fatality_band") ?? "",
    year: params.get("year") ?? "",
    include_2021: params.get("include_2021") !== "false",
    exclude_duplicates: params.get("exclude_duplicates") === "true",
    exclude_proxy_locations: params.get("exclude_proxy_locations") === "true",
  };
}

export function hasActiveFilters(filters: PrimaryFilters): boolean {
  return (
    filters.state !== "" ||
    filters.road_type !== "" ||
    filters.fatality_band !== "" ||
    filters.year !== "" ||
    !filters.include_2021 ||
    filters.exclude_duplicates ||
    filters.exclude_proxy_locations
  );
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as { detail?: string };
      if (errBody.detail) message = errBody.detail;
    } catch {
      // Keep default message.
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return fetchJson<HealthResponse>("/api/health");
}

export function fetchMeta(): Promise<MetaResponse> {
  return fetchJson<MetaResponse>("/api/meta");
}

export function fetchSummary(filters: PrimaryFilters): Promise<SummaryResponse> {
  const qs = filtersToApiQuery(filters);
  return fetchJson<SummaryResponse>(qs ? `/api/summary?${qs}` : "/api/summary");
}

export function fetchDistributions(filters: PrimaryFilters): Promise<DistributionsResponse> {
  const qs = filtersToApiQuery(filters);
  return fetchJson<DistributionsResponse>(qs ? `/api/distributions?${qs}` : "/api/distributions");
}

export function buildExportUrl(filters: PrimaryFilters): string {
  const qs = filtersToApiQuery(filters);
  return qs ? `/api/export?${qs}` : "/api/export";
}
