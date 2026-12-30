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
    vehicle_object_2_top12?: DistributionItem[];
    gender?: DistributionItem[];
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

// --- Phase 7 types & fetch helpers ---

export interface CrashFeatureProperties {
  s_no: number;
  crash_date: string;
  crash_month: string;
  crash_weekday: string;
  state: string;
  spatial_state: string;
  spatial_state_match: boolean;
  has_polygon_overlap?: boolean;
  overlapping_states?: string | null;
  location: string;
  is_million_plus_city: boolean;
  road_type: string;
  crash_type: string;
  vehicle_1: string;
  vehicle_object_2: string;
  killed: number;
  injured: number;
  fatality_band: string;
  is_2021_crash: boolean;
  is_possible_duplicate: boolean;
  is_proxy_location: boolean;
  proxy_location_keyword: string | null;
}

export interface CrashFeature {
  type: "Feature";
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: CrashFeatureProperties;
}

export interface CrashesGeoJsonResponse {
  type: "FeatureCollection";
  source: string;
  years: string;
  record_count: number;
  returned_count: number;
  crs: string;
  limitations: string[];
  features: CrashFeature[];
}

export interface TrendsResponse {
  source: string;
  years: string;
  record_count: number;
  datasets: {
    primary: {
      source: string;
      years: string;
      record_count: number;
      limitations: string[];
      monthly_series: Array<{
        year_month: string;
        crashes: number;
        killed: number;
        injured: number;
        is_partial_month: boolean;
      }>;
    };
    national: {
      source: string;
      years: string;
      record_count: number;
      limitations: string[];
      series: Array<{
        year: number;
        years_since_previous: number | null;
        has_gap_from_previous: boolean;
        accidents: number;
        killed: number;
        injured: number;
        accidents_per_lakh_pop: number | null;
        accidents_per_10k_vehicles: number | null;
        killed_per_lakh_pop: number | null;
      }>;
    };
    time_of_day: {
      source: string;
      years: string;
      record_count: number;
      limitations: string[];
      day_vs_night: {
        day_06_18_accidents: number;
        day_06_18_share_pct: number;
        night_18_06_accidents: number;
        night_18_06_share_pct: number;
      };
      band_totals: Array<{
        band: string;
        is_day: boolean;
        accidents: number;
        share_pct: number;
      }>;
    };
    monthly_stl: {
      source: string;
      years: string;
      record_count: number;
      limitations: string[];
      trend_strength: number;
      seasonal_strength: number;
      peak_month_by_mean: { month: string; mean_accidents: number; seasonal_index: number };
      trough_month_by_mean: { month: string; mean_accidents: number; seasonal_index: number };
      monthly_profile: Array<{
        month_num: number;
        month: string;
        mean_accidents: number;
        seasonal_index: number;
      }>;
      stl_series: Array<{
        date: string;
        observed: number;
        trend: number;
        seasonal: number;
        residual: number;
      }>;
    };
  };
}

export interface AssociationsResponse {
  source: string;
  years: string;
  record_count: number;
  limitations: string[];
  associations: Record<
    string,
    {
      variables?: [string, string];
      test?: string;
      n?: number;
      chi2?: number;
      dof?: number;
      h_stat?: number;
      u_stat?: number;
      p_value: number;
      p_display: string;
      cramers_v?: number;
      interpretation?: string;
      note?: string;
      groups?: Array<{
        group: string;
        n: number;
        mean: number;
        median: number;
        max: number;
      }>;
    }
  >;
}

export interface BoundariesResponse {
  source: string;
  years: string;
  record_count: number;
  crs: string;
  limitations: string[];
  geojson: GeoJSON.FeatureCollection;
}

export interface ChoroplethResponse {
  source: string;
  years: string;
  record_count: number;
  selected_metric: string;
  selected_year: number;
  value_field: string;
  limitations: string[];
  combined_units_notes: Record<string, string>;
  rows: Array<Record<string, string | number | boolean | null>>;
  geojson?: GeoJSON.FeatureCollection;
}

export interface HotspotsResponse {
  title: string;
  source: string;
  years: string;
  record_count: number;
  limitations: string[];
  params: {
    eps_km: number;
    min_samples: number;
    exclude_proxy_locations: boolean;
    exclude_duplicates: boolean;
    include_2021: boolean;
  };
  explained_boundary_changes_kept: number;
  excluded_mismatch_count: number;
  excluded_for_manual_check: Array<{
    s_no: number;
    crash_date: string;
    stated_state: string;
    spatial_state: string;
    location: string;
    distance_to_stated_state_km: number;
  }>;
  proxy_locations_in_dataset: number;
  cluster_count: number;
  clustered_crashes: number;
  noise_crashes: number;
  clusters: Array<{
    cluster_id: number;
    crashes: number;
    killed: number;
    injured: number;
    proxy_locations_in_cluster: number;
    centroid_lat: number;
    centroid_lon: number;
    dominant_spatial_state: string;
    most_common_location: string;
  }>;
}

