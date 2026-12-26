"""Phase 4 analysis verification tests."""

import json
from pathlib import Path

import geopandas as gpd

PROJECT_ROOT = Path(__file__).resolve().parents[1]
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
REPORTS_DIR = PROJECT_ROOT / "reports"


def test_primary_analysis_distributions_associations_and_proxy_flags():
    data = json.loads((PROCESSED_DIR / "analysis_primary.json").read_text(encoding="utf-8"))
    assert data["headline"]["all_rows"]["crashes"] == 2898
    assert data["headline"]["excluding_extra_duplicates"]["crashes"] == 2887
    assert data["headline"]["excluding_2021_rows"]["crashes"] == 2888

    # Proxy locations flagged, NOT deleted
    proxy = data["proxy_locations_flagged"]
    assert proxy["count"] == 29
    assert data["headline"]["excluding_proxy_locations"]["crashes"] == 2898 - 29

    # Fatality band counts sum to 2,898
    fb_sum = sum(item["count"] for item in data["distributions"]["fatality_band"])
    assert fb_sum == 2898

    # Very small p-values formatted as "p < 0.001"
    rt_chi = data["associations"]["road_type_vs_fatality_band"]
    assert 0.0 <= rt_chi["cramers_v"] <= 1.0
    assert rt_chi["p_display"] == "p < 0.001"
    assert "causation" in rt_chi["interpretation"].lower()

    # City test explicitly compares million-plus cities vs all other places and notes bias
    city_chi = data["associations"]["million_plus_vs_fatality_band"]
    assert city_chi["p_display"] == "p < 0.001"
    assert "million-plus cities" in city_chi["interpretation"].lower()
    assert "all other places" in city_chi["interpretation"].lower()
    assert "reporting bias" in city_chi["interpretation"].lower()


def test_national_trends_keeps_non_uniform_years_without_corr_highlights():
    data = json.loads((PROCESSED_DIR / "analysis_national_trends.json").read_text(encoding="utf-8"))
    assert len(data["series"]) == 27
    assert [r["year"] for r in data["series"]][:5] == [1970, 1980, 1990, 1994, 1995]
    assert "spearman_associations_1994_2017" not in data
    row_2017 = next(r for r in data["series"] if r["year"] == 2017)
    assert row_2017["accidents_per_10k_vehicles"] is None


def test_time_of_day_and_monthly_stl_separate_2001_2014():
    tod = json.loads((PROCESSED_DIR / "analysis_time_of_day.json").read_text(encoding="utf-8"))
    stl = json.loads((PROCESSED_DIR / "analysis_monthly_stl.json").read_text(encoding="utf-8"))
    assert tod["record_count"] == 490
    assert tod["unique_states"] == 35
    assert stl["months_in_series"] == 168
    assert len(stl["stl_series"]) == 168
    assert 0.0 <= stl["seasonal_strength"] <= 1.0


def test_choropleth_combines_jk_ladakh_and_dnhdd_counts_only():
    ch = json.loads((PROCESSED_DIR / "analysis_choropleth_ra2019.json").read_text(encoding="utf-8"))
    gdf = gpd.read_file(PROCESSED_DIR / "choropleth_ra2019_2016_2019.geojson")

    assert len(gdf) == 35
    assert ch["feature_count"] == 35
    names = set(gdf["choropleth_name"].tolist())
    assert "Jammu and Kashmir (incl. Ladakh, 2016-2019)" in names
    assert "Ladakh" not in names
    assert "Jammu and Kashmir" not in names

    dnhdd = next(r for r in ch["rows"] if r["choropleth_name"] == "Dadra and Nagar Haveli and Daman and Diu")
    assert dnhdd["accidents_2016"] == 141
    assert dnhdd["accidents_2017"] == 146
    assert dnhdd["accidents_2018"] == 156
    assert dnhdd["accidents_2019"] == 137
    for key, val in dnhdd.items():
        if key.startswith("rate_per_"):
            assert val is None, f"Combined DNHDD rate {key} must be None, got {val}"


