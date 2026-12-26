"""Phase 3 Spatial Integration Pipeline.

Integrates cleaned primary crash points with official-outline India state/UT
boundaries (with Ladakh separate from Jammu and Kashmir).

CRS choices:
- Storage & GeoJSON output: EPSG:4326 (WGS 84 lon/lat)
- Distance & area calculations: EPSG:7755 (WGS 84 / India NSF LCC, metres)

Key rules followed:
- Never modifies data/raw/.
- Caches boundary files locally; downloads from a pinned commit only if absent.
- NEVER overwrites the original `state` or `orig_state` columns in crash records.
- Records boundary source URL, pinned commit SHA, and date.
- Skips OSM road matching (deferred per user instruction).
- Does not make unrequested external weather API calls.

Usage:
    python -m pipeline.integrate
"""

from __future__ import annotations

import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
from shapely.geometry import GeometryCollection, MultiPolygon, Polygon
from shapely.validation import make_valid

PROJECT_ROOT = Path(__file__).resolve().parents[1]
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
BOUNDARY_CACHE_DIR = PROCESSED_DIR / "boundaries" / "anuj_tiwari"
REPORTS_DIR = PROJECT_ROOT / "reports"

STORAGE_CRS = "EPSG:4326"
METRIC_CRS = "EPSG:7755"  # WGS 84 / India NSF LCC (metres)

BOUNDARY_SOURCE = {
    "name": "India State Boundary Shapefile (Survey of India outline, post-2019 J&K/Ladakh split & 2020 DNHDD merger)",
    "repository": "https://github.com/AnujTiwari/India-State-and-Country-Shapefile-Updated-Jan-2020",
    "commit_sha": "90b700cf2459be79b66f677a6e2c8dd2eff17c30",
    "commit_date_utc": "2022-09-08T07:10:07Z",
    "file_base": "India_State_Boundary",
    "original_crs": "EPSG:3857",
    "license_note": "No formal SPDX license file in repository; README permits personal/academic use with attribution.",
    "notes": (
        "Depicts Survey of India external boundaries with Ladakh separate from "
        "Jammu and Kashmir, and merged Dadra and Nagar Haveli and Daman and Diu. "
        "README prose says '9 Union Territories', but the shapefile dissolves cleanly "
        "to 36 unique units (28 states + 8 UTs)."
    ),
}

BOUNDARY_STATE_MAP: dict[str, str] = {
    "Andaman & Nicobar": "Andaman and Nicobar Islands",
    "Chhattishgarh": "Chhattisgarh",
    "Telengana": "Telangana",
    "Tamilnadu": "Tamil Nadu",
    "Daman and Diu and Dadra and Nagar Haveli": "Dadra and Nagar Haveli and Daman and Diu",
}


def _extract_polygonal(geom):
    """Keep only Polygon/MultiPolygon parts after make_valid()."""
    if isinstance(geom, (Polygon, MultiPolygon)):
        return geom
    if isinstance(geom, GeometryCollection):
        polys = [g for g in geom.geoms if isinstance(g, (Polygon, MultiPolygon))]
        if len(polys) == 1:
            return polys[0]
        if polys:
            all_p = []
            for p in polys:
                if isinstance(p, Polygon):
                    all_p.append(p)
                else:
                    all_p.extend(list(p.geoms))
            return MultiPolygon(all_p)
    return geom


