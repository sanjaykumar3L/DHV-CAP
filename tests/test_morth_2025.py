"""Tests for official MoRTH 'Road Accidents in India 2025' CSVs, loader, and API."""

from __future__ import annotations

import csv
from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import app
from pipeline.morth_2025 import EXPECTED_NATIONAL_TOTALS, RAW_MORTH_DIR

client = TestClient(app)


def _read_csv(name: str) -> list[dict[str, str]]:
    with (RAW_MORTH_DIR / name).open("r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def test_morth_2025_csvs_match_official_totals_and_boundaries() -> None:
    states = _read_csv("morth_2025_state_totals.csv")
    assert len(states) == 36
    names = {r["state_ut"] for r in states}
    assert "Ladakh" in names
    assert "Jammu & Kashmir" in names
    assert "Dadra & Nagar Haveli and Daman & Diu" in names
    assert "Telangana" in names

    for yr, exp in EXPECTED_NATIONAL_TOTALS.items():
        assert sum(int(r[f"accidents_{yr}"]) for r in states) == exp["accidents"]
        assert sum(int(r[f"killed_{yr}"]) for r in states) == exp["killed"]

    tod = _read_csv("morth_2025_time_of_day.csv")
    assert len(tod) == 9
    for yr, exp in EXPECTED_NATIONAL_TOTALS.items():
        assert sum(int(r[f"accidents_{yr}"]) for r in tod) == exp["accidents"]

    monthly = _read_csv("morth_2025_monthly.csv")
    assert len(monthly) == 12
    for yr, exp in EXPECTED_NATIONAL_TOTALS.items():
        assert sum(int(r[f"accidents_{yr}"]) for r in monthly) == exp["accidents"]
        assert sum(int(r[f"killed_{yr}"]) for r in monthly) == exp["killed"]

    safety = _read_csv("morth_2025_safety_factors.csv")
    assert len(safety) == 38
    for fg in ("traffic_violation", "junction_type", "weather_condition"):
        for yr in (2024, 2025):
            sub = [r for r in safety if r["factor_group"] == fg and int(r["year"]) == yr]
            assert sum(int(r["accidents"]) for r in sub) == EXPECTED_NATIONAL_TOTALS[yr]["accidents"]
            assert sum(int(r["killed"]) for r in sub) == EXPECTED_NATIONAL_TOTALS[yr]["killed"]
            assert sum(int(r["injured"]) for r in sub) == EXPECTED_NATIONAL_TOTALS[yr]["injured"]

    helmet = [r for r in safety if r["factor_group"] == "safety_device_helmet"]
    seatbelt = [r for r in safety if r["factor_group"] == "safety_device_seatbelt"]
    assert sum(int(r["killed"]) for r in helmet) == 59161
    assert sum(int(r["killed"]) for r in seatbelt) == 14712


def test_morth_2025_long_term_keeps_2023_2025_vehicle_columns_blank() -> None:
    lt = _read_csv("morth_2025_national_long_term.csv")
    assert len(lt) == 35
    by_year = {int(r["year"]): r for r in lt}
    assert by_year[2022]["registered_vehicles_thousands"] == "354018"
    for yr in (2023, 2024, 2025):
        for col in (
            "registered_vehicles_thousands",
            "accidents_per_10k_vehicles",
            "killed_per_10k_vehicles",
            "vehicles_per_km_road",
        ):
            assert by_year[yr][col] == ""


def test_api_morth2025_full_and_sections() -> None:
    resp = client.get("/api/morth2025")
    assert resp.status_code == 200
    body = resp.json()
    assert "MoRTH" in body["source"]
    assert body["record_count"]["states"] == 36
    assert len(body["national_totals_5yr"]) == 5
    assert body["reporting_bias_benchmark"]["available"] is True

    bm = {r["year"]: r for r in body["reporting_bias_benchmark"]["by_year"]}
    assert bm[2022]["official_killed_mpc_share_pct"] == 10.1
    assert bm[2023]["official_killed_mpc_share_pct"] == 10.0
    assert bm[2022]["news_killed_mpc_share_pct"] > bm[2022]["official_killed_mpc_share_pct"]
    assert bm[2023]["news_killed_mpc_share_pct"] > bm[2023]["official_killed_mpc_share_pct"]

    for section in ("states", "safety", "time", "monthly", "trends", "cities"):
        sresp = client.get(f"/api/morth2025?section={section}")
        assert sresp.status_code == 200
        sbody = sresp.json()
        assert sbody["section"] == section
        assert sbody["data"]
        if section == "cities":
            assert "reporting_bias_benchmark" in sbody

    bad = client.get("/api/morth2025?section=unknown")
    assert bad.status_code == 422


def test_primary_dataset_and_evaluations_untouched() -> None:
    s = client.get("/api/summary")
    assert s.status_code == 200
    summary = s.json()["summary"]
    assert summary["crashes"] == 2898
    assert summary["total_killed"] == 6584
    assert summary["total_injured"] == 7812

    eval_path = Path(__file__).resolve().parents[1] / "data" / "processed" / "evaluations.csv"
    assert not eval_path.exists()