export interface QualityResponse {
  source: string;
  years: string;
  record_count: number;
  quality_report: {
    raw_files_untouched: boolean;
    skipped_optional_demo: string;
    excluded_file: string;
    datasets: {
      news_crashes: {
        before: Record<string, unknown>;
        after: Record<string, unknown>;
        totals_with_vs_without_duplicates: {
          with_duplicates: { crashes: number; total_killed: number; total_injured: number };
          without_duplicates: { crashes: number; total_killed: number; total_injured: number };
          difference_removed: { crashes: number; total_killed: number; total_injured: number };
        };
      };
      ra2019_state_rates: {
        before: { rows: number };
        after: { rows: number; rows_removed_total_summary: number };
      };
      national_trends: {
        before: { rows: number; years_recorded: number[] };
        after: { rows_interpolated_or_added: number; missing_columns_in_2017_retained: string[] };
      };
      monthly_2001_2014: {
        after: { state_changes: Record<string, { new_value: string; rows_changed: number }> };
      };
    };
  };
  spatial_summary: {
    boundary_source: { name: string; repository: string; commit_sha: string; commit_date_utc: string };
    crs: { storage_crs: string; metric_crs: string; metric_crs_name: string };
    join_summary: Record<string, number | boolean>;
    mismatches: Array<{
      s_no: number;
      crash_date: string;
      stated_state: string;
      spatial_state: string;
      location: string;
      distance_to_stated_state_km: number | null;
    }>;
  };
  proxy_locations_flagged: {
    count: number;
    keyword_counts: Record<string, number>;
    rows: Array<{
      s_no: number;
      crash_date: string;
      state: string;
      spatial_state: string;
      location: string;
      keyword: string;
      killed: number;
    }>;
  };
}

export function fetchCrashes(filters: PrimaryFilters, limit = 3000): Promise<CrashesGeoJsonResponse> {
  const qs = filtersToApiQuery(filters);
  const sep = qs ? `${qs}&limit=${limit}` : `limit=${limit}`;
  return fetchJson<CrashesGeoJsonResponse>(`/api/crashes?${sep}`);
}

export function fetchTrends(): Promise<TrendsResponse> {
  return fetchJson<TrendsResponse>("/api/trends");
}

export function fetchAssociations(): Promise<AssociationsResponse> {
  return fetchJson<AssociationsResponse>("/api/associations");
}

export function fetchBoundaries(): Promise<BoundariesResponse> {
  return fetchJson<BoundariesResponse>("/api/boundaries");
}

export function fetchChoropleth(
  metric: string,
  year: number,
  includeGeometry = true
): Promise<ChoroplethResponse> {
  return fetchJson<ChoroplethResponse>(
    `/api/choropleth?metric=${encodeURIComponent(metric)}&year=${year}&include_geometry=${includeGeometry}`
  );
}

export function fetchHotspots(
  epsKm: number,
  minSamples: number,
  excludeProxyLocations: boolean,
  excludeDuplicates: boolean,
  include2021: boolean
): Promise<HotspotsResponse> {
  const params = new URLSearchParams({
    eps_km: String(epsKm),
    min_samples: String(minSamples),
    exclude_proxy_locations: String(excludeProxyLocations),
    exclude_duplicates: String(excludeDuplicates),
    include_2021: String(include2021),
  });
  return fetchJson<HotspotsResponse>(`/api/hotspots?${params.toString()}`);
}

export function fetchQuality(): Promise<QualityResponse> {
  return fetchJson<QualityResponse>("/api/quality");
}

export interface EvaluationPayload {
  participant_id: string;
  session_id: string;
  task_id: string;
  design_variant: "A" | "B";
  presentation_order: number;
  response_value: string;
  is_correct: boolean;
  elapsed_ms: number;
  confidence_rating: number;
  notes?: string;
}

export interface EvaluationApiResponse {
  status: string;
  saved_to: string;
  total_responses: number;
}

export interface EvaluationVersionSpec {
  version_id: string;
  label: string;
  sample_size: number;
  winner: string;
  winner_count: number;
  runner_up: string;
  runner_up_count: number;
  gap_pct: number;
  is_million_plus_city?: boolean;
  year?: number;
  states?: string[];
}

export interface EvaluationPairSpec {
  pair_title: string;
  crash_types?: string[];
  heatmap_rows?: string[];
  options?: string[];
  matrix_min?: number;
  matrix_max?: number;
  version_1: EvaluationVersionSpec;
  version_2: EvaluationVersionSpec;
  gap_diff_pp: number;
  different_answers: boolean;
}

