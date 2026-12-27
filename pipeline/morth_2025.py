"""Validate official MoRTH 2025 extracted CSVs and write data/processed/morth_2025.json.

All figures come strictly from `data/raw/morth_2025/*.csv` (extracted from MoRTH
*Road Accidents in India 2025*, published 11 Dec 2026). This module NEVER merges
MoRTH rows with `News Crashes.xlsx` or older MoRTH files. For reporting-bias
context only, it computes a separate side-by-side summary comparing the
million-plus cities share of deaths in 2022 and 2023.

Usage:
  python -m pipeline.morth_2025
"""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any

import geopandas as gpd

PROJECT_ROOT = Path(__file__).resolve().parents[1]
RAW_MORTH_DIR = PROJECT_ROOT / "data" / "raw" / "morth_2025"
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
OUT_JSON = PROCESSED_DIR / "morth_2025.json"

SOURCE_METADATA = {
    "title": "Road Accidents in India 2025",
    "publisher": "Transport Research Wing, Ministry of Road Transport and Highways (MoRTH), Government of India",
    "published_date": "2026-12-11",
    "source_url": "https://morth.gov.in/backend/documents/uploaded/Road%20Accidents%20in%20India%202025.pdf",
    "pdf_sha256": "39d30468012632ab3b8b6210636b208b69ddf118011673b84b0d4a2393ac19a4",
    "licence_note": (
        "Official Government of India publication (MoRTH). MoRTH affiliate policy "
        "(iahe.morth.gov.in/en/website-policies) permits free reproduction without "
        "specific permission provided the source is prominently acknowledged and "
        "reproduced accurately. (morth.gov.in/en/copyright-policy was not statically readable.)"
    ),
    "years": "1970-2025 (varies by table; see each section)",
    "separation_rule": (
        "Kept strictly separate from News Crashes.xlsx (Times of India, 2021-12-30 to 2023-12-30) "
        "and legacy supporting files (RA2019_A2.csv, Road_Accidents_India.xls, data3, month2)."
    ),
}

EXPECTED_NATIONAL_TOTALS = {
    2021: {"accidents": 412432, "killed": 153972, "injured": 384448},
    2022: {"accidents": 461312, "killed": 168491, "injured": 443366},
    2023: {"accidents": 480583, "killed": 172890, "injured": 462825},
    2024: {"accidents": 487707, "killed": 177175, "injured": 471441},
    2025: {"accidents": 503945, "killed": 184769, "injured": 494321},
}