def test_dbscan_city_level_clusters_with_and_without_proxy():
    hs = json.loads((PROCESSED_DIR / "analysis_hotspots.json").read_text(encoding="utf-8"))
    assert "city-level clusters of reported fatal crashes" in hs["title"].lower()
    assert hs["total_crashes"] == 2898
    assert hs["explained_boundary_changes_kept"] == 2
    assert hs["excluded_count"] == 6
    assert hs["with_proxy_locations"]["input_crashes"] == 2892
    assert hs["without_proxy_locations"]["input_crashes"] == 2892 - hs["proxy_locations_in_base_count"]

    excluded_snos = {r["s_no"] for r in hs["excluded_for_manual_check"]}
    assert excluded_snos == {175, 2856, 1336, 101, 2121, 2363}
    assert 1205 not in excluded_snos
    assert 2547 not in excluded_snos

    assert len(hs["with_proxy_locations"]["sensitivity_grid"]) == 20
    assert len(hs["without_proxy_locations"]["sensitivity_grid"]) == 20

    # Post-hoc 25 km observed-gap threshold documented & A/B/C all yield 27 clusters
    assert "post-hoc" in hs["exclusion_rule"].lower()
    sc = hs["scenario_comparison"]
    assert sc["A_all_2898"]["cluster_count"] == 27
    assert sc["B_excl_6_gt25km_non_ladakh"]["cluster_count"] == 27
    assert sc["C_excl_all_17_mismatches"]["cluster_count"] == 27

    primary = json.loads((PROCESSED_DIR / "analysis_primary.json").read_text(encoding="utf-8"))
    assert "epsilon_squared" in primary["associations"]["road_type_vs_killed_kruskal"]
    assert "rank_biserial_r" in primary["associations"]["day_type_vs_killed_mannwhitney"]
    assert len(primary["proxy_locations_flagged"]["additional_candidates_for_review"]) == 7

    # Phase 4 reports propagate exclusion_rule, scenario_comparison, and cluster-level sensitivity
    p4 = json.loads((REPORTS_DIR / "phase4_analysis_report.json").read_text(encoding="utf-8"))
    cs = p4["clusters_summary"]
    assert "post-hoc" in cs["exclusion_rule"].lower()
    cls_sens = cs["scenario_comparison"]["cluster_level_sensitivity"]
    assert cls_sens["A_vs_B"]["unchanged_clusters"] == 26
    assert cls_sens["B_vs_C"]["unchanged_clusters"] == 26
    assert cls_sens["A_vs_C"]["unchanged_clusters"] == 25

    ab = cls_sens["A_vs_B"]["changed_clusters"][0]
    assert ab["cluster_id"] == 12
    assert ab["ref_crashes"] == 179 and ab["tgt_crashes"] == 177
    assert ab["jaccard"] == 0.9888 and ab["centroid_shift_m"] == 224.3
    assert ab["mode_label_ties"] == ["Alipur", "Masuri", "Rohini"]

    bc = cls_sens["B_vs_C"]["changed_clusters"][0]
    assert bc["cluster_id"] == 18
    assert bc["ref_crashes"] == 64 and bc["tgt_crashes"] == 57
    assert bc["jaccard"] == 0.8906 and bc["centroid_shift_m"] == 1184.1
    assert bc["cascaded_non_mismatch_s_nos"] == [1155]
    assert bc["mode_label_ties"] == ["Lalru", "Mohali"]

    p4_md = (REPORTS_DIR / "phase4_analysis_report.md").read_text(encoding="utf-8")
    for token in ("post-hoc", "0.9888", "224.3", "0.8906", "1184.1", "1155", "Alipur, Masuri, Rohini", "Lalru, Mohali", "25 of 27"):
        assert token in p4_md, f"Missing {token!r} in phase4_analysis_report.md"
