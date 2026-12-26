"""Phase 3 spatial integration verification tests."""

import json
from pathlib import Path

import geopandas as gpd

PROJECT_ROOT = Path(__file__).resolve().parents[1]
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
REPORTS_DIR = PROJECT_ROOT / "reports"


def test_boundaries_separate_ladakh_and_valid_crs():
    bnd = gpd.read_parquet(PROCESSED_DIR / "india_states_boundaries.parquet")
    assert bnd.crs is not None
    assert bnd.crs.to_string() == "EPSG:4326"
    assert len(bnd) == 36
    assert bool(bnd.geometry.is_valid.all())

    names = set(bnd["state_ut"].tolist())
    assert "Ladakh" in names
    assert "Jammu and Kashmir" in names
    assert "Dadra and Nagar Haveli and Daman and Diu" in names

    # Check simplified GeoJSON exists and matches 36 features
    geojson = gpd.read_file(PROCESSED_DIR / "india_states_boundaries.geojson")
    assert len(geojson) == 36
    assert geojson.crs.to_string() == "EPSG:4326"


def test_spatial_crashes_preserve_original_state_and_flag_mismatches():
    import pandas as pd

    gdf = gpd.read_parquet(PROCESSED_DIR / "news_crashes_spatial.parquet")
    clean_df = pd.read_parquet(PROCESSED_DIR / "news_crashes_clean.parquet")

    assert len(gdf) == 2898
    assert gdf.crs.to_string() == "EPSG:4326"
    assert gdf["spatial_state"].notna().all()

    # Original `state` and `orig_state` must NEVER be overwritten
    assert (gdf["state"].values == clean_df["state"].values).all()
    assert (gdf["orig_state"].values == clean_df["orig_state"].values).all()

    # Every mismatch must actually differ between stated `state` and `spatial_state`
    mismatches = gdf.loc[~gdf["spatial_state_match"]]
    assert (mismatches["state"] != mismatches["spatial_state"]).all()
    assert len(mismatches) == 17


    # Overlapping polygon (Yanam enclave) explicitly flagged rather than silently dropped
    overlaps = gdf.loc[gdf["has_polygon_overlap"]]
    assert overlaps["s_no"].tolist() == [213]
    assert "Andhra Pradesh" in overlaps["overlapping_states"].iloc[0]
    assert "Puducherry" in overlaps["overlapping_states"].iloc[0]


def test_phase3_report_records_source_crs_and_skips_osm():
    report = json.loads((REPORTS_DIR / "phase3_spatial_report.json").read_text(encoding="utf-8"))
    assert report["crs"]["storage_crs"] == "EPSG:4326"
    assert report["crs"]["metric_crs"] == "EPSG:7755"
    assert report["boundary_source"]["commit_sha"] == "90b700cf2459be79b66f677a6e2c8dd2eff17c30"
    assert report["boundary_source"]["commit_date_utc"] == "2022-09-08T07:10:07Z"
    assert report["boundary_metadata"]["has_separate_ladakh_and_jk"] is True
    assert report["join_summary"]["original_state_overwritten"] is False
    assert report["join_summary"]["strictly_outside_stated_state_polygon"] == 21
    assert report["join_summary"]["polygon_overlap_count"] == 1
    homonyms = [d for d in report["duplicate_group_distances"] if d["flag_homonym_or_geocode_review"]]
    assert {h["group_id"] for h in homonyms} == {3, 7}
    assert "skipped" in report["skipped_external_steps"]["osm_road_matching"].lower()