def _read_csv(name: str) -> list[dict[str, str]]:
    path = RAW_MORTH_DIR / name
    if not path.is_file():
        raise FileNotFoundError(f"Missing MoRTH 2025 CSV: {path}")
    with path.open("r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def _opt_int(val: str) -> int | None:
    s = val.strip()
    return int(s) if s else None


def _opt_float(val: str) -> float | None:
    s = val.strip()
    return float(s) if s else None


def _build_states(rows: list[dict[str, str]]) -> list[dict[str, Any]]:
    if len(rows) != 36:
        raise ValueError(f"Expected 36 States/UTs in state_totals, found {len(rows)}")
    out: list[dict[str, Any]] = []
    for r in rows:
        out.append(
            {
                "state_ut": r["state_ut"],
                "accidents_2021": int(r["accidents_2021"]),
                "accidents_2022": int(r["accidents_2022"]),
                "accidents_2023": int(r["accidents_2023"]),
                "accidents_2024": int(r["accidents_2024"]),
                "accidents_2025": int(r["accidents_2025"]),
                "killed_2021": int(r["killed_2021"]),
                "killed_2022": int(r["killed_2022"]),
                "killed_2023": int(r["killed_2023"]),
                "killed_2024": int(r["killed_2024"]),
                "killed_2025": int(r["killed_2025"]),
                "severity_2025": float(r["severity_2025"]),
            }
        )

    for yr, exp in EXPECTED_NATIONAL_TOTALS.items():
        acc_sum = sum(row[f"accidents_{yr}"] for row in out)
        kil_sum = sum(row[f"killed_{yr}"] for row in out)
        if acc_sum != exp["accidents"]:
            raise ValueError(f"state_totals accidents_{yr}: {acc_sum} != {exp['accidents']}")
        if kil_sum != exp["killed"]:
            raise ValueError(f"state_totals killed_{yr}: {kil_sum} != {exp['killed']}")

    return out


def _build_safety_factors(rows: list[dict[str, str]]) -> dict[str, list[dict[str, Any]]]:
    groups: dict[str, list[dict[str, Any]]] = {
        "traffic_violation": [],
        "junction_type": [],
        "weather_condition": [],
        "safety_devices": [],
    }
    for r in rows:
        fg = r["factor_group"]
        item = {
            "factor_group": fg,
            "category": r["category"],
            "year": int(r["year"]),
            "accidents": _opt_int(r["accidents"]),
            "killed": int(r["killed"]),
            "injured": int(r["injured"]),
            "source_table": r["source_table"],
        }
        if fg in ("safety_device_helmet", "safety_device_seatbelt"):
            item["device"] = "Helmet (non-use)" if "helmet" in fg else "Seatbelt (non-use)"
            groups["safety_devices"].append(item)
        elif fg in groups:
            groups[fg].append(item)
        else:
            raise ValueError(f"Unexpected factor_group: {fg}")

    for fg in ("traffic_violation", "junction_type", "weather_condition"):
        for yr in (2024, 2025):
            subset = [x for x in groups[fg] if x["year"] == yr]
            exp = EXPECTED_NATIONAL_TOTALS[yr]
            acc_sum = sum(x["accidents"] or 0 for x in subset)
            kil_sum = sum(x["killed"] for x in subset)
            inj_sum = sum(x["injured"] for x in subset)
            if acc_sum != exp["accidents"] or kil_sum != exp["killed"] or inj_sum != exp["injured"]:
                raise ValueError(
                    f"safety_factors {fg} {yr} mismatch: ({acc_sum},{kil_sum},{inj_sum}) != {exp}"
                )
    return groups


def _build_time_of_day(rows: list[dict[str, str]]) -> list[dict[str, Any]]:
    out = [
        {
            "time_interval": r["time_interval"],
            "period": r["period"],
            "accidents_2021": int(r["accidents_2021"]),
            "accidents_2022": int(r["accidents_2022"]),
            "accidents_2023": int(r["accidents_2023"]),
            "accidents_2024": int(r["accidents_2024"]),
            "accidents_2025": int(r["accidents_2025"]),
        }
        for r in rows
    ]
    for yr, exp in EXPECTED_NATIONAL_TOTALS.items():
        s = sum(row[f"accidents_{yr}"] for row in out)
        if s != exp["accidents"]:
            raise ValueError(f"time_of_day accidents_{yr}: {s} != {exp['accidents']}")
    return out


def _build_monthly(rows: list[dict[str, str]]) -> list[dict[str, Any]]:
    out = [
        {
            "month_num": int(r["month_num"]),
            "month": r["month"],
            "accidents_2021": int(r["accidents_2021"]),
            "killed_2021": int(r["killed_2021"]),
            "accidents_2022": int(r["accidents_2022"]),
            "killed_2022": int(r["killed_2022"]),
            "accidents_2023": int(r["accidents_2023"]),
            "killed_2023": int(r["killed_2023"]),
            "accidents_2024": int(r["accidents_2024"]),
            "killed_2024": int(r["killed_2024"]),
            "accidents_2025": int(r["accidents_2025"]),
            "killed_2025": int(r["killed_2025"]),
        }
        for r in rows
    ]
    for yr, exp in EXPECTED_NATIONAL_TOTALS.items():
        a_sum = sum(row[f"accidents_{yr}"] for row in out)
        k_sum = sum(row[f"killed_{yr}"] for row in out)
        if a_sum != exp["accidents"] or k_sum != exp["killed"]:
            raise ValueError(f"monthly {yr} mismatch: ({a_sum},{k_sum}) != {exp}")
    return out


def _build_national_long_term(rows: list[dict[str, str]]) -> list[dict[str, Any]]:
    out = [
        {
            "year": int(r["year"]),
            "population_thousands": _opt_int(r["population_thousands"]),
            "accidents_per_lakh_pop": _opt_float(r["accidents_per_lakh_pop"]),
            "killed_per_lakh_pop": _opt_float(r["killed_per_lakh_pop"]),
            "registered_vehicles_thousands": _opt_int(r["registered_vehicles_thousands"]),
            "accidents_per_10k_vehicles": _opt_float(r["accidents_per_10k_vehicles"]),
            "killed_per_10k_vehicles": _opt_float(r["killed_per_10k_vehicles"]),
            "vehicles_per_km_road": _opt_int(r["vehicles_per_km_road"]),
        }
        for r in rows
    ]
    # Verify honest blanks for 2023-2025 registered vehicle columns.
    for row in out:
        if row["year"] >= 2023:
            for col in (
                "registered_vehicles_thousands",
                "accidents_per_10k_vehicles",
                "killed_per_10k_vehicles",
                "vehicles_per_km_road",
            ):
                if row[col] is not None:
                    raise ValueError(f"Unexpected non-blank value for {col} in {row['year']}: {row[col]}")
    return out


def _build_million_plus(rows: list[dict[str, str]]) -> list[dict[str, Any]]:
    return [
        {
            "year": int(r["year"]),
            "mpc_accidents": int(r["mpc_accidents"]),
            "all_india_accidents": int(r["all_india_accidents"]),
            "mpc_accidents_share_pct": float(r["mpc_accidents_share_pct"]),
            "mpc_killed": int(r["mpc_killed"]),
            "all_india_killed": int(r["all_india_killed"]),
            "mpc_killed_share_pct": float(r["mpc_killed_share_pct"]),
            "mpc_injured": int(r["mpc_injured"]),
            "all_india_injured": int(r["all_india_injured"]),
            "mpc_injured_share_pct": float(r["mpc_injured_share_pct"]),
            "mpc_severity": float(r["mpc_severity"]),
            "all_india_severity": float(r["all_india_severity"]),
        }
        for r in rows
    ]


def _compute_reporting_bias_benchmark(mpc_rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Compare million-plus death shares in 2022–2023: Official MoRTH vs News Crashes.xlsx.

    Strictly a side-by-side comparison — datasets remain unmerged.
    """
    parquet_path = PROCESSED_DIR / "news_crashes_spatial.parquet"
    if not parquet_path.is_file():
        return {"available": False, "reason": "news_crashes_spatial.parquet not found"}

    gdf = gpd.read_parquet(parquet_path)
    mpc_by_year = {r["year"]: r for r in mpc_rows}
    comparisons: list[dict[str, Any]] = []

    for yr in (2022, 2023):
        sub = gdf[gdf["crash_year"] == yr]
        news_killed_total = int(sub["killed"].sum())
        news_killed_mpc = int(sub.loc[sub["is_million_plus_city"], "killed"].sum())
        news_crashes_total = int(len(sub))
        news_crashes_mpc = int(sub["is_million_plus_city"].sum())
        news_killed_share = round((news_killed_mpc / news_killed_total) * 100.0, 2) if news_killed_total else 0.0
        news_crash_share = round((news_crashes_mpc / news_crashes_total) * 100.0, 2) if news_crashes_total else 0.0

        off = mpc_by_year[yr]
        comparisons.append(
            {
                "year": yr,
                "news_crashes_total": news_crashes_total,
                "news_crashes_mpc": news_crashes_mpc,
                "news_crashes_mpc_share_pct": news_crash_share,
                "news_killed_total": news_killed_total,
                "news_killed_mpc": news_killed_mpc,
                "news_killed_mpc_share_pct": news_killed_share,
                "official_killed_total": off["all_india_killed"],
                "official_killed_mpc": off["mpc_killed"],
                "official_killed_mpc_share_pct": off["mpc_killed_share_pct"],
                "share_diff_pp": round(news_killed_share - off["mpc_killed_share_pct"], 2),
                "ratio_news_to_official": (
                    round(news_killed_share / off["mpc_killed_share_pct"], 2)
                    if off["mpc_killed_share_pct"]
                    else None
                ),
            }
        )

    return {
        "available": True,
        "note": (
            "Side-by-side comparison only (datasets never merged). Compares the share of "
            "fatalities in million-plus cities inside Times of India reports (News Crashes.xlsx) "
            "against MoRTH official Table 6.1 national records. Definitions of million-plus city "
            "boundaries may differ slightly between sources; reporting bias is a possible explanation "
            "for any gap."
        ),
        "by_year": comparisons,
    }


def build_morth_2025_json() -> dict[str, Any]:
    states = _build_states(_read_csv("morth_2025_state_totals.csv"))
    safety = _build_safety_factors(_read_csv("morth_2025_safety_factors.csv"))
    time_of_day = _build_time_of_day(_read_csv("morth_2025_time_of_day.csv"))
    monthly = _build_monthly(_read_csv("morth_2025_monthly.csv"))
    national_long_term = _build_national_long_term(_read_csv("morth_2025_national_long_term.csv"))
    million_plus = _build_million_plus(_read_csv("morth_2025_million_plus_summary.csv"))

    national_totals_5yr = [
        {
            "year": yr,
            "accidents": EXPECTED_NATIONAL_TOTALS[yr]["accidents"],
            "killed": EXPECTED_NATIONAL_TOTALS[yr]["killed"],
            "injured": EXPECTED_NATIONAL_TOTALS[yr]["injured"],
            "severity": round((EXPECTED_NATIONAL_TOTALS[yr]["killed"] / EXPECTED_NATIONAL_TOTALS[yr]["accidents"]) * 100.0, 1),
        }
        for yr in sorted(EXPECTED_NATIONAL_TOTALS)
    ]

    payload = {
        "source": f"MoRTH {SOURCE_METADATA['title']} (official PDF, {SOURCE_METADATA['published_date']})",
        "years": SOURCE_METADATA["years"],
        "record_count": {
            "states": len(states),
            "safety_factors": sum(len(v) for v in safety.values()),
            "time_of_day": len(time_of_day),
            "monthly": len(monthly),
            "national_long_term": len(national_long_term),
            "million_plus_summary": len(million_plus),
        },
        "metadata": SOURCE_METADATA,
        "national_totals_5yr": national_totals_5yr,
        "limitations": [
            "Official police-reported totals; non-fatal reporting completeness varies sharply across states (e.g., 2025 severity ranges from 7.6 killed/100 accidents in Kerala to 85.6 in Mizoram).",
            "Table 1.8 registered-vehicle counts and vehicle-normalized rates for 2023-2025 are marked 'Data not available' in the published PDF and remain blank (null).",
            "Traffic violation and safety-device figures reflect reported involvement/non-use at police investigation, not necessarily sole causation.",
            "Kept strictly separate from News Crashes.xlsx (2021-2023 media reports) and legacy supporting datasets (1970-2019).",
        ],
        "states": states,
        "safety": safety,
        "time_of_day": time_of_day,
        "monthly": monthly,
        "trends": national_long_term,
        "cities": million_plus,
        "reporting_bias_benchmark": _compute_reporting_bias_benchmark(million_plus),
    }

    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def main() -> None:
    payload = build_morth_2025_json()
    print(f"Wrote {OUT_JSON}")
    bm = payload["reporting_bias_benchmark"]
    if bm.get("available"):
        for r in bm["by_year"]:
            print(
                f"  Benchmark {r['year']}: News MPC killed share = {r['news_killed_mpc_share_pct']}% "
                f"({r['news_killed_mpc']}/{r['news_killed_total']}) vs Official MoRTH = "
                f"{r['official_killed_mpc_share_pct']}% (diff {r['share_diff_pp']:+.2f} pp, "
                f"ratio {r['ratio_news_to_official']}x)"
            )


if __name__ == "__main__":
    main()
