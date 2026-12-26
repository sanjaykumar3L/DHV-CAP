/** Pure formatters for MapLibre hover tooltips and selection details.
 *
 * Matches exact property names returned by backend/services/data_store.py
 * (clusters: most_common_location, dominant_spatial_state, crashes, killed, injured)
 * and choropleth_ra2019_2016_2019.geojson (choropleth_name, rate_note, ...).
 */

export interface DetailRow {
  label: string;
  value: string;
}

export function formatNumber(raw: unknown, maxDecimals = 2): string {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw.toLocaleString(undefined, { maximumFractionDigits: maxDecimals });
  }
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return parsed.toLocaleString(undefined, { maximumFractionDigits: maxDecimals });
    }
    return raw;
  }
  return "Not available";
}

export function formatClusterTooltipData(props: Record<string, unknown>): {
  title: string;
  location: string;
  state: string;
  crashes: string;
  killed: string;
} {
  const clusterId = props.cluster_id ?? "";
  const location = String(props.most_common_location ?? props.nearest_location ?? "").trim();
  const state = String(props.dominant_spatial_state ?? "").trim();
  const crashes = formatNumber(props.crashes, 0);
  const killed = formatNumber(props.killed ?? props.total_killed, 0);
  return {
    title: `Cluster #${clusterId}`,
    location: location || "Area not specified",
    state,
    crashes,
    killed,
  };
}

export function buildClusterDetailRows(props: Record<string, unknown>): DetailRow[] {
  const rows: DetailRow[] = [
    { label: "Cluster #", value: String(props.cluster_id ?? "n/a") },
    {
      label: "Most common area",
      value: String(props.most_common_location ?? props.nearest_location ?? "Not specified"),
    },
  ];
  if (props.dominant_spatial_state) {
    rows.push({ label: "State / UT", value: String(props.dominant_spatial_state) });
  }
  rows.push(
    { label: "Crashes", value: formatNumber(props.crashes, 0) },
    { label: "Total killed", value: formatNumber(props.killed ?? props.total_killed, 0) },
    { label: "Total injured", value: formatNumber(props.injured ?? props.total_injured, 0) },
    {
      label: "Hospital/police locations",
      value: formatNumber(props.proxy_locations_in_cluster ?? 0, 0),
    }
  );
  return rows;
}

export function getChoroplethStateName(props: Record<string, unknown>): string {
  const name =
    props.choropleth_name ??
    props.state_ut ??
    props.display_name ??
    props.state_name ??
    props.State;
  const trimmed = String(name ?? "").trim();
  return trimmed || "Unknown area";
}

export function buildChoroplethDetailRows(
  props: Record<string, unknown>,
  metricLabel: string,
  year: number,
  activeField: string
): DetailRow[] {
  const rows: DetailRow[] = [
    { label: "State / UT", value: getChoroplethStateName(props) },
    { label: `${metricLabel} (${year})`, value: formatNumber(props[activeField], 2) },
  ];

  const accKey = `accidents_${year}`;
  if (activeField !== accKey && accKey in props) {
    rows.push({ label: `Total accidents (${year})`, value: formatNumber(props[accKey], 0) });
  }

  const shareKey = `share_${year}`;
  if (activeField !== shareKey && shareKey in props) {
    const shareVal = props[shareKey];
    rows.push({
      label: `National share (${year})`,
      value:
        typeof shareVal === "number" && Number.isFinite(shareVal)
          ? `${shareVal.toFixed(2)}%`
          : "Not available",
    });
  }

  if (props.is_combined_boundary && props.rate_note) {
    rows.push({ label: "Boundary note", value: String(props.rate_note) });
  }

  return rows;
}

export function formatPolygonOverlapWarning(crash: {
  state: string;
  spatial_state?: string;
  has_polygon_overlap?: boolean;
  overlapping_states?: string | null;
}): string | null {
  if (!crash.has_polygon_overlap) return null;
  const rawStates = String(crash.overlapping_states ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const selected = crash.spatial_state || crash.state;
  const candidatesText =
    rawStates.length >= 2
      ? `both ${rawStates.slice(0, -1).join(", ")} and ${rawStates[rawStates.length - 1]} polygons contain`
      : "multiple state/UT polygons contain";
  return (
    `Polygon overlap: ${candidatesText} this point. ` +
    `${selected} is selected using the source-reported state, not independent geographic verification.`
  );
}

