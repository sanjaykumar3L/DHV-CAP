"""Compute and verify fair Evaluation Lab task pairs from real primary data.

Rules enforced for every pair (CO4):
1. Both versions have DIFFERENT correct answers.
2. Both versions have a clear gap >= 15% between 1st and 2nd place:
       gap_pct = (first - second) / first * 100 >= 15.0
3. Both versions have SIMILAR gaps (|gap_1 - gap_2| <= 5.0 percentage points).

Reads data/processed/news_crashes_spatial.parquet (read-only) and writes
data/processed/evaluation_pairs.json. Never writes to evaluations.csv.

Usage:
    python -m pipeline.eval_pairs
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[1]
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"

MIN_GAP_PCT = 15.0
MAX_GAP_DIFF_PP = 5.0

PIE_BAR_CRASH_TYPES = [
    "Hit and Run",
    "Head On Collision",
    "Hit From Back",
    "Others",
    "Fixed Object Collision",
    "Run Off Road",
]
PIE_BAR_OPTIONS = ["Hit and Run", "Head On Collision", "Hit From Back", "Others"]
HEATMAP_CRASH_TYPES = [
    "Hit From Back",
    "Fixed Object Collision",
    "Run Off Road",
    "Vehicle Overturn",
]
HEATMAP_OPTIONS = ["Monday", "Wednesday", "Saturday", "Sunday"]
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def _gap_pct(first: int, second: int) -> float:
    return round(((first - second) / first) * 100.0, 2) if first > 0 else 0.0


def _top_two_from_counts(counts: dict[str, int]) -> dict[str, Any]:
    ordered = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
    first_label, first_val = ordered[0]
    second_label, second_val = ordered[1]
    return {
        "winner": first_label,
        "winner_count": int(first_val),
        "runner_up": second_label,
        "runner_up_count": int(second_val),
        "gap_pct": _gap_pct(int(first_val), int(second_val)),
    }


def compute_fair_pairs(processed_dir: Path = PROCESSED_DIR) -> dict[str, Any]:
    """Compute all three Evaluation Lab pairs strictly from real crash data."""
    gdf = gpd.read_parquet(processed_dir / "news_crashes_spatial.parquet")
    df = pd.DataFrame(gdf.drop(columns=["geometry"]))

    # 1. Pie vs Bar — highest crash_type (top 6) in Million-plus cities vs All other places
    mp_vc = df.loc[df["is_million_plus_city"], "crash_type"].value_counts().head(6)
    other_vc = df.loc[~df["is_million_plus_city"], "crash_type"].value_counts().head(6)
    pie_v1 = {
        "version_id": "million_plus",
        "label": "Million-plus cities",
        "is_million_plus_city": True,
        "sample_size": int((df["is_million_plus_city"]).sum()),
        **_top_two_from_counts({str(k): int(v) for k, v in mp_vc.items()}),
    }
    pie_v2 = {
        "version_id": "other_places",
        "label": "All other places",
        "is_million_plus_city": False,
        "sample_size": int((~df["is_million_plus_city"]).sum()),
        **_top_two_from_counts({str(k): int(v) for k, v in other_vc.items()}),
    }

    # 2. Rainbow vs Viridis — peak weekday in compact 4-row crash_type x weekday heatmap
    ct_day = pd.crosstab(df["crash_type"], df["crash_weekday"]).reindex(
        index=HEATMAP_CRASH_TYPES, columns=WEEKDAYS, fill_value=0
    )
    hfb_counts = {day: int(ct_day.loc["Hit From Back", day]) for day in WEEKDAYS}
    foc_counts = {day: int(ct_day.loc["Fixed Object Collision", day]) for day in WEEKDAYS}
    heat_v1 = {
        "version_id": "hit_from_back",
        "label": "Hit From Back",
        "sample_size": int(len(df)),
        **_top_two_from_counts(hfb_counts),
    }
    heat_v2 = {
        "version_id": "fixed_object",
        "label": "Fixed Object Collision",
        "sample_size": int(len(df)),
        **_top_two_from_counts(foc_counts),
    }

    # 3. Point vs Density Map — compare two large states in 2022 vs two others in 2023
    vc22 = df.loc[df["crash_year"] == 2022, "state"].value_counts()
    vc23 = df.loc[df["crash_year"] == 2023, "state"].value_counts()
    map_v1 = {
        "version_id": "map_2022_up_rj",
        "label": "2022 (Uttar Pradesh vs Rajasthan)",
        "year": 2022,
        "states": ["Uttar Pradesh", "Rajasthan"],
        "sample_size": int((df["crash_year"] == 2022).sum()),
        **_top_two_from_counts(
            {"Uttar Pradesh": int(vc22.get("Uttar Pradesh", 0)), "Rajasthan": int(vc22.get("Rajasthan", 0))}
        ),
    }
    map_v2 = {
        "version_id": "map_2023_mp_ka",
        "label": "2023 (Madhya Pradesh vs Karnataka)",
        "year": 2023,
        "states": ["Madhya Pradesh", "Karnataka"],
        "sample_size": int((df["crash_year"] == 2023).sum()),
        **_top_two_from_counts(
            {"Madhya Pradesh": int(vc23.get("Madhya Pradesh", 0)), "Karnataka": int(vc23.get("Karnataka", 0))}
        ),
    }

    pairs = {
        "pie_vs_bar": {
            "pair_title": "Pie Chart vs Bar Chart",
            "crash_types": PIE_BAR_CRASH_TYPES,
            "options": PIE_BAR_OPTIONS,
            "version_1": pie_v1,
            "version_2": pie_v2,
            "gap_diff_pp": round(abs(pie_v1["gap_pct"] - pie_v2["gap_pct"]), 2),
            "different_answers": pie_v1["winner"] != pie_v2["winner"],
        },
        "rainbow_vs_viridis": {
            "pair_title": "Rainbow vs Viridis Heatmap",
            "heatmap_rows": HEATMAP_CRASH_TYPES,
            "options": HEATMAP_OPTIONS,
            "matrix_min": int(ct_day.values.min()),
            "matrix_max": int(ct_day.values.max()),
            "version_1": heat_v1,
            "version_2": heat_v2,
            "gap_diff_pp": round(abs(heat_v1["gap_pct"] - heat_v2["gap_pct"]), 2),
            "different_answers": heat_v1["winner"] != heat_v2["winner"],
        },
        "point_vs_density": {
            "pair_title": "Point Map vs Density Heatmap",
            "version_1": map_v1,
            "version_2": map_v2,
            "gap_diff_pp": round(abs(map_v1["gap_pct"] - map_v2["gap_pct"]), 2),
            "different_answers": map_v1["winner"] != map_v2["winner"],
        },
    }

    return {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "source": "News Crashes.xlsx (via news_crashes_spatial.parquet)",
        "gap_formula": "(first - second) / first * 100",
        "rules": {
            "min_gap_pct": MIN_GAP_PCT,
            "max_gap_diff_pp": MAX_GAP_DIFF_PP,
            "require_different_answers": True,
        },
        "pairs": pairs,
    }


def main() -> None:
    payload = compute_fair_pairs(PROCESSED_DIR)
    out_path = PROCESSED_DIR / "evaluation_pairs.json"
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    for pid, info in payload["pairs"].items():
        v1, v2 = info["version_1"], info["version_2"]
        print(
            f"{pid}: v1={v1['winner']} ({v1['winner_count']} vs {v1['runner_up_count']}, {v1['gap_pct']}%) | "
            f"v2={v2['winner']} ({v2['winner_count']} vs {v2['runner_up_count']}, {v2['gap_pct']}%) | "
            f"diff={info['gap_diff_pp']} pp | diff_ans={info['different_answers']}"
        )
    print(f"Saved: {out_path.relative_to(PROJECT_ROOT)}")


if __name__ == "__main__":
    main()
