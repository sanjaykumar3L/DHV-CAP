"""Phase 5 FastAPI endpoint verification tests."""

from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import app
from backend.services import data_store as ds_module

client = TestClient(app)


def _assert_envelope(body: dict) -> None:
    assert isinstance(body.get("source"), str) and body["source"]
    assert isinstance(body.get("years"), str) and body["years"]
    assert isinstance(body.get("record_count"), int)


def test_meta_endpoint():
    resp = client.get("/api/meta")
    assert resp.status_code == 200
    body = resp.json()
    _assert_envelope(body)
    assert len(body["datasets"]) == 5
    assert body["flags"]["proxy_location_rows_flagged"] == 29
    assert body["flags"]["spatial_state_mismatches_flagged"] == 17


def test_summary_endpoint_and_filters():
    resp = client.get("/api/summary")
    assert resp.status_code == 200
    body = resp.json()
    _assert_envelope(body)
    assert body["record_count"] == 2898
    assert body["summary"]["total_killed"] == 6584

    # Exclude duplicates -> 2,887
    dup_resp = client.get("/api/summary?exclude_duplicates=true")
    assert dup_resp.status_code == 200
    assert dup_resp.json()["record_count"] == 2887
    assert dup_resp.json()["summary"]["total_killed"] == 6551

    # Exclude proxy locations -> 2,869
    proxy_resp = client.get("/api/summary?exclude_proxy_locations=true")
    assert proxy_resp.status_code == 200
    assert proxy_resp.json()["record_count"] == 2869

    # Exclude 2021 -> 2,888
    y21_resp = client.get("/api/summary?include_2021=false")
    assert y21_resp.status_code == 200
    assert y21_resp.json()["record_count"] == 2888

    # Validation error cases
    assert client.get("/api/summary?road_type=EXPRESSWAY").status_code == 400
    assert client.get("/api/summary?fatality_band=5+").status_code == 400
    assert client.get("/api/summary?start_date=2023-06-01&end_date=2022-01-01").status_code == 400
    assert client.get("/api/summary?start_date=not-a-date").status_code == 400


def test_crashes_geojson_endpoint():
    resp = client.get("/api/crashes?road_type=NH&limit=50")
    assert resp.status_code == 200
    body = resp.json()
    _assert_envelope(body)
    assert body["type"] == "FeatureCollection"
    assert body["record_count"] == 961
    assert body["returned_count"] == 50
    first = body["features"][0]
    assert first["geometry"]["type"] == "Point"
    assert "is_proxy_location" in first["properties"]
    assert "has_polygon_overlap" in first["properties"]
    assert "overlapping_states" in first["properties"]

    ap_resp = client.get("/api/crashes?state=Andhra%20Pradesh&limit=500")
    assert ap_resp.status_code == 200
    yanam = next(f["properties"] for f in ap_resp.json()["features"] if f["properties"]["s_no"] == 213)
    assert yanam["has_polygon_overlap"] is True
    assert yanam["overlapping_states"] == "Andhra Pradesh, Puducherry"
    assert yanam["state"] == "Andhra Pradesh"
    assert yanam["spatial_state"] == "Andhra Pradesh"


def test_distributions_endpoint_unfiltered_and_filtered():
    unfiltered = client.get("/api/distributions")
    assert unfiltered.status_code == 200
    _assert_envelope(unfiltered.json())
    assert unfiltered.json()["record_count"] == 2898

    filtered = client.get("/api/distributions?road_type=SH")
    assert filtered.status_code == 200
    _assert_envelope(filtered.json())
    assert filtered.json()["record_count"] == 480


def test_trends_endpoint_keeps_datasets_separate():
    all_resp = client.get("/api/trends")
    assert all_resp.status_code == 200
    _assert_envelope(all_resp.json())
    assert set(all_resp.json()["datasets"].keys()) == {
        "primary", "national", "time_of_day", "monthly_stl"
    }

    nat_resp = client.get("/api/trends?dataset=national")
    assert nat_resp.status_code == 200
    _assert_envelope(nat_resp.json())
    assert nat_resp.json()["record_count"] == 27
    assert "spearman_associations_1994_2017" not in nat_resp.json()

    assert client.get("/api/trends?dataset=merged").status_code == 400


