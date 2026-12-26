"""Phase 2 Data Cleaning & Quality Report Pipeline.

Reads raw datasets from data/raw/ (NEVER modifies data/raw/), writes cleaned
Parquet tables into data/processed/, and generates a before/after quality report
in reports/phase2_quality_report.{json,md}.

Key rules followed:
- Never invent data, column names, or coordinates.
- Never fill missing values with random or guessed numbers.
- Keep datasets strictly separate (never merge rows across sources).
- Flag and keep 2021 crashes and possible duplicates in News Crashes.xlsx.
- Derive month and weekday from Crash Date while keeping original columns.
- Preserve honest year gaps in Road_Accidents_India.xls.
- Skip indian_roads_dataset.csv (optional demo) and accident_prediction_india.csv (excluded).

Usage:
    python -m pipeline.clean
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = PROJECT_ROOT / "data" / "raw"
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
REPORTS_DIR = PROJECT_ROOT / "reports"

INDIA_LAT_MIN, INDIA_LAT_MAX = 6.5, 37.6
INDIA_LON_MIN, INDIA_LON_MAX = 68.0, 97.5

# Explicit state standardization maps (documented in the quality report).
PRIMARY_STATE_MAP: dict[str, str] = {
    "Chhatisgarh": "Chhattisgarh",
    "Jammu": "Jammu and Kashmir",
}

MONTH2_STATE_MAP: dict[str, str] = {
    "D&N Haveli": "D & N Haveli",
    "Delhi Ut": "Delhi (Ut)",
}


def _clean_header(name: Any) -> str:
    """Strip edge whitespace and collapse repeated internal spaces."""
    return re.sub(r"\s+", " ", str(name).strip())


def _strip_if_string(value: Any) -> Any:
    if isinstance(value, str):
        return value.strip()
    return value


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _parse_latlong(value: Any) -> tuple[float | None, float | None]:
    if pd.isna(value):
        return None, None
    parts = [p.strip() for p in str(value).split(",")]
    if len(parts) != 2:
        return None, None
    try:
        return float(parts[0]), float(parts[1])
    except ValueError:
        return None, None


def _fatality_band(killed: Any) -> str:
    """Group fatal crash magnitude (NOT a severity class — all crashes are fatal)."""
    if pd.isna(killed):
        return "not available"
    k = int(killed)
    if k == 1:
        return "1"
    if k <= 3:
        return "2-3"
    return "4+"


def _summarize_crashes(df: pd.DataFrame) -> dict[str, Any]:
    """Compute headline totals for comparing with vs without duplicate rows."""
    return {
        "crashes": int(len(df)),
        "total_killed": int(df["killed"].sum()),
        "total_injured": int(df["injured"].sum()),
        "by_year": {
            str(int(k)): {
                "crashes": int(len(grp)),
                "killed": int(grp["killed"].sum()),
                "injured": int(grp["injured"].sum()),
            }
            for k, grp in df.groupby("crash_year", sort=True)
        },
        "by_road_type": {
            str(k): {
                "crashes": int(len(grp)),
                "killed": int(grp["killed"].sum()),
                "injured": int(grp["injured"].sum()),
            }
            for k, grp in df.groupby("road_type", sort=True)
        },
        "by_fatality_band": {
            str(k): int(len(grp))
            for k, grp in df.groupby("fatality_band", sort=True)
        },
    }


def clean_news_crashes(raw_dir: Path, out_dir: Path) -> dict[str, Any]:
    """Clean News Crashes.xlsx while flagging (never dropping) 2021 and duplicate rows."""
    src = raw_dir / "News Crashes.xlsx"
    raw_df = pd.read_excel(src)

    raw_columns = [str(c) for c in raw_df.columns]
    columns_with_spaces = [c for c in raw_columns if c != _clean_header(c)]
    before_rows = int(len(raw_df))

    df = raw_df.copy()
    df.columns = [_clean_header(c) for c in df.columns]

    # Count string cells with leading/trailing whitespace before trimming.
    trimmed_cell_counts: dict[str, int] = {}
    for col in df.columns:
        if df[col].dtype == object or str(df[col].dtype) in ("string", "str"):
            as_str = df[col].dropna().astype(str)
            changed = int((as_str != as_str.str.strip()).sum())
            if changed > 0:
                trimmed_cell_counts[col] = changed
            df[col] = df[col].apply(_strip_if_string)

    # Preserve original values for auditability / quality report.
    orig_month = df["Month"].astype("string")
    orig_crash_day = df["Crash Day"].astype("string")
    orig_state = df["State"].astype("string")

    crash_date = pd.to_datetime(df["Crash Date"], errors="coerce")
    article_date = pd.to_datetime(df["Article Date"], errors="coerce")

    derived_month = crash_date.dt.strftime("%B")
    derived_weekday = crash_date.dt.strftime("%A")
    day_type = crash_date.dt.day_of_week.map(lambda d: "Weekend" if d >= 5 else "Weekday")

    month_matches = (
        orig_month.str.lower().str[:3] == derived_month.str.lower().str[:3]
    ).fillna(False)
    weekday_matches = (
        orig_crash_day.str.lower().str[:3] == derived_weekday.str.lower().str[:3]
    ).fillna(False)

    # State standardization (keep original alongside cleaned value).
    state_clean = orig_state.replace(PRIMARY_STATE_MAP)
    state_changes = {
        old: {
            "new_value": new,
            "rows_changed": int((orig_state == old).sum()),
        }
        for old, new in PRIMARY_STATE_MAP.items()
        if int((orig_state == old).sum()) > 0
    }

    # Standardize known capitalization typos while preserving raw values for auditability.
    orig_crash_type = df["Crash Type"].astype("string")
    crash_type_clean = orig_crash_type.replace({"WIth Parked Vehicle": "With Parked Vehicle"})
    crash_type_changes = int((orig_crash_type != crash_type_clean).sum())

    # Flag inverted chronology (Article Date < Crash Date) without dropping rows.
    is_article_before_crash = (article_date < crash_date).fillna(False)

    # Split LatLong text into latitude / longitude.
    coords = df["LatLong"].apply(_parse_latlong)
    latitude = coords.apply(lambda pair: pair[0])
    longitude = coords.apply(lambda pair: pair[1])
    within_india = (
        latitude.between(INDIA_LAT_MIN, INDIA_LAT_MAX)
        & longitude.between(INDIA_LON_MIN, INDIA_LON_MAX)
    ).fillna(False)

    # Age metadata (do NOT impute missing ages or invent individual victim rows).
    age_raw = df["Age"].astype("string")
    age_missing = age_raw.isna() | (age_raw.str.strip() == "")
    age_count_values = (
        age_raw.fillna("")
        .apply(lambda s: len(re.findall(r"\d+", s)))
        .astype("int64")
    )

    killed = pd.to_numeric(df["Killed"], errors="coerce").astype("Int64")
    injured = pd.to_numeric(df["Injured"], errors="coerce").astype("Int64")

    clean_df = pd.DataFrame(
        {
            "s_no": pd.to_numeric(df["S. No."], errors="coerce").astype("Int64"),
            "crash_date": crash_date.dt.strftime("%Y-%m-%d"),
            "article_date": article_date.dt.strftime("%Y-%m-%d"),
            "is_article_before_crash": is_article_before_crash.astype("bool"),
            "crash_year": crash_date.dt.year.astype("Int64"),
            "crash_month_num": crash_date.dt.month.astype("Int64"),
            "crash_month": derived_month.astype("string"),
            "crash_weekday": derived_weekday.astype("string"),
            "day_type": day_type.astype("string"),
            "orig_month": orig_month,
            "orig_crash_day": orig_crash_day,
            "month_matches_orig": month_matches.astype("bool"),
            "weekday_matches_orig": weekday_matches.astype("bool"),
            "location": df["Location"].astype("string"),
            "million_plus_city": df["Million Plus City"].astype("string"),
            "is_million_plus_city": (df["Million Plus City"].astype("string") != "Nil").fillna(False),
            "orig_state": orig_state,
            "state": state_clean.astype("string"),
            "state_standardized": (orig_state != state_clean).fillna(False),
            "latitude": latitude.astype("float64"),
            "longitude": longitude.astype("float64"),
            "within_india_bbox": within_india.astype("bool"),
            "vehicle_1": df["Vehicle 1"].astype("string"),
            "vehicle_object_2": df["Vehicle/Object 2"].astype("string"),
            "killed": killed,
            "injured": injured,
            "fatality_band": killed.apply(_fatality_band).astype("string"),
            "age_raw": age_raw,
            "age_missing": age_missing.astype("bool"),
            "age_count_values": age_count_values,
            "age_is_multi_value": (age_count_values > 1).astype("bool"),
            "gender": df["Gender"].astype("string"),
            "road_type": df["Road Type"].astype("string"),
            "orig_crash_type": orig_crash_type,
            "crash_type": crash_type_clean.astype("string"),
            "crash_type_standardized": (orig_crash_type != crash_type_clean).fillna(False),
            "is_2021_crash": (crash_date.dt.year == 2021).fillna(False),
            "source_dataset": "News Crashes.xlsx",
        }
    )

    # Identify possible duplicates: same (crash_date, state, location, killed).
    # Sort by article_date, s_no so duplicate_is_extra keeps the earliest report.
    dup_key = ["crash_date", "state", "location", "killed"]
    dup_mask = clean_df.duplicated(subset=dup_key, keep=False)
    clean_df["is_possible_duplicate"] = dup_mask.astype("bool")

    # Additional candidate flag: same (crash_date, state, location) with differing killed count.
    dup3_mask = clean_df.duplicated(subset=["crash_date", "state", "location"], keep=False) & (~dup_mask)
    clean_df["is_same_day_loc_diff_killed"] = dup3_mask.astype("bool")

    group_id_series = pd.Series(pd.NA, index=clean_df.index, dtype="Int64")
    extra_flag = pd.Series(False, index=clean_df.index, dtype="bool")

    if dup_mask.any():
        dup_sorted = clean_df.loc[dup_mask].sort_values(
            ["crash_date", "state", "location", "killed", "article_date", "s_no"]
        )
        group_codes = dup_sorted.groupby(dup_key, sort=True).ngroup() + 1
        group_id_series.loc[dup_sorted.index] = group_codes.astype("Int64")
        extra_idx = dup_sorted[dup_sorted.duplicated(subset=dup_key, keep="first")].index
        extra_flag.loc[extra_idx] = True

    clean_df["duplicate_group_id"] = group_id_series
    clean_df["duplicate_is_extra"] = extra_flag

    # Restore original S. No. ordering.
    clean_df = clean_df.sort_values("s_no").reset_index(drop=True)

    # Build duplicate group listing for transparency.
    dup_groups: list[dict[str, Any]] = []
    if dup_mask.any():
        for gid, grp in clean_df.loc[clean_df["is_possible_duplicate"]].groupby(
            "duplicate_group_id", sort=True
        ):
            grp_sorted = grp.sort_values(["article_date", "s_no"])
            dup_groups.append(
                {
                    "group_id": int(gid),
                    "crash_date": str(grp_sorted.iloc[0]["crash_date"]),
                    "state": str(grp_sorted.iloc[0]["state"]),
                    "location": str(grp_sorted.iloc[0]["location"]),
                    "killed": int(grp_sorted.iloc[0]["killed"]),
                    "row_count": int(len(grp_sorted)),
                    "s_nos": [int(v) for v in grp_sorted["s_no"].tolist()],
                    "article_dates": [str(v) for v in grp_sorted["article_date"].tolist()],
                    "injured_values": [int(v) for v in grp_sorted["injured"].tolist()],
                    "road_types": [str(v) for v in grp_sorted["road_type"].tolist()],
                    "crash_types": [str(v) for v in grp_sorted["crash_type"].tolist()],
                }
            )

    with_dups = _summarize_crashes(clean_df)
    without_dups = _summarize_crashes(clean_df.loc[~clean_df["duplicate_is_extra"]])

    out_path = out_dir / "news_crashes_clean.parquet"
    clean_df.to_parquet(out_path, index=False)

    return {
        "source_file": "News Crashes.xlsx",
        "output_file": str(out_path.relative_to(PROJECT_ROOT)),
        "before": {
            "rows": before_rows,
            "columns": int(len(raw_columns)),
            "columns_with_stray_spaces": columns_with_spaces,
            "unique_states_raw": int(orig_state.nunique(dropna=True)),
            "month_mismatches_vs_crash_date": int((~clean_df["month_matches_orig"]).sum()),
            "weekday_mismatches_vs_crash_date": int((~clean_df["weekday_matches_orig"]).sum()),
            "trimmed_string_cells_by_column": trimmed_cell_counts,
            "missing_age": int(clean_df["age_missing"].sum()),
            "multi_value_age": int(clean_df["age_is_multi_value"].sum()),
            "missing_gender": int(clean_df["gender"].isna().sum()),
        },
        "after": {
            "rows": int(len(clean_df)),
            "columns": int(len(clean_df.columns)),
            "rows_dropped": 0,
            "unique_states_standardized": int(clean_df["state"].nunique(dropna=True)),
            "state_changes": state_changes,
            "coords_parsed": int((clean_df["latitude"].notna() & clean_df["longitude"].notna()).sum()),
            "coords_within_india_bbox": int(clean_df["within_india_bbox"].sum()),
            "flagged_2021_crashes": int(clean_df["is_2021_crash"].sum()),
            "crash_type_capitalization_fixes": crash_type_changes,
            "inverted_article_dates": [
                {
                    "s_no": int(r["s_no"]),
                    "crash_date": str(r["crash_date"]),
                    "article_date": str(r["article_date"]),
                    "state": str(r["state"]),
                    "location": str(r["location"]),
                }
                for _, r in clean_df.loc[clean_df["is_article_before_crash"]].sort_values("s_no").iterrows()
            ],
            "same_day_loc_diff_killed_rows": [
                {
                    "s_no": int(r["s_no"]),
                    "crash_date": str(r["crash_date"]),
                    "state": str(r["state"]),
                    "location": str(r["location"]),
                    "killed": int(r["killed"]),
                    "injured": int(r["injured"]),
                    "road_type": str(r["road_type"]),
                    "crash_type": str(r["crash_type"]),
                }
                for _, r in clean_df.loc[clean_df["is_same_day_loc_diff_killed"]].sort_values(["crash_date", "location", "s_no"]).iterrows()
            ],
            "possible_duplicate_groups": len(dup_groups),
            "possible_duplicate_rows": int(clean_df["is_possible_duplicate"].sum()),
            "possible_duplicate_extra_rows": int(clean_df["duplicate_is_extra"].sum()),
            "month_weekday_source": "Derived from Crash Date; original columns preserved as orig_month and orig_crash_day.",
            "missing_values_filled": 0,
        },
        "totals_with_vs_without_duplicates": {
            "dedup_rule": "Keep earliest article_date (tie-break: lowest s_no) within each (crash_date, state, location, killed) group.",
            "with_duplicates": with_dups,
            "without_duplicates": without_dups,
            "difference_removed": {
                "crashes": with_dups["crashes"] - without_dups["crashes"],
                "total_killed": with_dups["total_killed"] - without_dups["total_killed"],
                "total_injured": with_dups["total_injured"] - without_dups["total_injured"],
            },
        },
        "duplicate_groups": dup_groups,
        "possible_duplicate_distance_cross_ref": {
            "source_report": "reports/phase3_spatial_report.json",
            "threshold_km": 25.0,
            "note": (
                "Two exact-key possible duplicate groups have large intra-group coordinate separation "
                "(> 25 km) in Phase 3 EPSG:7755 distance checks; retained as flagged possible duplicates "
                "(not confirmed duplicates and not removed)."
            ),
            "flagged_groups": [
                {"group_id": 3, "s_nos": [1282, 1287], "state": "Chhattisgarh", "location": "Kotmi", "max_pair_distance_km": 150.17},
                {"group_id": 7, "s_nos": [1938, 1945], "state": "Maharashtra", "location": "Malad", "max_pair_distance_km": 210.92},
            ],
        },
        "notes": [
            "All crashes are fatal; fatality_band (1, 2-3, 4+) measures crash magnitude, not severity class.",
            "Coordinate precision is not verified (raw LatLong strings contain 10-14 decimal places typical of pin-drop geocoding, not GPS surveys).",
            "2021-dated crashes (10 rows, 2021-12-30 and 2021-12-31) are flagged and retained.",
            "Capitalization typo 'WIth Parked Vehicle' (s_no=2665) standardized to 'With Parked Vehicle' with orig_crash_type retained.",
            "2 rows with Article Date < Crash Date (s_no=1554, 1578) are flagged (is_article_before_crash=True) and retained.",
            "4 rows matching (crash_date, state, location) with differing killed counts (s_no=1604, 1605, 1883, 1884) are flagged for review.",
            "Phase 3 coordinate-distance cross-reference: possible duplicate groups > 25 km apart — Group 3 (Kotmi, s_no=[1282, 1287]): 150.17 km; Group 7 (Malad, s_no=[1938, 1945]): 210.92 km. Neither is treated as a confirmed duplicate; flags and rows are unchanged.",
            "Near-duplicate spellings observed outside exact-key matching (e.g., Godari/Ghodari and Semartal/Seemartal) are NOT auto-merged.",
            "State 'Jammu' was standardized to 'Jammu and Kashmir'; note that a few locations in that label (e.g., Kiari, Sasoma) are in Ladakh after the 2019 boundary change.",
        ],
    }


def clean_ra2019_state_rates(raw_dir: Path, out_dir: Path) -> dict[str, Any]:
    """Clean RA2019_A2.csv: trim headers/states, remove Total row, keep NaNs honest."""
    src = raw_dir / "RA2019_A2.csv"
    raw_df = pd.read_csv(src)
    before_rows = int(len(raw_df))
    raw_cols = [str(c) for c in raw_df.columns]
    cols_with_double_or_edge_spaces = [c for c in raw_cols if c != _clean_header(c)]

    df = raw_df.copy()
    df.columns = [_clean_header(c) for c in df.columns]
    df["States/UTs"] = df["States/UTs"].astype("string").str.strip()

    is_total = df["States/UTs"].str.lower() == "total"
    removed_total_rows = int(is_total.sum())
    total_row_summary = (
        {
            "2016_accidents": int(df.loc[is_total, "State/UT-Wise Total Number of Road Accidents during 2016"].iloc[0]),
            "2017_accidents": int(df.loc[is_total, "State/UT-Wise Total Number of Road Accidents during 2017"].iloc[0]),
            "2018_accidents": int(df.loc[is_total, "State/UT-Wise Total Number of Road Accidents during 2018"].iloc[0]),
            "2019_accidents": int(df.loc[is_total, "State/UT-Wise Total Number of Road Accidents during 2019 - Numbers"].iloc[0]),
        }
        if removed_total_rows == 1
        else None
    )

    df = df.loc[~is_total].reset_index(drop=True)
    df = df.rename(columns={"States/UTs": "state_ut"})
    df["source_dataset"] = "RA2019_A2.csv"

    # Check missing cells retained honestly (never imputed).
    missing_after = {
        col: int(df[col].isna().sum())
        for col in df.columns
        if int(df[col].isna().sum()) > 0
    }
    missing_states_detail: dict[str, list[str]] = {}
    for col in missing_after:
        missing_states_detail[col] = df.loc[df[col].isna(), "state_ut"].tolist()

    # Check state sum matches removed Total row.
    sum_check = {}
    if total_row_summary:
        sum_check = {
            "2016_matches_total": int(df["State/UT-Wise Total Number of Road Accidents during 2016"].sum()) == total_row_summary["2016_accidents"],
            "2017_matches_total": int(df["State/UT-Wise Total Number of Road Accidents during 2017"].sum()) == total_row_summary["2017_accidents"],
            "2018_matches_total": int(df["State/UT-Wise Total Number of Road Accidents during 2018"].sum()) == total_row_summary["2018_accidents"],
            "2019_matches_total": int(df["State/UT-Wise Total Number of Road Accidents during 2019 - Numbers"].sum()) == total_row_summary["2019_accidents"],
        }

    out_path = out_dir / "ra2019_state_rates_clean.parquet"
    df.to_parquet(out_path, index=False)

    return {
        "source_file": "RA2019_A2.csv",
        "output_file": str(out_path.relative_to(PROJECT_ROOT)),
        "before": {
            "rows": before_rows,
            "columns": int(len(raw_cols)),
            "total_summary_rows": removed_total_rows,
            "headers_with_extra_spaces": len(cols_with_double_or_edge_spaces),
        },
        "after": {
            "rows": int(len(df)),
            "rows_removed_total_summary": removed_total_rows,
            "removed_total_values": total_row_summary,
            "sum_matches_removed_total": sum_check,
            "missing_values_retained_by_column": missing_after,
            "missing_states_detail": missing_states_detail,
            "missing_values_filled": 0,
        },
    }


def clean_national_trends(raw_dir: Path, out_dir: Path) -> dict[str, Any]:
    """Clean Road_Accidents_India.xls with explicit non-uniform year-gap flags."""
    src = raw_dir / "Road_Accidents_India.xls"
    raw_df = pd.read_excel(src)
    before_rows = int(len(raw_df))

    df = raw_df.copy()
    df.columns = [_clean_header(c) for c in df.columns]
    df = df.rename(columns={"Years": "year"})
    df["year"] = pd.to_numeric(df["year"], errors="raise").astype("int64")
    df = df.sort_values("year").reset_index(drop=True)

    # Mark honest gaps between recorded years (never interpolate missing years).
    year_diff = df["year"].diff().astype("Int64")
    df["years_since_previous"] = year_diff
    df["has_gap_from_previous"] = (year_diff > 1).fillna(False)
    df["source_dataset"] = "Road_Accidents_India.xls"

    gap_records = [
        {
            "from_year": int(df.loc[i - 1, "year"]),
            "to_year": int(df.loc[i, "year"]),
            "gap_years": int(df.loc[i, "years_since_previous"]),
        }
        for i in range(1, len(df))
        if bool(df.loc[i, "has_gap_from_previous"])
    ]

    missing_2017 = [
        col
        for col in df.columns
        if col not in ("years_since_previous",)
        and bool(df.loc[df["year"] == 2017, col].isna().any())
    ]

    out_path = out_dir / "national_trends_clean.parquet"
    df.to_parquet(out_path, index=False)

    return {
        "source_file": "Road_Accidents_India.xls",
        "output_file": str(out_path.relative_to(PROJECT_ROOT)),
        "before": {
            "rows": before_rows,
            "columns": int(len(raw_df.columns)),
            "years_recorded": [int(y) for y in df["year"].tolist()],
        },
        "after": {
            "rows": int(len(df)),
            "rows_interpolated_or_added": 0,
            "gaps_flagged": gap_records,
            "missing_columns_in_2017_retained": missing_2017,
            "missing_values_filled": 0,
            "chart_rule": "Display recorded points honestly with explicit breaks/markers; never interpolate or space years evenly.",
        },
    }


def clean_2001_2014_time_of_day(raw_dir: Path, out_dir: Path) -> dict[str, Any]:
    """Clean only_road_accidents_data3.csv (state x year x 3-hour band, 2001-2014)."""
    src = raw_dir / "only_road_accidents_data3.csv"
    raw_df = pd.read_csv(src)

    df = raw_df.copy()
    df.columns = [_clean_header(c) for c in df.columns]
    df["STATE/UT"] = df["STATE/UT"].astype("string").str.strip()
    df = df.rename(columns={"STATE/UT": "state_ut", "YEAR": "year"})
    df["year"] = pd.to_numeric(df["year"], errors="raise").astype("int64")

    band_cols = [c for c in df.columns if c not in ("state_ut", "year", "Total")]
    row_sum_mismatch = int((df[band_cols].sum(axis=1) != df["Total"]).sum())
    df["source_dataset"] = "only_road_accidents_data3.csv"

    out_path = out_dir / "time_of_day_2001_2014_clean.parquet"
    df.to_parquet(out_path, index=False)

    return {
        "source_file": "only_road_accidents_data3.csv",
        "output_file": str(out_path.relative_to(PROJECT_ROOT)),
        "before": {
            "rows": int(len(raw_df)),
            "columns": int(len(raw_df.columns)),
            "unique_states": int(raw_df["STATE/UT"].nunique()),
            "missing_values": int(raw_df.isna().sum().sum()),
        },
        "after": {
            "rows": int(len(df)),
            "unique_states": int(df["state_ut"].nunique()),
            "year_min": int(df["year"].min()),
            "year_max": int(df["year"].max()),
            "row_sum_mismatches_vs_total": row_sum_mismatch,
            "has_telangana": bool(df["state_ut"].str.contains("telangana", case=False).any()),
            "yearly_totals": {
                str(int(yr)): int(total)
                for yr, total in df.groupby("year")["Total"].sum().items()
            },
        },
        "states_set": sorted(df["state_ut"].unique().tolist()),
    }


def clean_2001_2014_monthly(
    raw_dir: Path, out_dir: Path, reference_states: set[str]
) -> dict[str, Any]:
    """Clean only_road_accidents_data_month2.csv and standardize state names."""
    src = raw_dir / "only_road_accidents_data_month2.csv"
    raw_df = pd.read_csv(src)

    df = raw_df.copy()
    df.columns = [_clean_header(c) for c in df.columns]
    orig_state = df["STATE/UT"].astype("string").str.strip()

    state_changes = {
        old: {
            "new_value": new,
            "rows_changed": int((orig_state == old).sum()),
            "years_affected": sorted(
                int(y) for y in df.loc[orig_state == old, "YEAR"].unique().tolist()
            ),
        }
        for old, new in MONTH2_STATE_MAP.items()
        if int((orig_state == old).sum()) > 0
    }

    df["STATE/UT"] = orig_state.replace(MONTH2_STATE_MAP)
    df = df.rename(columns={"STATE/UT": "state_ut", "YEAR": "year"})
    df["year"] = pd.to_numeric(df["year"], errors="raise").astype("int64")

    month_cols = [c for c in df.columns if c not in ("state_ut", "year", "TOTAL")]
    row_sum_mismatch = int((df[month_cols].sum(axis=1) != df["TOTAL"]).sum())
    df["source_dataset"] = "only_road_accidents_data_month2.csv"

    clean_states_set = set(df["state_ut"].unique().tolist())

    out_path = out_dir / "monthly_2001_2014_clean.parquet"
    df.to_parquet(out_path, index=False)

    return {
        "source_file": "only_road_accidents_data_month2.csv",
        "output_file": str(out_path.relative_to(PROJECT_ROOT)),
        "before": {
            "rows": int(len(raw_df)),
            "columns": int(len(raw_df.columns)),
            "unique_states": int(raw_df["STATE/UT"].nunique()),
            "missing_values": int(raw_df.isna().sum().sum()),
        },
        "after": {
            "rows": int(len(df)),
            "unique_states": int(df["state_ut"].nunique()),
            "state_changes": state_changes,
            "matches_data3_state_set": clean_states_set == reference_states,
            "year_min": int(df["year"].min()),
            "year_max": int(df["year"].max()),
            "row_sum_mismatches_vs_total": row_sum_mismatch,
            "has_telangana": bool(df["state_ut"].str.contains("telangana", case=False).any()),
            "yearly_totals": {
                str(int(yr)): int(total)
                for yr, total in df.groupby("year")["TOTAL"].sum().items()
            },
        },
    }


def run_cleaning(
    raw_dir: Path = RAW_DIR, out_dir: Path = PROCESSED_DIR
) -> dict[str, Any]:
    """Run all Phase 2 cleaning jobs and return the before/after quality report."""
    out_dir.mkdir(parents=True, exist_ok=True)

    raw_checksums = {
        p.name: _sha256(p)
        for p in sorted(raw_dir.iterdir())
        if p.is_file() and p.name != ".gitkeep"
    }

    news_report = clean_news_crashes(raw_dir, out_dir)
    ra_report = clean_ra2019_state_rates(raw_dir, out_dir)
    nat_report = clean_national_trends(raw_dir, out_dir)
    tod_report = clean_2001_2014_time_of_day(raw_dir, out_dir)
    ref_states = set(tod_report.pop("states_set"))
    mon_report = clean_2001_2014_monthly(raw_dir, out_dir, ref_states)

    # Confirm 2001-2014 yearly totals match between data3 and month2 (kept separate).
    yearly_tod = tod_report["after"]["yearly_totals"]
    yearly_mon = mon_report["after"]["yearly_totals"]
    data3_month2_totals_match = yearly_tod == yearly_mon

    # Confirm raw files were never modified.
    raw_checksums_after = {
        p.name: _sha256(p)
        for p in sorted(raw_dir.iterdir())
        if p.is_file() and p.name != ".gitkeep"
    }

    return {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "phase": "Phase 2 - Cleaning & Quality Report",
        "raw_files_untouched": raw_checksums == raw_checksums_after,
        "skipped_optional_demo": "indian_roads_dataset.csv (skipped by user decision)",
        "excluded_file": "accident_prediction_india.csv (excluded per Section 7D)",
        "datasets": {
            "news_crashes": news_report,
            "ra2019_state_rates": ra_report,
            "national_trends": nat_report,
            "time_of_day_2001_2014": tod_report,
            "monthly_2001_2014": mon_report,
        },
        "cross_checks": {
            "data3_and_month2_yearly_totals_match": data3_month2_totals_match,
            "note": (
                "data3 and month2 remain separate tables; their totals match each other "
                "for 2001-2014 but are systematically lower than Road_Accidents_India.xls in all 14 years "
                "(e.g., 2001: 323,720 vs 405,637, +20.19%; 2014: 450,898 vs 489,400, +7.87%). "
                "Original upstream publication URLs/definitions are unverified in this repository, so "
                "this divergence cannot be definitively attributed — never merge or compare them directly."
            ),
        },
    }


def format_markdown_report(report: dict[str, Any]) -> str:
    """Format the Phase 2 quality report as concise, readable Markdown."""
    nc = report["datasets"]["news_crashes"]
    nc_b, nc_a = nc["before"], nc["after"]
    dup_cmp = nc["totals_with_vs_without_duplicates"]
    wd, wod, diff = (
        dup_cmp["with_duplicates"],
        dup_cmp["without_duplicates"],
        dup_cmp["difference_removed"],
    )
    ra = report["datasets"]["ra2019_state_rates"]
    nat = report["datasets"]["national_trends"]
    tod = report["datasets"]["time_of_day_2001_2014"]
    mon = report["datasets"]["monthly_2001_2014"]

    lines = [
        "# Phase 2 Cleaning & Quality Report (Before / After)",
        "",
        f"- **Generated (UTC):** {report['generated_at_utc']}",
        f"- **`data/raw/` untouched (SHA-256 verified):** `{report['raw_files_untouched']}`",
        f"- **Optional demo:** {report['skipped_optional_demo']}",
        f"- **Excluded:** {report['excluded_file']}",
        "",
        "## 1. Primary Dataset — `News Crashes.xlsx` → `news_crashes_clean.parquet`",
        "",
        "| Check | Before | After |",
        "|---|---|---|",
        f"| Rows | {nc_b['rows']} | {nc_a['rows']} (0 dropped; flags added) |",
        f"| Columns | {nc_b['columns']} | {nc_a['columns']} (derived + audit flags) |",
        f"| Column headers with stray spaces | {len(nc_b['columns_with_stray_spaces'])} (`{', '.join(nc_b['columns_with_stray_spaces'])}`) | 0 |",
        f"| Cells trimmed (`Crash Type`, `Million Plus City`) | {nc_b['trimmed_string_cells_by_column']} | 0 |",
        f"| Unique states | {nc_b['unique_states_raw']} | {nc_a['unique_states_standardized']} (`Chhatisgarh`→`Chhattisgarh`, `Jammu`→`Jammu and Kashmir`) |",
        f"| Month mismatch vs `Crash Date` | {nc_b['month_mismatches_vs_crash_date']} | Derived from `Crash Date` (`orig_month` kept) |",
        f"| Weekday mismatch vs `Crash Date` | {nc_b['weekday_mismatches_vs_crash_date']} | Derived from `Crash Date` (`orig_crash_day` kept) |",
        f"| `LatLong` split & India bbox check | Single text field | {nc_a['coords_parsed']} parsed, {nc_a['coords_within_india_bbox']} in India bbox |",
        f"| 2021-dated crashes | Unflagged | {nc_a['flagged_2021_crashes']} flagged (`is_2021_crash=True`) & kept |",
        f"| Possible duplicate groups | Unflagged | {nc_a['possible_duplicate_groups']} groups / {nc_a['possible_duplicate_rows']} rows flagged & kept |",
        f"| Missing `Age` / `Gender` | {nc_b['missing_age']} / {nc_b['missing_gender']} | Retained as missing (0 values filled) |",
        f"| Multi-value `Age` rows | {nc_b['multi_value_age']} | Flagged (`age_is_multi_value=True`), raw kept |",
        "",
        "### Impact of Possible Duplicates on Main Totals",
        "",
        f"Rule: *{dup_cmp['dedup_rule']}*",
        "",
        "| Metric | With duplicates (all rows) | Without extra duplicates | Difference |",
        "|---|---|---|---|",
        f"| Crashes | {wd['crashes']:,} | {wod['crashes']:,} | -{diff['crashes']:,} |",
        f"| Total killed | {wd['total_killed']:,} | {wod['total_killed']:,} | -{diff['total_killed']:,} |",
        f"| Total injured | {wd['total_injured']:,} | {wod['total_injured']:,} | -{diff['total_injured']:,} |",
        "",
        "Phase 3 coordinate-distance cross-reference: two exact-key possible duplicate groups have > 25 km separation (`Group 3`, `Kotmi`, `s_no=[1282, 1287]`: `150.17 km`; `Group 7`, `Malad`, `s_no=[1938, 1945]`: `210.92 km`). Retained as flagged possible duplicates (not confirmed duplicates); flags and rows are unchanged.",
        "",
        "**By Crash Year:**",
        "",
        "| Year | Crashes (with / without) | Killed (with / without) | Injured (with / without) |",
        "|---|---|---|---|",
    ]

    for yr in sorted(wd["by_year"].keys()):
        w_y, wo_y = wd["by_year"][yr], wod["by_year"][yr]
        lines.append(
            f"| {yr} | {w_y['crashes']:,} / {wo_y['crashes']:,} | {w_y['killed']:,} / {wo_y['killed']:,} | {w_y['injured']:,} / {wo_y['injured']:,} |"
        )

    lines.extend(
        [
            "",
            "**By Road Type:**",
            "",
            "| Road Type | Crashes (with / without) | Killed (with / without) | Injured (with / without) |",
            "|---|---|---|---|",
        ]
    )
    for rt in sorted(wd["by_road_type"].keys()):
        w_r, wo_r = wd["by_road_type"][rt], wod["by_road_type"][rt]
        lines.append(
            f"| {rt} | {w_r['crashes']:,} / {wo_r['crashes']:,} | {w_r['killed']:,} / {wo_r['killed']:,} | {w_r['injured']:,} / {wo_r['injured']:,} |"
        )

    lines.extend(
        [
            "",
            "**By Fatality Band (magnitude, not severity class):**",
            "",
            "| Fatality Band | With duplicates | Without extra duplicates |",
            "|---|---|---|",
        ]
    )
    for fb in ("1", "2-3", "4+"):
        lines.append(
            f"| {fb} | {wd['by_fatality_band'].get(fb, 0):,} | {wod['by_fatality_band'].get(fb, 0):,} |"
        )

    lines.extend(
        [
            "",
            "## 2. Supporting Datasets (Kept Strictly Separate)",
            "",
            "### `RA2019_A2.csv` → `ra2019_state_rates_clean.parquet`",
            f"- Rows: **{ra['before']['rows']} → {ra['after']['rows']}** (removed {ra['after']['rows_removed_total_summary']} `'Total '` summary row; state sums match removed totals: `{ra['after']['sum_matches_removed_total']}`).",
            f"- Headers cleaned (double/edge spaces removed): {ra['before']['headers_with_extra_spaces']}.",
            f"- Missing values retained honestly (0 filled): `{ra['after']['missing_states_detail']}`.",
            "",
            "### `Road_Accidents_India.xls` → `national_trends_clean.parquet`",
            f"- Rows: **{nat['before']['rows']} → {nat['after']['rows']}** (0 interpolated or added).",
            f"- Recorded years: `{nat['before']['years_recorded']}`.",
            f"- Gaps flagged explicitly (`has_gap_from_previous=True`): `{nat['after']['gaps_flagged']}`.",
            f"- Missing columns in 2017 retained honestly ({len(nat['after']['missing_columns_in_2017_retained'])} columns): `{', '.join(nat['after']['missing_columns_in_2017_retained'])}`.",
            f"- Chart rule: {nat['after']['chart_rule']}",
            "",
            "### `only_road_accidents_data3.csv` → `time_of_day_2001_2014_clean.parquet`",
            f"- Rows: **{tod['before']['rows']} → {tod['after']['rows']}**, unique states: **{tod['after']['unique_states']}** (`has_telangana={tod['after']['has_telangana']}`).",
            f"- Row sum mismatches vs `Total`: **{tod['after']['row_sum_mismatches_vs_total']}**.",
            "",
            "### `only_road_accidents_data_month2.csv` → `monthly_2001_2014_clean.parquet`",
            f"- Rows: **{mon['before']['rows']} → {mon['after']['rows']}**, unique states: **{mon['before']['unique_states']} → {mon['after']['unique_states']}**.",
            f"- Standardized labels: `{mon['after']['state_changes']}`.",
            f"- Matches `data3` state set exactly: **`{mon['after']['matches_data3_state_set']}`**.",
            f"- Row sum mismatches vs `TOTAL`: **{mon['after']['row_sum_mismatches_vs_total']}**.",
            f"- Yearly totals match `data3` (`2001–2014`): **`{report['cross_checks']['data3_and_month2_yearly_totals_match']}`** (still kept separate; lower than `Road_Accidents_India.xls` in some years).",
            "",
            "## 3. Notes & Limitations",
            "",
            *[f"- {note}" for note in nc["notes"]],
            f"- {report['cross_checks']['note']}",
            "",
        ]
    )
    return "\n".join(lines)


def main() -> None:
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report = run_cleaning(RAW_DIR, PROCESSED_DIR)

    json_path = REPORTS_DIR / "phase2_quality_report.json"
    md_path = REPORTS_DIR / "phase2_quality_report.md"

    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    md_path.write_text(format_markdown_report(report), encoding="utf-8")

    print("Phase 2 cleaning complete.")
    print(f"Raw files untouched (SHA-256 verified): {report['raw_files_untouched']}")
    print(f"Saved: {json_path.relative_to(PROJECT_ROOT)}")
    print(f"Saved: {md_path.relative_to(PROJECT_ROOT)}")


if __name__ == "__main__":
    main()
