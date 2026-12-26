"""Phase 2 cleaning verification tests against real processed Parquet outputs."""

import json
from pathlib import Path

import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[1]
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
REPORTS_DIR = PROJECT_ROOT / "reports"


def test_news_crashes_cleaned_and_flagged():
    df = pd.read_parquet(PROCESSED_DIR / "news_crashes_clean.parquet")
    assert len(df) == 2898

    # Originals kept alongside Crash Date-derived month/weekday
    assert "orig_month" in df.columns
    assert "orig_crash_day" in df.columns
    assert "crash_month" in df.columns
    assert "crash_weekday" in df.columns

    # Verify month & weekday actually come from crash_date
    parsed = pd.to_datetime(df["crash_date"])
    assert (df["crash_month"] == parsed.dt.strftime("%B")).all()
    assert (df["crash_weekday"] == parsed.dt.strftime("%A")).all()
    assert int((~df["month_matches_orig"]).sum()) == 164
    assert int((~df["weekday_matches_orig"]).sum()) == 2

    # 2021 crashes flagged and kept
    assert int(df["is_2021_crash"].sum()) == 10
    assert (df.loc[df["is_2021_crash"], "crash_year"] == 2021).all()

    # Possible duplicates flagged and kept (11 groups / 22 rows / 11 extra)
    assert int(df["is_possible_duplicate"].sum()) == 22
    assert int(df["duplicate_is_extra"].sum()) == 11
    assert df["duplicate_group_id"].dropna().nunique() == 11

    # State standardization & trimming
    assert "Chhatisgarh" not in set(df["state"].unique())
    assert "Jammu" not in set(df["state"].unique())
    assert "Chhattisgarh" in set(df["state"].unique())
    assert "Jammu and Kashmir" in set(df["state"].unique())
    assert (df["crash_type"] == df["crash_type"].str.strip()).all()

    # Coordinates split & valid
    assert df["latitude"].notna().all()
    assert df["longitude"].notna().all()
    assert df["within_india_bbox"].all()

    # Missing Age / Gender preserved (never filled)
    assert int(df["age_missing"].sum()) == 728
    assert int(df["age_is_multi_value"].sum()) == 903
    assert int(df["gender"].isna().sum()) == 263

    # Audit fixes: capitalization typo normalized, inverted article dates & diff-killed candidates flagged
    assert "WIth Parked Vehicle" not in set(df["crash_type"].unique())
    assert int((df["orig_crash_type"] == "WIth Parked Vehicle").sum()) == 1
    assert int((df["crash_type"] == "With Parked Vehicle").sum()) == 153
    assert int(df["is_article_before_crash"].sum()) == 2
    assert set(df.loc[df["is_article_before_crash"], "s_no"].tolist()) == {1554, 1578}
    assert int(df["is_same_day_loc_diff_killed"].sum()) == 4

    # Phase 3 distance cross-reference present in Phase 2 quality reports
    p2_json = json.loads((REPORTS_DIR / "phase2_quality_report.json").read_text(encoding="utf-8"))
    xref = p2_json["datasets"]["news_crashes"]["possible_duplicate_distance_cross_ref"]
    by_gid = {g["group_id"]: g for g in xref["flagged_groups"]}
    assert by_gid[3]["location"] == "Kotmi" and by_gid[3]["max_pair_distance_km"] == 150.17
    assert by_gid[7]["location"] == "Malad" and by_gid[7]["max_pair_distance_km"] == 210.92
    p2_md = (REPORTS_DIR / "phase2_quality_report.md").read_text(encoding="utf-8")
    assert "150.17 km" in p2_md and "210.92 km" in p2_md


def test_ra2019_total_row_removed_and_nans_kept():
    df = pd.read_parquet(PROCESSED_DIR / "ra2019_state_rates_clean.parquet")
    assert len(df) == 36
    assert not df["state_ut"].str.lower().eq("total").any()
    assert all("  " not in col for col in df.columns)

    # Known missing values preserved honestly
    telangana = df.loc[df["state_ut"] == "Telangana"]
    assert telangana["Total Number of Accidents Per Lakh Population - 2019"].isna().all()
    daman = df.loc[df["state_ut"] == "Daman and Diu"]
    assert daman["Total Number of Road Accidents per 10,000 Vehicles - 2019"].isna().all()


def test_national_trends_gaps_and_2017_blanks_preserved():
    df = pd.read_parquet(PROCESSED_DIR / "national_trends_clean.parquet")
    assert len(df) == 27
    expected_years = [1970, 1980, 1990] + list(range(1994, 2018))
    assert df["year"].tolist() == expected_years

    # Explicit gaps at 1980 (+10), 1990 (+10), and 1994 (+4)
    gap_years = df.loc[df["has_gap_from_previous"], "year"].tolist()
    assert gap_years == [1980, 1990, 1994]

    # 2017 missing values retained as NaN
    row_2017 = df.loc[df["year"] == 2017].iloc[0]
    assert pd.isna(row_2017["Total Number of Registered Motor Vehicles (in thousands)"])
    assert pd.isna(row_2017["Road Length (in kms)"])


def test_2001_2014_files_standardized_and_consistent():
    d3 = pd.read_parquet(PROCESSED_DIR / "time_of_day_2001_2014_clean.parquet")
    dm = pd.read_parquet(PROCESSED_DIR / "monthly_2001_2014_clean.parquet")

    assert len(d3) == 490
    assert len(dm) == 490
    assert d3["state_ut"].nunique() == 35
    assert dm["state_ut"].nunique() == 35
    assert "D&N Haveli" not in set(dm["state_ut"].unique())
    assert "Delhi Ut" not in set(dm["state_ut"].unique())
    assert set(d3["state_ut"].unique()) == set(dm["state_ut"].unique())
    assert not d3["state_ut"].str.contains("telangana", case=False).any()
    assert not dm["state_ut"].str.contains("telangana", case=False).any()

    # Yearly totals match each other
    assert d3.groupby("year")["Total"].sum().to_dict() == dm.groupby("year")["TOTAL"].sum().to_dict()


def test_quality_report_confirms_raw_untouched_and_dup_totals():
    report = json.loads((REPORTS_DIR / "phase2_quality_report.json").read_text(encoding="utf-8"))
    assert report["raw_files_untouched"] is True

    cmp_data = report["datasets"]["news_crashes"]["totals_with_vs_without_duplicates"]
    assert cmp_data["with_duplicates"]["crashes"] == 2898
    assert cmp_data["without_duplicates"]["crashes"] == 2887
    assert cmp_data["difference_removed"]["crashes"] == 11
    assert cmp_data["difference_removed"]["total_killed"] == 33