def test_associations_endpoint_p_display_and_city_bias_note():
    resp = client.get("/api/associations")
    assert resp.status_code == 200
    body = resp.json()
    _assert_envelope(body)
    assert body["associations"]["road_type_vs_fatality_band"]["p_display"] == "p < 0.001"
    city_interp = body["associations"]["million_plus_vs_fatality_band"]["interpretation"].lower()
    assert "million-plus cities" in city_interp
    assert "all other places" in city_interp
    assert "reporting bias" in city_interp


def test_boundaries_endpoint_separate_ladakh():
    resp = client.get("/api/boundaries")
    assert resp.status_code == 200
    body = resp.json()
    _assert_envelope(body)
    assert body["record_count"] == 36
    names = {f["properties"]["state_ut"] for f in body["geojson"]["features"]}
    assert "Ladakh" in names
    assert "Jammu and Kashmir" in names


def test_choropleth_endpoint_and_2019_km_validation():
    resp = client.get("/api/choropleth?metric=rate_per_lakh_pop&year=2019")
    assert resp.status_code == 200
    body = resp.json()
    _assert_envelope(body)
    assert body["record_count"] == 35
    assert len(body["geojson"]["features"]) == 35

    dnhdd = next(r for r in body["rows"] if r["choropleth_name"] == "Dadra and Nagar Haveli and Daman and Diu")
    assert dnhdd["accidents_2019"] == 137
    assert dnhdd["rate_per_lakh_pop_2019"] is None

    # 2019 rate_per_10k_km is not in RA2019_A2.csv -> must return 400
    assert client.get("/api/choropleth?metric=rate_per_10k_km&year=2019").status_code == 400
    assert client.get("/api/choropleth?metric=rate_per_10k_km&year=2018&include_geometry=false").status_code == 200


def test_hotspots_endpoint_with_and_without_proxy():
    with_proxy = client.get("/api/hotspots?eps_km=15&min_samples=10")
    assert with_proxy.status_code == 200
    b1 = with_proxy.json()
    _assert_envelope(b1)
    assert "city-level clusters of reported fatal crashes" in b1["title"].lower()
    assert b1["excluded_mismatch_count"] == 6
    assert b1["explained_boundary_changes_kept"] == 2
    assert b1["record_count"] == 2892
    assert b1["cluster_count"] == 27

    without_proxy = client.get("/api/hotspots?eps_km=15&min_samples=10&exclude_proxy_locations=true")
    assert without_proxy.status_code == 200
    b2 = without_proxy.json()
    _assert_envelope(b2)
    assert b2["record_count"] == 2863
    assert b2["cluster_count"] == 27

    # Validation check
    assert client.get("/api/hotspots?eps_km=500").status_code == 400 or client.get("/api/hotspots?eps_km=500").status_code == 422


def test_quality_and_export_endpoints():
    q_resp = client.get("/api/quality")
    assert q_resp.status_code == 200
    _assert_envelope(q_resp.json())
    assert q_resp.json()["quality_report"]["raw_files_untouched"] is True

    exp_resp = client.get("/api/export?state=Kerala")
    assert exp_resp.status_code == 200
    assert "text/csv" in exp_resp.headers["content-type"]
    assert "X-Record-Count" in exp_resp.headers
    assert int(exp_resp.headers["X-Record-Count"]) > 0
    header = exp_resp.text.splitlines()[0]
    assert header.startswith("s_no,crash_date")
    assert ",has_polygon_overlap,overlapping_states," in header

    import csv, io
    ap_csv = client.get("/api/export?state=Andhra%20Pradesh")
    assert ap_csv.status_code == 200
    rows = list(csv.DictReader(io.StringIO(ap_csv.text)))
    yanam_row = next(r for r in rows if r["s_no"] == "213")
    assert yanam_row["has_polygon_overlap"] == "True"
    assert yanam_row["overlapping_states"] == "Andhra Pradesh, Puducherry"