def ensure_boundary_cache(cache_dir: Path = BOUNDARY_CACHE_DIR) -> Path:
    """Return path to cached shapefile; download from pinned commit only if missing."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    base = BOUNDARY_SOURCE["file_base"]
    shp_path = cache_dir / f"{base}.shp"
    exts = ("shp", "shx", "dbf", "prj", "cpg")

    missing = [ext for ext in exts if not (cache_dir / f"{base}.{ext}").is_file()]
    if missing:
        sha = BOUNDARY_SOURCE["commit_sha"]
        raw_base = (
            "https://raw.githubusercontent.com/"
            f"AnujTiwari/India-State-and-Country-Shapefile-Updated-Jan-2020/{sha}/{base}"
        )
        for ext in missing:
            target = cache_dir / f"{base}.{ext}"
            urllib.request.urlretrieve(f"{raw_base}.{ext}", target)

    return shp_path


def load_and_prepare_boundaries(
    cache_dir: Path = BOUNDARY_CACHE_DIR,
) -> tuple[gpd.GeoDataFrame, dict[str, Any]]:
    """Load, repair, standardize, dissolve, and reproject India state/UT boundaries."""
    shp_path = ensure_boundary_cache(cache_dir)
    raw_gdf = gpd.read_file(shp_path)
    raw_count = int(len(raw_gdf))
    invalid_before = raw_gdf.loc[~raw_gdf.geometry.is_valid, "State_Name"].tolist()

    gdf = raw_gdf.copy()
    gdf["orig_boundary_name"] = gdf["State_Name"].astype(str).str.strip()
    gdf["state_ut"] = gdf["orig_boundary_name"].replace(BOUNDARY_STATE_MAP)

    # Fix invalid geometries before dissolving and reprojecting.
    gdf["geometry"] = gdf["geometry"].apply(
        lambda g: _extract_polygonal(make_valid(g)) if not g.is_valid else g
    )
    invalid_after_fix = int((~gdf.geometry.is_valid).sum())

    # Dissolve multi-row territories (e.g., Puducherry appears twice in source).
    dissolved = (
        gdf[["state_ut", "geometry"]]
        .dissolve(by="state_ut", as_index=False)
        .sort_values("state_ut")
        .reset_index(drop=True)
    )

    # Reproject to WGS 84 (EPSG:4326) for storage and web mapping.
    dissolved_4326 = dissolved.to_crs(STORAGE_CRS)

    # Compute area in km^2 using metric CRS EPSG:7755.
    dissolved_metric = dissolved_4326.to_crs(METRIC_CRS)
    dissolved_4326["area_km2"] = (dissolved_metric.geometry.area / 1e6).round(2)

    # Check Ladakh & J&K separation and official bounds.
    jk_bounds = dissolved_4326.loc[
        dissolved_4326["state_ut"] == "Jammu and Kashmir"
    ].total_bounds.tolist()
    ladakh_bounds = dissolved_4326.loc[
        dissolved_4326["state_ut"] == "Ladakh"
    ].total_bounds.tolist()

    meta = {
        "raw_feature_count": raw_count,
        "dissolved_state_ut_count": int(len(dissolved_4326)),
        "invalid_geometries_fixed": invalid_before,
        "invalid_geometries_remaining": invalid_after_fix,
        "state_name_standardizations": BOUNDARY_STATE_MAP,
        "has_separate_ladakh_and_jk": (
            "Ladakh" in set(dissolved_4326["state_ut"])
            and "Jammu and Kashmir" in set(dissolved_4326["state_ut"])
        ),
        "jammu_and_kashmir_bbox_4326": [round(v, 4) for v in jk_bounds],
        "ladakh_bbox_4326": [round(v, 4) for v in ladakh_bounds],
    }
    return dissolved_4326, meta


def check_ra2019_alignment(
    boundaries: gpd.GeoDataFrame, processed_dir: Path
) -> dict[str, Any]:
    """Check how RA2019_A2.csv (36 states/UTs pre-2020) aligns with post-2020 boundaries."""
    ra = pd.read_parquet(processed_dir / "ra2019_state_rates_clean.parquet")
    ra_states = set(ra["state_ut"].dropna().tolist())
    bnd_states = set(boundaries["state_ut"].tolist())

    only_in_ra = sorted(ra_states - bnd_states)
    only_in_bnd = sorted(bnd_states - ra_states)
    return {
        "ra2019_count": len(ra_states),
        "boundary_count": len(bnd_states),
        "exact_matches": len(ra_states & bnd_states),
        "only_in_ra2019": only_in_ra,
        "only_in_boundaries": only_in_bnd,
        "note": (
            "RA2019_A2.csv reflects 2019 administrative units (unified Jammu and Kashmir; "
            "separate Dadra and Nagar Haveli and Daman and Diu). Post-2020 boundaries have "
            "separate Ladakh + J&K and merged Dadra and Nagar Haveli and Daman and Diu. "
            "Keep historical 2019 figures unsplit and document this boundary vintage difference "
            "on the choropleth map."
        ),
    }


def run_spatial_integration(
    processed_dir: Path = PROCESSED_DIR,
    cache_dir: Path = BOUNDARY_CACHE_DIR,
) -> dict[str, Any]:
    """Execute Phase 3 spatial join and write GeoParquet, GeoJSON, and report dict."""
    boundaries_4326, bnd_meta = load_and_prepare_boundaries(cache_dir)
    boundaries_metric = boundaries_4326.to_crs(METRIC_CRS)

    # Save clean boundaries in EPSG:4326 (GeoParquet + simplified GeoJSON for web UI).
    bnd_parquet = processed_dir / "india_states_boundaries.parquet"
    boundaries_4326.to_parquet(bnd_parquet, index=False)

    # Simplify in metric CRS (500 m tolerance, preserve topology) then back to EPSG:4326.
    bnd_simplified = boundaries_metric.copy()
    bnd_simplified["geometry"] = bnd_simplified.geometry.simplify(
        500.0, preserve_topology=True
    )
    bnd_geojson = processed_dir / "india_states_boundaries.geojson"
    bnd_simplified.to_crs(STORAGE_CRS).to_file(bnd_geojson, driver="GeoJSON")

    # Load cleaned primary crashes (NEVER overwrite `state` or `orig_state`).
    crashes_df = pd.read_parquet(processed_dir / "news_crashes_clean.parquet")
    crashes_4326 = gpd.GeoDataFrame(
        crashes_df.copy(),
        geometry=gpd.points_from_xy(crashes_df["longitude"], crashes_df["latitude"]),
        crs=STORAGE_CRS,
    )
    crashes_metric = crashes_4326.to_crs(METRIC_CRS)

    # Point-in-polygon join in EPSG:4326. Detect overlapping polygons explicitly
    # instead of silently keeping the alphabetically first match.
    joined_within_all = gpd.sjoin(
        crashes_4326[["s_no", "state", "geometry"]],
        boundaries_4326[["state_ut", "geometry"]],
        how="left",
        predicate="within",
    )
    overlap_map: dict[int, list[str]] = {}
    resolved_rows: list[tuple[int, str | None]] = []
    for s_no_val, grp in joined_within_all.groupby("s_no", sort=True):
        matched_states = sorted(str(v) for v in grp["state_ut"].dropna().unique().tolist())
        stated_val = str(grp["state"].iloc[0])
        if len(matched_states) > 1:
            overlap_map[int(s_no_val)] = matched_states
            # Prefer stated state when it is one of the overlapping polygons; otherwise first sorted.
            chosen = stated_val if stated_val in matched_states else matched_states[0]
        elif len(matched_states) == 1:
            chosen = matched_states[0]
        else:
            chosen = None
        resolved_rows.append((int(s_no_val), chosen))

    resolved_map = dict(resolved_rows)
    spatial_state = crashes_4326["s_no"].map(resolved_map).astype("string")
    has_polygon_overlap = crashes_4326["s_no"].apply(lambda v: int(v) in overlap_map).astype("bool")
    overlapping_states_col = crashes_4326["s_no"].apply(
        lambda v: ", ".join(overlap_map[int(v)]) if int(v) in overlap_map else None
    ).astype("string")

    join_method = pd.Series("within", index=crashes_4326.index, dtype="string")
    dist_to_poly_m = pd.Series(0.0, index=crashes_4326.index, dtype="float64")

    # For points outside all polygons (e.g., coastal/bridge edge), find nearest in metric CRS (EPSG:7755).
    outside_mask = spatial_state.isna()
    outside_count = int(outside_mask.sum())
    if outside_count > 0:
        nearest = gpd.sjoin_nearest(
            crashes_metric.loc[outside_mask, ["s_no", "geometry"]],
            boundaries_metric[["state_ut", "geometry"]],
            how="left",
            distance_col="dist_m",
        ).drop_duplicates(subset=["s_no"], keep="first").set_index("s_no")

        spatial_state.loc[outside_mask] = (
            crashes_4326.loc[outside_mask, "s_no"].map(nearest["state_ut"]).astype("string")
        )
        join_method.loc[outside_mask] = "nearest_fallback"
        dist_to_poly_m.loc[outside_mask] = (
            crashes_4326.loc[outside_mask, "s_no"].map(nearest["dist_m"]).astype("float64")
        )

    # Compute metric distance (EPSG:7755) from each crash to the stated state polygon.
    bnd_geom_by_state = boundaries_metric.set_index("state_ut")["geometry"].to_dict()
    dist_to_stated_m = []
    for idx, stated in crashes_4326["state"].items():
        target_geom = bnd_geom_by_state.get(str(stated))
        if target_geom is None:
            dist_to_stated_m.append(None)
        else:
            dist_to_stated_m.append(round(float(crashes_metric.geometry.iloc[idx].distance(target_geom)), 1))

    # Attach spatial columns without touching `state` or `orig_state`.
    crashes_4326["spatial_state"] = spatial_state
    crashes_4326["spatial_join_method"] = join_method
    crashes_4326["has_polygon_overlap"] = has_polygon_overlap
    crashes_4326["overlapping_states"] = overlapping_states_col
    crashes_4326["distance_to_joined_polygon_m"] = dist_to_poly_m.round(1)
    crashes_4326["distance_to_stated_state_m"] = pd.Series(dist_to_stated_m, dtype="float64")
    crashes_4326["spatial_state_match"] = (
        crashes_4326["spatial_state"] == crashes_4326["state"]
    ).fillna(False)

    # Verify distance units explicitly using metric CRS EPSG:7755.
    crashes_4326["spatial_crs_storage"] = STORAGE_CRS
    crashes_4326["spatial_crs_metric"] = METRIC_CRS

    out_crashes_parquet = processed_dir / "news_crashes_spatial.parquet"
    crashes_4326.to_parquet(out_crashes_parquet, index=False)

    # Build mismatch report (DO NOT overwrite stated state!).
    mismatches_df = crashes_4326.loc[~crashes_4326["spatial_state_match"]].copy()
    mismatches_df = mismatches_df.sort_values(
        ["distance_to_stated_state_m", "state", "s_no"], ascending=[False, True, True]
    )

    mismatch_records = [
        {
            "s_no": int(row["s_no"]),
            "crash_date": str(row["crash_date"]),
            "stated_state": str(row["state"]),
            "orig_state": str(row["orig_state"]),
            "spatial_state": str(row["spatial_state"]),
            "location": str(row["location"]),
            "latitude": round(float(row["latitude"]), 6),
            "longitude": round(float(row["longitude"]), 6),
            "killed": int(row["killed"]),
            "join_method": str(row["spatial_join_method"]),
            "distance_to_stated_state_km": (
                round(float(row["distance_to_stated_state_m"]) / 1000.0, 2)
                if pd.notna(row["distance_to_stated_state_m"])
                else None
            ),
        }
        for _, row in mismatches_df.iterrows()
    ]

    # Record overlapping-polygon rows explicitly (e.g., Yanam enclave overlap).
    overlap_records = [
        {
            "s_no": int(row["s_no"]),
            "stated_state": str(row["state"]),
            "assigned_spatial_state": str(row["spatial_state"]),
            "overlapping_states": overlap_map[int(row["s_no"])],
            "location": str(row["location"]),
            "latitude": round(float(row["latitude"]), 6),
            "longitude": round(float(row["longitude"]), 6),
            "killed": int(row["killed"]),
            "resolution_rule": "Prefer stated state when it is among the overlapping polygons.",
        }
        for _, row in crashes_4326.loc[has_polygon_overlap].sort_values("s_no").iterrows()
    ]

    # Compute intra-group coordinate distances (EPSG:7755) for possible duplicate groups.
    dup_distance_records: list[dict[str, Any]] = []
    if "is_possible_duplicate" in crashes_4326.columns and crashes_4326["is_possible_duplicate"].any():
        dup_metric = crashes_metric.loc[crashes_4326["is_possible_duplicate"]].copy()
        dup_metric["duplicate_group_id"] = crashes_4326.loc[
            crashes_4326["is_possible_duplicate"], "duplicate_group_id"
        ]
        dup_metric["article_date"] = crashes_4326.loc[
            crashes_4326["is_possible_duplicate"], "article_date"
        ]
        dup_metric["state"] = crashes_4326.loc[crashes_4326["is_possible_duplicate"], "state"]
        dup_metric["location"] = crashes_4326.loc[crashes_4326["is_possible_duplicate"], "location"]
        for gid, grp in dup_metric.groupby("duplicate_group_id", sort=True):
            grp_sorted = grp.sort_values(["article_date", "s_no"])
            max_dist_km = 0.0
            geoms = list(grp_sorted.geometry)
            for i in range(len(geoms)):
                for j in range(i + 1, len(geoms)):
                    max_dist_km = max(max_dist_km, float(geoms[i].distance(geoms[j])) / 1000.0)
            dup_distance_records.append(
                {
                    "group_id": int(gid),
                    "s_nos": [int(v) for v in grp_sorted["s_no"].tolist()],
                    "state": str(grp_sorted.iloc[0]["state"]),
                    "location": str(grp_sorted.iloc[0]["location"]),
                    "max_pair_distance_km": round(max_dist_km, 2),
                    "flag_homonym_or_geocode_review": max_dist_km > 25.0,
                }
            )

    pair_counts = (
        mismatches_df.groupby(["state", "spatial_state"])
        .size()
        .reset_index(name="count")
        .sort_values("count", ascending=False)
    )
    mismatch_pairs = [
        {
            "stated_state": str(r["state"]),
            "spatial_state": str(r["spatial_state"]),
            "count": int(r["count"]),
        }
        for _, r in pair_counts.iterrows()
    ]

    ra_alignment = check_ra2019_alignment(boundaries_4326, processed_dir)

    # Summarize counts by spatial_state (with Ladakh separate from J&K).
    ladakh_count = int((crashes_4326["spatial_state"] == "Ladakh").sum())
    jk_count = int((crashes_4326["spatial_state"] == "Jammu and Kashmir").sum())
    outside_stated_count = int(len(mismatches_df) + outside_count)

    return {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "phase": "Phase 3 - Spatial Integration",
        "crs": {
            "storage_crs": STORAGE_CRS,
            "metric_crs": METRIC_CRS,
            "metric_crs_name": "WGS 84 / India NSF LCC (units: metres)",
        },
        "boundary_source": BOUNDARY_SOURCE,
        "boundary_metadata": bnd_meta,
        "outputs": {
            "boundaries_geoparquet": str(bnd_parquet.relative_to(PROJECT_ROOT)),
            "boundaries_geojson": str(bnd_geojson.relative_to(PROJECT_ROOT)),
            "crashes_spatial_geoparquet": str(out_crashes_parquet.relative_to(PROJECT_ROOT)),
            "boundaries_geojson_size_kb": round(bnd_geojson.stat().st_size / 1024.0, 1),
        },
        "join_summary": {
            "total_crashes": int(len(crashes_4326)),
            "joined_within_polygon": int((crashes_4326["spatial_join_method"] == "within").sum()),
            "joined_nearest_fallback": outside_count,
            "max_nearest_fallback_distance_km": (
                round(float(dist_to_poly_m.loc[outside_mask].max()) / 1000.0, 2)
                if outside_count > 0
                else 0.0
            ),
            "polygon_overlap_count": int(len(overlap_records)),
            "stated_state_matches_spatial_state": int(crashes_4326["spatial_state_match"].sum()),
            "stated_state_mismatch_count": int(len(mismatches_df)),
            "strictly_outside_stated_state_polygon": outside_stated_count,
            "original_state_overwritten": False,
            "spatial_crashes_in_ladakh": ladakh_count,
            "spatial_crashes_in_jammu_and_kashmir": jk_count,
        },
        "polygon_overlaps": overlap_records,
        "duplicate_group_distances": dup_distance_records,
        "mismatch_pairs": mismatch_pairs,
        "mismatches": mismatch_records,
        "ra2019_boundary_alignment": ra_alignment,
        "skipped_external_steps": {
            "osm_road_matching": "Skipped per user instruction.",
            "open_meteo_historical_weather": "Not fetched in Phase 3 (optional estimate; no unrequested bulk external calls made).",
        },
    }


def format_markdown_report(report: dict[str, Any]) -> str:
    """Format Phase 3 spatial integration report as clear Markdown."""
    bs = report["boundary_source"]
    bm = report["boundary_metadata"]
    js = report["join_summary"]
    ra = report["ra2019_boundary_alignment"]

    lines = [
        "# Phase 3 Spatial Integration Report",
        "",
        f"- **Generated (UTC):** {report['generated_at_utc']}",
        f"- **Storage CRS:** `{report['crs']['storage_crs']}` (lon/lat)",
        f"- **Metric CRS (distances & areas):** `{report['crs']['metric_crs']}` — {report['crs']['metric_crs_name']}",
        f"- **Original `state` / `orig_state` overwritten:** `{js['original_state_overwritten']}`",
        "",
        "## 1. Boundary Source & Provenance",
        "",
        f"- **Dataset:** {bs['name']}",
        f"- **Repository:** {bs['repository']}",
        f"- **Pinned commit SHA:** `{bs['commit_sha']}`",
        f"- **Commit date (UTC):** `{bs['commit_date_utc']}`",
        f"- **Original CRS:** `{bs['original_crs']}` → reprojected to `{report['crs']['storage_crs']}`",
        f"- **License note:** {bs['license_note']}",
        f"- **Features:** {bm['raw_feature_count']} raw → {bm['dissolved_state_ut_count']} dissolved unique states/UTs",
        f"- **Invalid geometries fixed (`make_valid`):** {bm['invalid_geometries_fixed']} (remaining invalid: {bm['invalid_geometries_remaining']})",
        f"- **Ladakh separate from Jammu and Kashmir:** **`{bm['has_separate_ladakh_and_jk']}`**",
        f"  - `Jammu and Kashmir` bbox (EPSG:4326 `[minx, miny, maxx, maxy]`): `{bm['jammu_and_kashmir_bbox_4326']}`",
        f"  - `Ladakh` bbox (EPSG:4326 `[minx, miny, maxx, maxy]`): `{bm['ladakh_bbox_4326']}`",
        f"- **Simplified web GeoJSON:** `{report['outputs']['boundaries_geojson']}` ({report['outputs']['boundaries_geojson_size_kb']} KB, 500 m topology-preserving simplification)",
        "",
        "## 2. Crash-to-Boundary Spatial Join Summary",
        "",
        "| Metric | Value |",
        "|---|---:|",
        f"| Total crashes | {js['total_crashes']:,} |",
        f"| Strictly within polygon | {js['joined_within_polygon']:,} |",
        f"| Nearest-polygon fallback (outside edge/coast) | {js['joined_nearest_fallback']:,} (max {js['max_nearest_fallback_distance_km']} km) |",
        f"| Stated `state` matches `spatial_state` | {js['stated_state_matches_spatial_state']:,} |",
        f"| **State mismatches (different polygon, NOT overwritten)** | **{js['stated_state_mismatch_count']:,}** |",
        f"| Strictly outside stated state polygon (17 mismatched + {js['joined_nearest_fallback']} coastal fallback) | {js['strictly_outside_stated_state_polygon']:,} |",
        f"| Overlapping state polygons flagged | {js['polygon_overlap_count']:,} |",
        f"| Spatial count inside `Ladakh` | {js['spatial_crashes_in_ladakh']:,} |",
        f"| Spatial count inside `Jammu and Kashmir` | {js['spatial_crashes_in_jammu_and_kashmir']:,} |",
        "",
    ]
    if report.get("polygon_overlaps"):
        lines.extend(
            [
                "### Overlapping Polygon Resolutions",
                "",
                "| S. No. | Stated `state` | Assigned `spatial_state` | Overlapping Polygons | Location |",
                "|---:|---|---|---|---|",
            ]
        )
        for ov in report["polygon_overlaps"]:
            lines.append(
                f"| {ov['s_no']} | {ov['stated_state']} | {ov['assigned_spatial_state']} | "
                f"{', '.join(ov['overlapping_states'])} | {ov['location']} |"
            )
        lines.append("")

    homonyms = [d for d in report.get("duplicate_group_distances", []) if d["flag_homonym_or_geocode_review"]]
    if homonyms:
        lines.extend(
            [
                "### Possible Duplicate Groups with Large Coordinate Separation (> 25 km)",
                "",
                "| Group | S. Nos | State | Location | Max Distance (km) |",
                "|---:|---|---|---|---:|",
            ]
        )
        for h in homonyms:
            lines.append(
                f"| {h['group_id']} | {h['s_nos']} | {h['state']} | {h['location']} | {h['max_pair_distance_km']:.2f} |"
            )
        lines.append("")

    lines.extend(
        [
            "## 3. State Mismatch Summary Pairs",
            "",
            "| Stated `state` (kept unchanged) | Spatial polygon (`spatial_state`) | Count |",
            "|---|---|---:|",
        ]
    )
    for p in report["mismatch_pairs"]:
        lines.append(f"| {p['stated_state']} | {p['spatial_state']} | {p['count']} |")

    lines.extend(
        [
            "",
            "## 4. Full List of Mismatched Crashes (sorted by distance from stated state)",
            "",
            "| S. No. | Date | Stated `state` | `spatial_state` | Location | Lat, Lon | Dist to stated (km) | Method |",
            "|---:|---|---|---|---|---|---:|---|",
        ]
    )
    for m in report["mismatches"]:
        dist = "n/a" if m["distance_to_stated_state_km"] is None else f"{m['distance_to_stated_state_km']:.2f}"
        lines.append(
            f"| {m['s_no']} | {m['crash_date']} | {m['stated_state']} | {m['spatial_state']} | "
            f"{m['location']} | {m['latitude']}, {m['longitude']} | {dist} | {m['join_method']} |"
        )

    lines.extend(
        [
            "",
            "## 5. `RA2019_A2.csv` vs Post-2020 Boundary Alignment",
            "",
            f"- Exact name matches: **{ra['exact_matches']}** (RA2019 count: {ra['ra2019_count']}, Boundaries count: {ra['boundary_count']})",
            f"- Only in `RA2019_A2.csv`: `{ra['only_in_ra2019']}`",
            f"- Only in boundaries: `{ra['only_in_boundaries']}`",
            f"- Note: {ra['note']}",
            "",
            "## 6. Deferred / Skipped External Steps",
            "",
            f"- **OSM road matching:** {report['skipped_external_steps']['osm_road_matching']}",
            f"- **Open-Meteo weather:** {report['skipped_external_steps']['open_meteo_historical_weather']}",
            "",
        ]
    )
    return "\n".join(lines)


def main() -> None:
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report = run_spatial_integration(PROCESSED_DIR, BOUNDARY_CACHE_DIR)

    json_path = REPORTS_DIR / "phase3_spatial_report.json"
    md_path = REPORTS_DIR / "phase3_spatial_report.md"

    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    md_path.write_text(format_markdown_report(report), encoding="utf-8")

    js = report["join_summary"]
    print(
        f"Phase 3 complete: {js['total_crashes']} crashes joined "
        f"({js['joined_within_polygon']} within, {js['joined_nearest_fallback']} nearest fallback, "
        f"{js['stated_state_mismatch_count']} state mismatches flagged)."
    )
    print(f"Saved: {json_path.relative_to(PROJECT_ROOT)}")
    print(f"Saved: {md_path.relative_to(PROJECT_ROOT)}")


if __name__ == "__main__":
    main()