export interface EvaluationPairsResponse {
  generated_at_utc: string;
  source: string;
  gap_formula: string;
  rules: {
    min_gap_pct: number;
    max_gap_diff_pp: number;
    require_different_answers: boolean;
  };
  pairs: {
    pie_vs_bar: EvaluationPairSpec;
    rainbow_vs_viridis: EvaluationPairSpec;
    point_vs_density: EvaluationPairSpec;
  };
}

export function fetchEvaluationPairs(): Promise<EvaluationPairsResponse> {
  return fetchJson<EvaluationPairsResponse>("/api/evaluation/pairs");
}

export async function postEvaluation(payload: EvaluationPayload): Promise<EvaluationApiResponse> {
  const response = await fetch("/api/evaluation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    let message = `Failed to save evaluation (HTTP ${response.status})`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body.detail) message = body.detail;
    } catch {
      // Keep default message.
    }
    throw new Error(message);
  }
  return (await response.json()) as EvaluationApiResponse;
}

// --- Official MoRTH 2025 (strictly separate from News Crashes.xlsx) ---

export interface Morth2025StateRow {
  state_ut: string;
  accidents_2021: number;
  accidents_2022: number;
  accidents_2023: number;
  accidents_2024: number;
  accidents_2025: number;
  killed_2021: number;
  killed_2022: number;
  killed_2023: number;
  killed_2024: number;
  killed_2025: number;
  severity_2025: number;
}

export interface Morth2025SafetyItem {
  factor_group: string;
  category: string;
  year: number;
  accidents: number | null;
  killed: number;
  injured: number;
  source_table: string;
  device?: string;
}

export interface Morth2025TimeBandRow {
  time_interval: string;
  period: string;
  accidents_2021: number;
  accidents_2022: number;
  accidents_2023: number;
  accidents_2024: number;
  accidents_2025: number;
}

export interface Morth2025MonthlyRow {
  month_num: number;
  month: string;
  accidents_2021: number;
  killed_2021: number;
  accidents_2022: number;
  killed_2022: number;
  accidents_2023: number;
  killed_2023: number;
  accidents_2024: number;
  killed_2024: number;
  accidents_2025: number;
  killed_2025: number;
}

export interface Morth2025TrendRow {
  year: number;
  population_thousands: number | null;
  accidents_per_lakh_pop: number | null;
  killed_per_lakh_pop: number | null;
  registered_vehicles_thousands: number | null;
  accidents_per_10k_vehicles: number | null;
  killed_per_10k_vehicles: number | null;
  vehicles_per_km_road: number | null;
}

export interface Morth2025CitySummaryRow {
  year: number;
  mpc_accidents: number;
  all_india_accidents: number;
  mpc_accidents_share_pct: number;
  mpc_killed: number;
  all_india_killed: number;
  mpc_killed_share_pct: number;
  mpc_injured: number;
  all_india_injured: number;
  mpc_injured_share_pct: number;
  mpc_severity: number;
  all_india_severity: number;
}

export interface Morth2025Response {
  source: string;
  years: string;
  record_count: {
    states: number;
    safety_factors: number;
    time_of_day: number;
    monthly: number;
    national_long_term: number;
    million_plus_summary: number;
  };
  metadata: {
    title: string;
    publisher: string;
    published_date: string;
    source_url: string;
    pdf_sha256: string;
    licence_note: string;
    years: string;
    separation_rule: string;
  };
  national_totals_5yr: Array<{
    year: number;
    accidents: number;
    killed: number;
    injured: number;
    severity: number;
  }>;
  limitations: string[];
  states: Morth2025StateRow[];
  safety: {
    traffic_violation: Morth2025SafetyItem[];
    junction_type: Morth2025SafetyItem[];
    weather_condition: Morth2025SafetyItem[];
    safety_devices: Morth2025SafetyItem[];
  };
  time_of_day: Morth2025TimeBandRow[];
  monthly: Morth2025MonthlyRow[];
  trends: Morth2025TrendRow[];
  cities: Morth2025CitySummaryRow[];
  reporting_bias_benchmark: {
    available: boolean;
    note?: string;
    by_year?: Array<{
      year: number;
      news_crashes_total: number;
      news_crashes_mpc: number;
      news_crashes_mpc_share_pct: number;
      news_killed_total: number;
      news_killed_mpc: number;
      news_killed_mpc_share_pct: number;
      official_killed_total: number;
      official_killed_mpc: number;
      official_killed_mpc_share_pct: number;
      share_diff_pp: number;
      ratio_news_to_official: number | null;
    }>;
  };
}

export function fetchMorth2025(): Promise<Morth2025Response> {
  return fetchJson<Morth2025Response>("/api/morth2025");
}