def test_post_evaluation_writes_to_temp_csv(tmp_path: Path, monkeypatch):
    """Redirect evaluations CSV to tmp_path so real data/processed/ stays clean."""
    temp_csv = tmp_path / "evaluations.csv"
    monkeypatch.setattr(ds_module, "EVALUATIONS_CSV", temp_csv)

    payload = {
        "participant_id": "test-only",
        "session_id": "sess-1",
        "task_id": "task-1",
        "design_variant": "A",
        "presentation_order": 1,
        "response_value": "NH",
        "is_correct": True,
        "elapsed_ms": 4200,
        "confidence_rating": 4,
    }
    resp = client.post("/api/evaluation", json=payload)
    assert resp.status_code == 200
    assert resp.json()["status"] == "saved"
    assert resp.json()["total_responses"] == 1
    assert temp_csv.is_file()

    # Duplicate (session_id, task_id, design_variant) -> 409, no extra row written
    dup_resp = client.post("/api/evaluation", json=payload)
    assert dup_resp.status_code == 409
    assert len(temp_csv.read_text(encoding="utf-8").splitlines()) == 2

    # Different design_variant in same session/task -> allowed (200)
    resp_b = client.post(
        "/api/evaluation",
        json={**payload, "design_variant": "B", "presentation_order": 2, "response_value": "SH"},
    )
    assert resp_b.status_code == 200
    assert resp_b.json()["total_responses"] == 2

    # Invalid payloads -> 422
    for bad in [
        {**payload, "design_variant": "C"},
        {**payload, "elapsed_ms": -5},
        {**payload, "confidence_rating": 6},
        {**payload, "response_value": ""},
        {**payload, "notes": "x" * 501},
    ]:
        assert client.post("/api/evaluation", json=bad).status_code == 422

    # Simulate application restart with fresh DataStore and FastAPI instance
    import backend.routers.analytics as analytics_module
    from backend.main import create_app
    from fastapi.testclient import TestClient

    restarted_store = ds_module.DataStore()
    monkeypatch.setattr(ds_module, "store", restarted_store)
    monkeypatch.setattr(analytics_module, "store", restarted_store)

    restarted_client = TestClient(create_app())
    export_resp = restarted_client.get("/api/evaluation/export")
    assert export_resp.status_code == 200
    assert export_resp.headers["X-Record-Count"] == "2"
    lines = export_resp.text.splitlines()
    assert len(lines) == 3  # header + 2 persisted rows
    assert restarted_client.post("/api/evaluation", json=payload).status_code == 409


def test_evaluation_export_header_only_when_missing(tmp_path: Path, monkeypatch):
    missing_csv = tmp_path / "does_not_exist.csv"
    monkeypatch.setattr(ds_module, "EVALUATIONS_CSV", missing_csv)

    resp = client.get("/api/evaluation/export")
    assert resp.status_code == 200
    assert "text/csv" in resp.headers["content-type"]
    assert resp.headers["X-Record-Count"] == "0"
    assert resp.text.splitlines()[0].startswith("submitted_at_utc,participant_id")
    assert not missing_csv.exists()


def test_parallel_summary_and_distributions_requests():
    """Send many concurrent requests to /api/summary and /api/distributions.

    Regression test for DuckDB ResourceInUseException seen on commit 55e5c72
    when a single shared connection was used across worker threads.
    """
    from concurrent.futures import ThreadPoolExecutor

    queries = [
        "/api/summary?road_type=NH",
        "/api/distributions?road_type=NH",
        "/api/summary?road_type=SH",
        "/api/distributions?road_type=SH",
        "/api/summary?state=Maharashtra",
        "/api/distributions?state=Maharashtra",
        "/api/summary?fatality_band=4%2B",
        "/api/distributions?fatality_band=4%2B",
    ] * 4  # 32 concurrent requests

    def _hit(path: str) -> tuple[str, int]:
        # Separate TestClient per thread avoids sharing httpx client internals.
        local_client = TestClient(app)
        resp = local_client.get(path)
        return path, resp.status_code

    with ThreadPoolExecutor(max_workers=16) as pool:
        results = list(pool.map(_hit, queries))

    failures = [(p, code) for p, code in results if code != 200]
    assert not failures, f"Concurrent requests failed: {failures[:5]} (total failed: {len(failures)})"
