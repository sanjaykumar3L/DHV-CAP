"""Phase 4 Statistical, Temporal, Choropleth & Hotspot Analysis Pipeline.

Precomputes all CO2/CO3 analysis artifacts for the API and frontend:
- Primary fatal crashes (News Crashes.xlsx, 2021-12-30 to 2023-12-30):
  distributions, fatality bands (NOT severity classes), associations (never
  causes), proxy-location flags (hospital, medical college, AIIMS, police
  station — kept, never deleted), and monthly series derived from Crash Date.
- National long-term totals (Road_Accidents_India.xls):
  1970, 1980, 1990, 1994-2017 with explicit gaps (never interpolated).
  Trend charts are sufficient; year-trend correlations are not highlighted.
- Time-of-day bands (only_road_accidents_data3.csv, 2001-2014, no Telangana).
- Monthly seasonality & STL (only_road_accidents_data_month2.csv, 2001-2014,
  no Telangana, standardized state names).
- 2016-2019 official state-rate choropleth (RA2019_A2.csv):
  - Combines Jammu and Kashmir + Ladakh into one pre-2020 polygon.
  - Combines Dadra and Nagar Haveli + Daman and Diu using COUNTS only
    (rates are set to null, never added or averaged).
- DBSCAN city-level clusters of reported fatal crashes & sensitivity grid in
  metric CRS EPSG:7755:
  - Keeps Jammu and Kashmir -> Ladakh (2 rows) as an explained boundary change.
  - Excludes all other spatial state mismatches > 25 km (6 rows) and lists
    them explicitly for manual checking.
  - Reports cluster results BOTH with and without flagged proxy locations.

Usage:
    python -m pipeline.analyse
"""

from __future__ import annotations

import json
import math
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import geopandas as gpd
import numpy as np
import pandas as pd
from scipy import stats
from sklearn.cluster import DBSCAN
from statsmodels.tsa.seasonal import STL

PROJECT_ROOT = Path(__file__).resolve().parents[1]
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
REPORTS_DIR = PROJECT_ROOT / "reports"

METRIC_CRS = "EPSG:7755"
STORAGE_CRS = "EPSG:4326"
HOTSPOT_MISMATCH_EXCLUDE_KM = 25.0

SENSITIVITY_EPS_KM = [5, 10, 15, 25, 50]
SENSITIVITY_MIN_SAMPLES = [5, 10, 15, 20]
DEFAULT_EPS_KM = 15
DEFAULT_MIN_SAMPLES = 10

# Keywords indicating a possible reporting proxy location rather than the exact crash spot.
PROXY_LOCATION_KEYWORDS = [
    ("medical college", re.compile(r"medical\s+college", re.IGNORECASE)),
    ("police station", re.compile(r"police\s+station", re.IGNORECASE)),
    ("aiims", re.compile(r"\baiims\b", re.IGNORECASE)),
    ("hospital", re.compile(r"hospital", re.IGNORECASE)),
]

WEEKDAY_ORDER = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
]
MONTH_ORDER = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]


def _clean_float(val: Any, digits: int = 4) -> float | None:
    if val is None or (isinstance(val, float) and (math.isnan(val) or math.isinf(val))):
        return None
    if pd.isna(val):
        return None
    return round(float(val), digits)


def format_p_display(p_val: float | None) -> str:
    """Format p-values honestly: show 'p < 0.001' instead of 0.0."""
    if p_val is None or math.isnan(p_val):
        return "not available"
    if p_val < 0.001:
        return "p < 0.001"
    return f"p = {p_val:.3f}"


def match_proxy_location_keyword(location: Any) -> str | None:
    """Return the matched proxy-location keyword (or None) without deleting rows."""
    if pd.isna(location):
        return None
    text = str(location)
    for label, pattern in PROXY_LOCATION_KEYWORDS:
        if pattern.search(text):
            return label
    return None


def _cramers_v(chi2: float, n: int, r: int, k: int) -> float:
    denom = min(r - 1, k - 1)
    if n == 0 or denom <= 0:
        return 0.0
    return float(math.sqrt(chi2 / (n * denom)))


def _chi_square_association(
    df: pd.DataFrame,
    col_a: str,
    col_b: str,
    top_a: int | None = None,
    custom_interpretation: str | None = None,
) -> dict[str, Any]:
    """Run Chi-square test of independence and Cramér's V (association only)."""
    sub = df[[col_a, col_b]].dropna()
    if top_a is not None:
        keep = sub[col_a].value_counts().head(top_a).index
        sub = sub.loc[sub[col_a].isin(keep)]
    table = pd.crosstab(sub[col_a], sub[col_b])
    chi2, p_val, dof, expected = stats.chi2_contingency(table)
    p_float = float(p_val)
    n = int(table.values.sum())
    cv = _cramers_v(float(chi2), n, table.shape[0], table.shape[1])
    low_expected = int((expected < 5).sum())

    interpretation = custom_interpretation or (
        f"Association test between {col_a} and {col_b} (Cramér's V = {cv:.3f}, "
        f"{format_p_display(p_float)}); describes statistical association only, not causation."
    )

    return {
        "variables": [col_a, col_b],
        "n": n,
        "chi2": _clean_float(chi2, 3),
        "dof": int(dof),
        "p_value": p_float,
        "p_display": format_p_display(p_float),
        "cramers_v": _clean_float(cv, 4),
        "expected_cells_below_5": low_expected,
        "total_cells": int(expected.size),
        "contingency_table": {
            str(idx): {str(col): int(table.loc[idx, col]) for col in table.columns}
            for idx in table.index
        },
        "interpretation": interpretation,
    }


def _group_numeric_stats(
    df: pd.DataFrame, group_col: str, value_col: str, top_n: int | None = None
) -> list[dict[str, Any]]:
    sub = df[[group_col, value_col]].dropna()
    if top_n is not None:
        keep = sub[group_col].value_counts().head(top_n).index
        sub = sub.loc[sub[group_col].isin(keep)]

    rows = []
    for key, grp in sub.groupby(group_col):
        vals = grp[value_col].astype(float)
        rows.append(
            {
                "group": str(key),
                "n": int(len(vals)),
                "sum": int(vals.sum()),
                "mean": _clean_float(vals.mean(), 2),
                "median": _clean_float(vals.median(), 2),
                "q1": _clean_float(vals.quantile(0.25), 2),
                "q3": _clean_float(vals.quantile(0.75), 2),
                "max": _clean_float(vals.max(), 2),
            }
        )
    return sorted(rows, key=lambda r: r["n"], reverse=True)


def _value_counts_list(series: pd.Series, order: list[str] | None = None) -> list[dict[str, Any]]:
    counts = series.astype("string").fillna("(not available)").value_counts()
    total = int(counts.sum())
    if order:
        items = [(k, int(counts.get(k, 0))) for k in order if k in counts.index]
    else:
        items = [(str(k), int(v)) for k, v in counts.items()]
    return [
        {
            "label": label,
            "count": count,
            "share_pct": _clean_float((count / total) * 100.0, 2) if total else 0.0,
        }
        for label, count in items
    ]


def analyse_primary(processed_dir: Path) -> dict[str, Any]:
    """CO2 distributions & CO3 associations on News Crashes (fatal only)."""
    gdf = gpd.read_parquet(processed_dir / "news_crashes_spatial.parquet")
    df = pd.DataFrame(gdf.drop(columns=["geometry"]))

    # Flag proxy locations (kept, NEVER deleted)
    df["proxy_location_keyword"] = df["location"].apply(match_proxy_location_keyword)
    df["is_proxy_location"] = df["proxy_location_keyword"].notna()

    def _headline(frame: pd.DataFrame) -> dict[str, Any]:
        killed = frame["killed"].astype(float)
        injured = frame["injured"].astype(float)
        return {
            "crashes": int(len(frame)),
            "total_killed": int(killed.sum()),
            "total_injured": int(injured.sum()),
            "mean_killed_per_crash": _clean_float(killed.mean(), 2),
            "median_killed_per_crash": _clean_float(killed.median(), 2),
            "iqr_killed": _clean_float(killed.quantile(0.75) - killed.quantile(0.25), 2),
            "max_killed_single_crash": int(killed.max()),
        }

    # Kruskal-Wallis: road_type x killed
    rt_groups = [grp["killed"].astype(float).values for _, grp in df.groupby("road_type")]
    kw_rt_stat, kw_rt_p = stats.kruskal(*rt_groups)

    # Mann-Whitney U: day_type (Weekday vs Weekend) x killed
    wd_vals = df.loc[df["day_type"] == "Weekday", "killed"].astype(float).values
    we_vals = df.loc[df["day_type"] == "Weekend", "killed"].astype(float).values
    mw_stat, mw_p = stats.mannwhitneyu(wd_vals, we_vals, alternative="two-sided")

    # Kruskal-Wallis: top 6 vehicle_1 x killed
    top6_v1 = df["vehicle_1"].value_counts().head(6).index
    v1_groups = [df.loc[df["vehicle_1"] == v, "killed"].astype(float).values for v in top6_v1]
    kw_v1_stat, kw_v1_p = stats.kruskal(*v1_groups)

    # City-group test (million-plus cities vs all other places) with explicit bias caveat
    df_city = df.assign(
        city_group=df["is_million_plus_city"].map(
            {True: "Million-plus cities", False: "All other places"}
        )
    )
    city_chi = _chi_square_association(
        df_city,
        "city_group",
        "fatality_band",
        custom_interpretation=(
            "Compares million-plus cities with all other places across fatality bands (1, 2-3, 4+). "
            "Describes association only, not causation; reporting bias is a possible explanation."
        ),
    )

    # Monthly time series derived from crash_date
    df["year_month"] = pd.to_datetime(df["crash_date"]).dt.strftime("%Y-%m")
    monthly = (
        df.groupby("year_month", sort=True)
        .agg(
            crashes=("s_no", "count"),
            killed=("killed", "sum"),
            injured=("injured", "sum"),
        )
        .reset_index()
    )

    # Fatality distribution histogram (1..9, 10+)
    k_clipped = df["killed"].astype(int).apply(lambda k: str(k) if k <= 9 else "10+")
    k_order = [str(i) for i in range(1, 10)] + ["10+"]

    proxy_rows = df.loc[df["is_proxy_location"]].sort_values("s_no")
    proxy_keyword_counts = (
        proxy_rows["proxy_location_keyword"].value_counts().to_dict()
    )

    # Secondary manual-review candidates not captured by the 4 core proxy keywords.
    extra_proxy_re = re.compile(r"\b(?:thana|chowki|ps)\b", re.IGNORECASE)
    extra_proxy_mask = (~df["is_proxy_location"]) & df["location"].astype(str).str.contains(extra_proxy_re, na=False)
    extra_proxy_rows = df.loc[extra_proxy_mask].sort_values("s_no")

    # Non-parametric effect sizes (epsilon-squared for Kruskal-Wallis, rank-biserial r for Mann-Whitney).
    n_tot = len(df)
    eps2_rt = (float(kw_rt_stat) - len(rt_groups) + 1) / (n_tot - len(rt_groups)) if n_tot > len(rt_groups) else 0.0
    n_v1 = sum(len(g) for g in v1_groups)
    eps2_v1 = (float(kw_v1_stat) - len(v1_groups) + 1) / (n_v1 - len(v1_groups)) if n_v1 > len(v1_groups) else 0.0
    r_rb_mw = 1.0 - (2.0 * float(mw_stat)) / (len(wd_vals) * len(we_vals)) if (len(wd_vals) * len(we_vals)) else 0.0

    return {
        "source": "News Crashes.xlsx (Times of India media reports, fatal crashes only)",
        "date_range": "2021-12-30 to 2023-12-30",
        "limitations": [
            "Every crash is fatal; fatality_band (1, 2-3, 4+) describes magnitude, not severity class.",
            "Shaped by Times of India media coverage; not a census of all Indian crashes.",
            "2021 contains only 10 crashes (Dec 30-31); Dec 2023 ends on Dec 30.",
            "Time of day, junction type, lighting, and weather are not available in this dataset.",
            "21 coordinates lie strictly outside their stated state polygon (17 assigned to a different state polygon, kept unchanged; 4 coastal/bridge nearest-polygon fallbacks).",
            f"{int(len(proxy_rows))} rows have location text containing hospital, medical college, AIIMS, or police station (flagged for manual review, not deleted).",
            "Observations are not strictly i.i.d. (media clustering and 26 rows sharing date/state/location); interpret p-values alongside effect sizes.",
        ],
        "headline": {
            "all_rows": _headline(df),
            "excluding_extra_duplicates": _headline(df.loc[~df["duplicate_is_extra"]]),
            "excluding_2021_rows": _headline(df.loc[~df["is_2021_crash"]]),
            "excluding_proxy_locations": _headline(df.loc[~df["is_proxy_location"]]),
            "excluding_extra_duplicates_and_2021": _headline(
                df.loc[(~df["duplicate_is_extra"]) & (~df["is_2021_crash"])]
            ),
        },
        "proxy_locations_flagged": {
            "count": int(len(proxy_rows)),
            "total_killed": int(proxy_rows["killed"].sum()),
            "keywords_checked": ["hospital", "medical college", "aiims", "police station"],
            "keyword_counts": {str(k): int(v) for k, v in proxy_keyword_counts.items()},
            "note": (
                "Flagged for manual review (may represent reporting proxy points rather than exact crash locations); NOT deleted. "
                "Note: s_no=1067 ('Kamakshi Hospital Intersection') names a road intersection and may be a landmark crash site."
            ),
            "rows": [
                {
                    "s_no": int(r["s_no"]),
                    "crash_date": str(r["crash_date"]),
                    "state": str(r["state"]),
                    "spatial_state": str(r["spatial_state"]),
                    "location": str(r["location"]),
                    "keyword": str(r["proxy_location_keyword"]),
                    "killed": int(r["killed"]),
                }
                for _, r in proxy_rows.iterrows()
            ],
            "additional_candidates_for_review": [
                {
                    "s_no": int(r["s_no"]),
                    "state": str(r["state"]),
                    "location": str(r["location"]),
                    "note": (
                        "Likely street name (P.S. Sivaswamy Salai), not a police station."
                        if int(r["s_no"]) == 5
                        else "Contains Thana / PS / Chowki token; unflagged by core 4-keyword regex."
                    ),
                }
                for _, r in extra_proxy_rows.iterrows()
            ],
        },
        "distributions": {
            "fatality_band": _value_counts_list(df["fatality_band"], order=["1", "2-3", "4+"]),
            "killed_histogram": _value_counts_list(k_clipped, order=k_order),
            "road_type": _value_counts_list(df["road_type"], order=["OR", "NH", "SH"]),
            "crash_type": _value_counts_list(df["crash_type"]),
            "vehicle_1": _value_counts_list(df["vehicle_1"]),
            "vehicle_object_2_top12": _value_counts_list(df["vehicle_object_2"])[:12],
            "gender": _value_counts_list(df["gender"]),
            "million_plus_city_flag": _value_counts_list(
                df["is_million_plus_city"].map(
                    {True: "Million-plus cities", False: "All other places"}
                )
            ),
            "state_top15": _value_counts_list(df["state"])[:15],
            "crash_weekday": _value_counts_list(df["crash_weekday"], order=WEEKDAY_ORDER),
            "day_type": _value_counts_list(df["day_type"], order=["Weekday", "Weekend"]),
            "crash_month_all_years": _value_counts_list(df["crash_month"], order=MONTH_ORDER),
            "crash_year": _value_counts_list(df["crash_year"].astype(str), order=["2021", "2022", "2023"]),
        },
        "associations": {
            "road_type_vs_fatality_band": _chi_square_association(
                df,
                "road_type",
                "fatality_band",
                custom_interpretation=(
                    "Statistically significant but very small effect size (Cramér's V ≈ 0.09); "
                    "describes statistical association only, not causation."
                ),
            ),
            "crash_type_top8_vs_fatality_band": _chi_square_association(df, "crash_type", "fatality_band", top_a=8),
            "million_plus_vs_fatality_band": city_chi,
            "road_type_vs_killed_kruskal": {
                "test": "Kruskal-Wallis H",
                "h_stat": _clean_float(kw_rt_stat, 3),
                "epsilon_squared": _clean_float(eps2_rt, 4),
                "p_value": float(kw_rt_p),
                "p_display": format_p_display(float(kw_rt_p)),
                "groups": _group_numeric_stats(df, "road_type", "killed"),
                "note": "Non-parametric comparison of killed count distributions across road types (very small effect size; association only, not causation).",
            },
            "day_type_vs_killed_mannwhitney": {
                "test": "Mann-Whitney U (two-sided)",
                "u_stat": _clean_float(mw_stat, 1),
                "rank_biserial_r": _clean_float(r_rb_mw, 4),
                "p_value": float(mw_p),
                "p_display": format_p_display(float(mw_p)),
                "groups": _group_numeric_stats(df, "day_type", "killed"),
                "note": "Compares Weekday vs Weekend killed-per-crash distributions (not statistically significant; association only, not causation).",
            },
            "vehicle_1_top6_vs_killed_kruskal": {
                "test": "Kruskal-Wallis H",
                "h_stat": _clean_float(kw_v1_stat, 3),
                "epsilon_squared": _clean_float(eps2_v1, 4),
                "p_value": float(kw_v1_p),
                "p_display": format_p_display(float(kw_v1_p)),
                "groups": _group_numeric_stats(df, "vehicle_1", "killed", top_n=6),
                "note": "Compares killed-per-crash across the 6 most frequent Victim mode / road user categories (association only, not causation).",
            },
        },
        "monthly_series": [
            {
                "year_month": str(r["year_month"]),
                "crashes": int(r["crashes"]),
                "killed": int(r["killed"]),
                "injured": int(r["injured"]),
                "is_partial_month": str(r["year_month"]) in ("2021-12", "2023-12"),
            }
            for _, r in monthly.iterrows()
        ],
    }


def analyse_national_trends(processed_dir: Path) -> dict[str, Any]:
    """Long-term national series with explicit non-uniform gaps (never interpolated).

    Per project review, year-trend correlations are intentionally NOT highlighted
    as findings — displaying the trend series honestly with gaps is sufficient.
    """
    df = pd.read_parquet(processed_dir / "national_trends_clean.parquet").sort_values("year")

    series = []
    for _, row in df.iterrows():
        series.append(
            {
                "year": int(row["year"]),
                "years_since_previous": (
                    int(row["years_since_previous"]) if pd.notna(row["years_since_previous"]) else None
                ),
                "has_gap_from_previous": bool(row["has_gap_from_previous"]),
                "accidents": int(row["Total Number of Road Accidents (in numbers)"]),
                "killed": int(row["Total Number of Persons Killed (in numbers)"]),
                "injured": int(row["Total Number of Persons Injured (in numbers)"]),
                "accidents_per_lakh_pop": _clean_float(row["Number of Accidents per Lakh Population"], 2),
                "accidents_per_10k_vehicles": _clean_float(row["Number of Accidents per Ten Thousand Vehicles"], 2),
                "accidents_per_10k_km": _clean_float(row["Number of Accidents per Ten Thousand Kms of Roads"], 2),
                "killed_per_lakh_pop": _clean_float(row["Number of Persons Killed Per Lakh Population"], 2),
                "killed_per_10k_vehicles": _clean_float(row["Number of Persons Killed Per Ten Thousand Vehicles"], 2),
            }
        )

    return {
        "source": "Road_Accidents_India.xls (national totals)",
        "years": "1970, 1980, 1990, 1994-2017",
        "years_recorded": [int(y) for y in df["year"].tolist()],
        "record_count": int(len(df)),
        "chart_rule": "Do NOT interpolate missing years (1971-1979, 1981-1989, 1991-1993) or space years evenly.",
        "missing_2017_note": "Registered vehicles, road length, and per-vehicle/per-km rates are not available for 2017.",
        "series": series,
    }


def analyse_time_of_day(processed_dir: Path) -> dict[str, Any]:
    """2001-2014 state x year x 3-hour band analysis (separate from primary)."""
    df = pd.read_parquet(processed_dir / "time_of_day_2001_2014_clean.parquet")
    band_cols = [c for c in df.columns if "hrs" in c]
    grand_total = int(df["Total"].sum())

    band_totals = [
        {
            "band": col,
            "is_day": "(Day)" in col,
            "accidents": int(df[col].sum()),
            "share_pct": _clean_float((df[col].sum() / grand_total) * 100.0, 2),
        }
        for col in band_cols
    ]
    day_total = sum(b["accidents"] for b in band_totals if b["is_day"])
    night_total = sum(b["accidents"] for b in band_totals if not b["is_day"])

    by_year = []
    for yr, grp in df.groupby("year", sort=True):
        row = {"year": int(yr), "total": int(grp["Total"].sum())}
        for col in band_cols:
            row[col] = int(grp[col].sum())
        by_year.append(row)

    peak_bands = {str(row["year"]): max(band_cols, key=lambda c: row[c]) for row in by_year}

    return {
        "source": "only_road_accidents_data3.csv (state x year x 3-hour band, 2001-2014)",
        "years": "2001-2014",
        "record_count": int(len(df)),
        "unique_states": int(df["state_ut"].nunique()),
        "limitations": [
            "No separate Telangana (pre-2014 split).",
            "Totals are lower than Road_Accidents_India.xls in some years (2001: 323,720 vs 405,637). Keep separate.",
        ],
        "grand_total_accidents": grand_total,
        "day_vs_night": {
            "day_06_18_accidents": day_total,
            "day_06_18_share_pct": _clean_float((day_total / grand_total) * 100.0, 2),
            "night_18_06_accidents": night_total,
            "night_18_06_share_pct": _clean_float((night_total / grand_total) * 100.0, 2),
        },
        "band_totals": band_totals,
        "peak_band_by_year": peak_bands,
        "yearly_series": by_year,
    }


def analyse_monthly_stl(processed_dir: Path) -> dict[str, Any]:
    """2001-2014 monthly seasonality and STL decomposition (separate from primary)."""
    df = pd.read_parquet(processed_dir / "monthly_2001_2014_clean.parquet")
    month_cols = [m.upper() for m in MONTH_ORDER]

    records = []
    for yr, grp in df.groupby("year", sort=True):
        for m_idx, m_col in enumerate(month_cols, start=1):
            records.append(
                {
                    "date": f"{int(yr):04d}-{m_idx:02d}",
                    "year": int(yr),
                    "month_num": m_idx,
                    "month": MONTH_ORDER[m_idx - 1],
                    "accidents": int(grp[m_col].sum()),
                }
            )
    ts_df = pd.DataFrame(records)
    y = pd.Series(
        ts_df["accidents"].astype(float).values,
        index=pd.date_range("2001-01-01", periods=len(ts_df), freq="MS"),
    )

    stl = STL(y, period=12, robust=True).fit()
    var_resid = float(np.var(stl.resid))
    var_tr_res = float(np.var(stl.trend + stl.resid))
    var_se_res = float(np.var(stl.seasonal + stl.resid))
    trend_strength = max(0.0, 1.0 - var_resid / var_tr_res) if var_tr_res > 0 else 0.0
    seasonal_strength = max(0.0, 1.0 - var_resid / var_se_res) if var_se_res > 0 else 0.0

    overall_mean = float(ts_df["accidents"].mean())
    monthly_profile = []
    for m_idx, m_name in enumerate(MONTH_ORDER, start=1):
        vals = ts_df.loc[ts_df["month_num"] == m_idx, "accidents"]
        monthly_profile.append(
            {
                "month_num": m_idx,
                "month": m_name,
                "mean_accidents": _clean_float(vals.mean(), 1),
                "median_accidents": _clean_float(vals.median(), 1),
                "seasonal_index": _clean_float(vals.mean() / overall_mean, 4),
            }
        )

    stl_series = [
        {
            "date": ts_df.loc[i, "date"],
            "observed": int(ts_df.loc[i, "accidents"]),
            "trend": _clean_float(stl.trend.iloc[i], 1),
            "seasonal": _clean_float(stl.seasonal.iloc[i], 1),
            "residual": _clean_float(stl.resid.iloc[i], 1),
        }
        for i in range(len(ts_df))
    ]

    return {
        "source": "only_road_accidents_data_month2.csv (state x year x month, 2001-2014)",
        "years": "2001-2014",
        "record_count": int(len(df)),
        "months_in_series": int(len(ts_df)),
        "unique_states_standardized": int(df["state_ut"].nunique()),
        "stl_method": "statsmodels STL (period=12, robust=True)",
        "trend_strength": _clean_float(trend_strength, 4),
        "seasonal_strength": _clean_float(seasonal_strength, 4),
        "peak_month_by_mean": max(monthly_profile, key=lambda r: r["mean_accidents"]),
        "trough_month_by_mean": min(monthly_profile, key=lambda r: r["mean_accidents"]),
        "limitations": [
            "No separate Telangana (pre-2014 split).",
            "D&N Haveli and Delhi Ut (2014) were standardized to D & N Haveli and Delhi (Ut) in Phase 2.",
            "Totals match data3 (2001-2014) but are lower than Road_Accidents_India.xls in some years.",
        ],
        "monthly_profile": monthly_profile,
        "stl_series": stl_series,
    }


def build_ra2019_choropleth(processed_dir: Path) -> dict[str, Any]:
    """Build 2016-2019 official state-rate choropleth (35 exact polygons)."""
    ra = pd.read_parquet(processed_dir / "ra2019_state_rates_clean.parquet")
    bnd = gpd.read_file(processed_dir / "india_states_boundaries.geojson")

    jk_label = "Jammu and Kashmir (incl. Ladakh, 2016-2019)"
    bnd_work = bnd.copy()
    bnd_work["choropleth_name"] = bnd_work["state_ut"].replace(
        {"Jammu and Kashmir": jk_label, "Ladakh": jk_label}
    )
    bnd_35 = (
        bnd_work[["choropleth_name", "geometry"]]
        .dissolve(by="choropleth_name", as_index=False)
        .sort_values("choropleth_name")
        .reset_index(drop=True)
    )

    count_cols = {
        "2016": "State/UT-Wise Total Number of Road Accidents during 2016",
        "2017": "State/UT-Wise Total Number of Road Accidents during 2017",
        "2018": "State/UT-Wise Total Number of Road Accidents during 2018",
        "2019": "State/UT-Wise Total Number of Road Accidents during 2019 - Numbers",
    }
    share_cols = {
        "2016": "Share of States/UTs in Total Number of Road Accidents - 2016",
        "2017": "Share of States/UTs in Total Number of Road Accidents - 2017",
        "2018": "Share of States/UTs in Total Number of Road Accidents - 2018",
        "2019": "Share of States/UTs in Total Number of Road Accidents - 2019",
    }
    pop_rate_cols = {yr: f"Total Number of Accidents Per Lakh Population - {yr}" for yr in ("2016", "2017", "2018", "2019")}
    veh_rate_cols = {yr: f"Total Number of Road Accidents per 10,000 Vehicles - {yr}" for yr in ("2016", "2017", "2018", "2019")}
    km_rate_cols = {
        "2016": "Total Number of Road Accidents per 10,000 Km of Roads - 2016",
        "2017": "Total Number of Road Accidents per 10,000 Km of Roads - 2017",
        "2018": "Total Number of Road Accidents per 10,000 Km of Roads - 2018(P)",
    }

    dnh_dd_names = {"Dadra and Nagar Haveli", "Daman and Diu"}
    dnh_dd_rows = ra.loc[ra["state_ut"].isin(dnh_dd_names)]
    other_rows = ra.loc[~ra["state_ut"].isin(dnh_dd_names)].copy()

    records = []
    for _, r in other_rows.iterrows():
        raw_name = str(r["state_ut"])
        cname = jk_label if raw_name == "Jammu and Kashmir" else raw_name
        records.append(
            {
                "choropleth_name": cname,
                "is_combined_boundary": cname == jk_label,
                "rate_note": (
                    "Not available for Telangana (per-lakh population blank in RA2019_A2.csv)."
                    if raw_name == "Telangana"
                    else (
                        "Combined post-2020 J&K and Ladakh geometry showing single 2016-2019 official figure."
                        if cname == jk_label
                        else None
                    )
                ),
                "accidents_2016": int(r[count_cols["2016"]]),
                "accidents_2017": int(r[count_cols["2017"]]),
                "accidents_2018": int(r[count_cols["2018"]]),
                "accidents_2019": int(r[count_cols["2019"]]),
                "share_2016": _clean_float(r[share_cols["2016"]], 4),
                "share_2017": _clean_float(r[share_cols["2017"]], 4),
                "share_2018": _clean_float(r[share_cols["2018"]], 4),
                "share_2019": _clean_float(r[share_cols["2019"]], 4),
                "rate_per_lakh_pop_2016": _clean_float(r[pop_rate_cols["2016"]], 2),
                "rate_per_lakh_pop_2017": _clean_float(r[pop_rate_cols["2017"]], 2),
                "rate_per_lakh_pop_2018": _clean_float(r[pop_rate_cols["2018"]], 2),
                "rate_per_lakh_pop_2019": _clean_float(r[pop_rate_cols["2019"]], 2),
                "rate_per_10k_veh_2016": _clean_float(r[veh_rate_cols["2016"]], 2),
                "rate_per_10k_veh_2017": _clean_float(r[veh_rate_cols["2017"]], 2),
                "rate_per_10k_veh_2018": _clean_float(r[veh_rate_cols["2018"]], 2),
                "rate_per_10k_veh_2019": _clean_float(r[veh_rate_cols["2019"]], 2),
                "rate_per_10k_km_2016": _clean_float(r[km_rate_cols["2016"]], 2),
                "rate_per_10k_km_2017": _clean_float(r[km_rate_cols["2017"]], 2),
                "rate_per_10k_km_2018p": _clean_float(r[km_rate_cols["2018"]], 2),
            }
        )

    dnhdd_label = "Dadra and Nagar Haveli and Daman and Diu"
    combined_dnhdd = {
        "choropleth_name": dnhdd_label,
        "is_combined_boundary": True,
        "rate_note": (
            "Combined from Dadra and Nagar Haveli + Daman and Diu using accident counts "
            "and national shares only; constituent rates are NOT summed or averaged."
        ),
        "accidents_2016": int(dnh_dd_rows[count_cols["2016"]].sum()),
        "accidents_2017": int(dnh_dd_rows[count_cols["2017"]].sum()),
        "accidents_2018": int(dnh_dd_rows[count_cols["2018"]].sum()),
        "accidents_2019": int(dnh_dd_rows[count_cols["2019"]].sum()),
        "share_2016": _clean_float(dnh_dd_rows[share_cols["2016"]].sum(), 4),
        "share_2017": _clean_float(dnh_dd_rows[share_cols["2017"]].sum(), 4),
        "share_2018": _clean_float(dnh_dd_rows[share_cols["2018"]].sum(), 4),
        "share_2019": _clean_float(dnh_dd_rows[share_cols["2019"]].sum(), 4),
        "rate_per_lakh_pop_2016": None,
        "rate_per_lakh_pop_2017": None,
        "rate_per_lakh_pop_2018": None,
        "rate_per_lakh_pop_2019": None,
        "rate_per_10k_veh_2016": None,
        "rate_per_10k_veh_2017": None,
        "rate_per_10k_veh_2018": None,
        "rate_per_10k_veh_2019": None,
        "rate_per_10k_km_2016": None,
        "rate_per_10k_km_2017": None,
        "rate_per_10k_km_2018p": None,
    }
    records.append(combined_dnhdd)

    table_df = pd.DataFrame(records).sort_values("choropleth_name").reset_index(drop=True)
    bnd_names = set(bnd_35["choropleth_name"].tolist())
    tbl_names = set(table_df["choropleth_name"].tolist())
    if bnd_names != tbl_names:
        raise ValueError(
            f"Choropleth mismatch: only_in_bnd={bnd_names - tbl_names}, only_in_tbl={tbl_names - bnd_names}"
        )

    geo_out = bnd_35.merge(table_df, on="choropleth_name", how="inner")
    geojson_path = processed_dir / "choropleth_ra2019_2016_2019.geojson"
    geo_out.to_file(geojson_path, driver="GeoJSON")

    top_count = (
        table_df.sort_values("accidents_2019", ascending=False)
        [["choropleth_name", "accidents_2019", "share_2019"]]
        .head(10)
        .to_dict(orient="records")
    )
    top_rate_pop = (
        table_df.dropna(subset=["rate_per_lakh_pop_2019"])
        .sort_values("rate_per_lakh_pop_2019", ascending=False)
        [["choropleth_name", "rate_per_lakh_pop_2019", "accidents_2019"]]
        .head(10)
        .to_dict(orient="records")
    )

    constituent_dnhdd = [
        {
            "state_ut": str(r["state_ut"]),
            "accidents_2016": int(r[count_cols["2016"]]),
            "accidents_2017": int(r[count_cols["2017"]]),
            "accidents_2018": int(r[count_cols["2018"]]),
            "accidents_2019": int(r[count_cols["2019"]]),
            "rate_per_lakh_pop_2019": _clean_float(r[pop_rate_cols["2019"]], 2),
            "rate_per_10k_veh_2019": _clean_float(r[veh_rate_cols["2019"]], 2),
            "rate_per_10k_km_2018p": _clean_float(r[km_rate_cols["2018"]], 2),
        }
        for _, r in dnh_dd_rows.iterrows()
    ]

    return {
        "source": "RA2019_A2.csv (official state accidents & rates, 2016-2019)",
        "years": "2016-2019",
        "geojson_file": str(geojson_path.relative_to(PROJECT_ROOT)),
        "geojson_size_kb": round(geojson_path.stat().st_size / 1024.0, 1),
        "feature_count": int(len(geo_out)),
        "combined_units_notes": {
            jk_label: "Combined post-2020 Jammu and Kashmir + Ladakh polygons to match 2016-2019 pre-split data without inventing splits.",
            dnhdd_label: "Combined constituent rows using accident counts and shares only; all rates set to null (never summed or averaged).",
        },
        "dnh_dd_constituents_reference": constituent_dnhdd,
        "dnh_dd_combined_counts": {
            "2016": combined_dnhdd["accidents_2016"],
            "2017": combined_dnhdd["accidents_2017"],
            "2018": combined_dnhdd["accidents_2018"],
            "2019": combined_dnhdd["accidents_2019"],
        },
        "top_10_by_2019_count": top_count,
        "top_10_by_2019_rate_per_lakh_pop": top_rate_pop,
        "rows": records,
    }


def _run_dbscan_suite(gdf_input: gpd.GeoDataFrame) -> dict[str, Any]:
    """Run sensitivity grid + default clustering in metric CRS EPSG:7755."""
    work = gdf_input.copy().reset_index(drop=True)
    metric_gdf = work.to_crs(METRIC_CRS)
    coords_m = np.column_stack([metric_gdf.geometry.x.values, metric_gdf.geometry.y.values])

    sensitivity_grid = []
    default_labels: np.ndarray | None = None

    for eps_km in SENSITIVITY_EPS_KM:
        eps_m = eps_km * 1000.0
        for min_samples in SENSITIVITY_MIN_SAMPLES:
            labels = DBSCAN(eps=eps_m, min_samples=min_samples, metric="euclidean").fit_predict(
                coords_m
            )
            is_cluster = labels >= 0
            n_clusters = int(len(set(labels)) - (1 if -1 in labels else 0))
            clustered_count = int(is_cluster.sum())
            noise_count = int((~is_cluster).sum())
            largest_size = int(pd.Series(labels[is_cluster]).value_counts().max()) if n_clusters > 0 else 0

            sensitivity_grid.append(
                {
                    "eps_km": eps_km,
                    "min_samples": min_samples,
                    "n_clusters": n_clusters,
                    "clustered_crashes": clustered_count,
                    "clustered_pct": _clean_float((clustered_count / len(work)) * 100.0, 2),
                    "noise_crashes": noise_count,
                    "noise_pct": _clean_float((noise_count / len(work)) * 100.0, 2),
                    "largest_cluster_size": largest_size,
                    "largest_cluster_pct_of_input": _clean_float(
                        (largest_size / len(work)) * 100.0, 2
                    ),
                }
            )
            if eps_km == DEFAULT_EPS_KM and min_samples == DEFAULT_MIN_SAMPLES:
                default_labels = labels

    assert default_labels is not None
    work["cluster_id"] = default_labels.astype(int)

    clusters_summary = []
    for cid, grp in work.loc[work["cluster_id"] >= 0].groupby("cluster_id"):
        clusters_summary.append(
            {
                "cluster_id": int(cid),
                "crashes": int(len(grp)),
                "killed": int(grp["killed"].sum()),
                "injured": int(grp["injured"].sum()),
                "proxy_locations_in_cluster": int(grp["is_proxy_location"].sum()),
                "centroid_lat": _clean_float(grp["latitude"].mean(), 4),
                "centroid_lon": _clean_float(grp["longitude"].mean(), 4),
                "dominant_spatial_state": str(grp["spatial_state"].mode().iloc[0]),
                "most_common_location": str(grp["location"].mode().iloc[0]),
            }
        )
    clusters_summary.sort(key=lambda r: r["crashes"], reverse=True)

    return {
        "input_crashes": int(len(work)),
        "default_params": {"eps_km": DEFAULT_EPS_KM, "min_samples": DEFAULT_MIN_SAMPLES},
        "default_cluster_count": len(clusters_summary),
        "default_clustered_crashes": int((work["cluster_id"] >= 0).sum()),
        "default_noise_crashes": int((work["cluster_id"] == -1).sum()),
        "default_top_15_clusters": clusters_summary[:15],
        "sensitivity_grid": sensitivity_grid,
    }


def _cluster_snapshot(gdf_input: gpd.GeoDataFrame) -> dict[str, Any]:
    """Run default DBSCAN clustering and return per-cluster membership & centroids."""
    work = gdf_input.copy().reset_index(drop=True)
    metric_gdf = work.to_crs(METRIC_CRS)
    xs = metric_gdf.geometry.x.values
    ys = metric_gdf.geometry.y.values
    labels = DBSCAN(
        eps=DEFAULT_EPS_KM * 1000.0,
        min_samples=DEFAULT_MIN_SAMPLES,
        metric="euclidean",
    ).fit_predict(np.column_stack([xs, ys]))
    work["_cid"] = labels
    work["_xm"] = xs
    work["_ym"] = ys

    clusters: dict[int, dict[str, Any]] = {}
    for cid in sorted(set(int(c) for c in labels if c >= 0)):
        grp = work.loc[work["_cid"] == cid]
        modes = sorted(str(v) for v in grp["location"].mode().tolist())
        clusters[cid] = {
            "cluster_id": cid,
            "s_nos": set(int(v) for v in grp["s_no"].tolist()),
            "crashes": int(len(grp)),
            "killed": int(grp["killed"].sum()),
            "injured": int(grp["injured"].sum()),
            "dominant_spatial_state": str(grp["spatial_state"].mode().iloc[0]),
            "most_common_location": modes[0],
            "mode_locations": modes,
            "x_mean": float(grp["_xm"].mean()),
            "y_mean": float(grp["_ym"].mean()),
            "centroid_lat": _clean_float(grp["latitude"].mean(), 4),
            "centroid_lon": _clean_float(grp["longitude"].mean(), 4),
        }
    return {"clusters": clusters, "total_clusters": len(clusters)}


def _compare_cluster_scenarios(
    ref_snap: dict[str, Any],
    tgt_snap: dict[str, Any],
    mismatch_snos: set[int],
) -> dict[str, Any]:
    """Compare two DBSCAN cluster snapshots by maximum Jaccard overlap."""
    changed: list[dict[str, Any]] = []
    unchanged = 0
    for rcid, rc in ref_snap["clusters"].items():
        best_cid, best_j = None, -1.0
        for tcid, tc in tgt_snap["clusters"].items():
            inter = len(rc["s_nos"] & tc["s_nos"])
            union = len(rc["s_nos"] | tc["s_nos"])
            j = inter / union if union else 0.0
            if j > best_j:
                best_j = j
                best_cid = tcid
        assert best_cid is not None
        tc = tgt_snap["clusters"][best_cid]
        removed = sorted(rc["s_nos"] - tc["s_nos"])
        added = sorted(tc["s_nos"] - rc["s_nos"])
        shift_m = float(np.hypot(rc["x_mean"] - tc["x_mean"], rc["y_mean"] - tc["y_mean"]))
        if not removed and not added and shift_m < 0.01:
            unchanged += 1
            continue
        cascaded_non_mismatch = [s for s in removed if s not in mismatch_snos]
        changed.append(
            {
                "cluster_id": int(rcid),
                "dominant_spatial_state": rc["dominant_spatial_state"],
                "most_common_location": rc["most_common_location"],
                "mode_label_ties": rc["mode_locations"] if len(rc["mode_locations"]) > 1 else [],
                "ref_crashes": rc["crashes"],
                "tgt_crashes": tc["crashes"],
                "delta_crashes": tc["crashes"] - rc["crashes"],
                "ref_killed": rc["killed"],
                "tgt_killed": tc["killed"],
                "ref_injured": rc["injured"],
                "tgt_injured": tc["injured"],
                "jaccard": round(best_j, 4),
                "centroid_shift_m": round(shift_m, 1),
                "removed_s_nos": removed,
                "added_s_nos": added,
                "cascaded_non_mismatch_s_nos": cascaded_non_mismatch,
            }
        )
    return {
        "total_clusters": int(ref_snap["total_clusters"]),
        "unchanged_clusters": int(unchanged),
        "changed_clusters": changed,
    }


def analyse_hotspots_dbscan(processed_dir: Path) -> dict[str, Any]:
    """Run DBSCAN city-level clusters of reported fatal crashes (with & without proxy locations)."""
    gdf = gpd.read_parquet(processed_dir / "news_crashes_spatial.parquet")
    gdf["proxy_location_keyword"] = gdf["location"].apply(match_proxy_location_keyword)
    gdf["is_proxy_location"] = gdf["proxy_location_keyword"].notna()

    is_mismatch = ~gdf["spatial_state_match"]
    is_jk_to_ladakh = (
        is_mismatch
        & (gdf["state"] == "Jammu and Kashmir")
        & (gdf["spatial_state"] == "Ladakh")
    )
    is_other_over_25km = (
        is_mismatch
        & (~is_jk_to_ladakh)
        & (gdf["distance_to_stated_state_m"] > HOTSPOT_MISMATCH_EXCLUDE_KM * 1000.0)
    )

    excluded_df = gdf.loc[is_other_over_25km].sort_values(
        "distance_to_stated_state_m", ascending=False
    )
    explained_df = gdf.loc[is_jk_to_ladakh].sort_values("s_no")
    base_gdf = gdf.loc[~is_other_over_25km].copy().reset_index(drop=True)
    no_proxy_gdf = base_gdf.loc[~base_gdf["is_proxy_location"]].copy().reset_index(drop=True)

    with_proxy_res = _run_dbscan_suite(base_gdf)
    without_proxy_res = _run_dbscan_suite(no_proxy_gdf)

    proxy_in_base = base_gdf.loc[base_gdf["is_proxy_location"]].sort_values("s_no")

    all_rows_gdf = gdf.copy().reset_index(drop=True)
    no_mismatch_gdf = gdf.loc[~is_mismatch].copy().reset_index(drop=True)
    all_rows_res = _run_dbscan_suite(all_rows_gdf)
    no_mismatch_res = _run_dbscan_suite(no_mismatch_gdf)

    mismatch_snos = set(int(v) for v in gdf.loc[is_mismatch, "s_no"].tolist())
    snap_a = _cluster_snapshot(all_rows_gdf)
    snap_b = _cluster_snapshot(base_gdf)
    snap_c = _cluster_snapshot(no_mismatch_gdf)
    cmp_ab = _compare_cluster_scenarios(snap_a, snap_b, mismatch_snos)
    cmp_bc = _compare_cluster_scenarios(snap_b, snap_c, mismatch_snos)
    cmp_ac = _compare_cluster_scenarios(snap_a, snap_c, mismatch_snos)

    return {
        "title": "City-level clusters of reported fatal crashes (DBSCAN)",
        "source": "News Crashes.xlsx (spatial GeoParquet, EPSG:7755 metric clustering)",
        "years": "2021-12-30 to 2023-12-30",
        "metric_crs": METRIC_CRS,
        "exclusion_rule": (
            f"Exclude spatial mismatches > {HOTSPOT_MISMATCH_EXCLUDE_KM:.0f} km from stated state, "
            "EXCEPT Jammu and Kashmir -> Ladakh (explained post-2019 boundary change). "
            "Note: 25 km is a post-hoc, exploratory observed-gap threshold selected after reviewing Phase 3's "
            "17 mismatch distances (border-corridor mismatches are 0.05-4.08 km; next is 26.90 km). "
            "All three scenarios (A: all 2,898 rows, B: excluding 6 >25 km, C: excluding all 17) yield "
            "identical cluster counts (27 at eps=15 km, min_samples=10), but identical cluster counts "
            "do NOT imply identical cluster membership (see scenario_comparison.cluster_level_sensitivity). "
            "Original `state` values are never changed. Flagged proxy locations (hospital, "
            "medical college, AIIMS, police station) are kept in the primary dataset and compared "
            "both with and without them below."
        ),
        "scenario_comparison": {
            "A_all_2898": {
                "input_crashes": all_rows_res["input_crashes"],
                "cluster_count": all_rows_res["default_cluster_count"],
                "clustered_crashes": all_rows_res["default_clustered_crashes"],
                "noise_crashes": all_rows_res["default_noise_crashes"],
            },
            "B_excl_6_gt25km_non_ladakh": {
                "input_crashes": with_proxy_res["input_crashes"],
                "cluster_count": with_proxy_res["default_cluster_count"],
                "clustered_crashes": with_proxy_res["default_clustered_crashes"],
                "noise_crashes": with_proxy_res["default_noise_crashes"],
            },
            "C_excl_all_17_mismatches": {
                "input_crashes": no_mismatch_res["input_crashes"],
                "cluster_count": no_mismatch_res["default_cluster_count"],
                "clustered_crashes": no_mismatch_res["default_clustered_crashes"],
                "noise_crashes": no_mismatch_res["default_noise_crashes"],
            },
            "cluster_level_sensitivity": {
                "note": (
                    "25 of 27 clusters remain identical across A, B, and C; identical cluster counts "
                    "do not imply identical membership. s_no=1155 (Haryana/Nawanagar) is NOT a state "
                    "mismatch, yet drops into noise in C because removing neighbouring mismatch records "
                    "(s_no=1461 and s_no=764) breaks DBSCAN reachability within 15 km. Cluster location "
                    "labels use pandas alphabetical .mode() tie-breaking when top location names tie."
                ),
                "A_vs_B": cmp_ab,
                "B_vs_C": cmp_bc,
                "A_vs_C": cmp_ac,
            },
        },
        "total_crashes": int(len(gdf)),
        "explained_boundary_changes_kept": int(len(explained_df)),
        "explained_boundary_changes": [
            {
                "s_no": int(r["s_no"]),
                "crash_date": str(r["crash_date"]),
                "stated_state": str(r["state"]),
                "spatial_state": str(r["spatial_state"]),
                "location": str(r["location"]),
                "distance_to_stated_state_km": _clean_float(
                    float(r["distance_to_stated_state_m"]) / 1000.0, 2
                ),
                "reason": "Explained post-2019 boundary change (Jammu and Kashmir -> Ladakh); retained.",
            }
            for _, r in explained_df.iterrows()
        ],
        "excluded_count": int(len(excluded_df)),
        "excluded_for_manual_check": [
            {
                "s_no": int(r["s_no"]),
                "crash_date": str(r["crash_date"]),
                "stated_state": str(r["state"]),
                "spatial_state": str(r["spatial_state"]),
                "location": str(r["location"]),
                "latitude": _clean_float(r["latitude"], 6),
                "longitude": _clean_float(r["longitude"], 6),
                "killed": int(r["killed"]),
                "distance_to_stated_state_km": _clean_float(
                    float(r["distance_to_stated_state_m"]) / 1000.0, 2
                ),
                "reason": "Spatial mismatch > 25 km (not J&K -> Ladakh boundary change); flagged for manual check.",
            }
            for _, r in excluded_df.iterrows()
        ],
        "proxy_locations_in_base_count": int(len(proxy_in_base)),
        "proxy_locations_in_all_rows_count": int(gdf["is_proxy_location"].sum()),
        "proxy_locations_for_manual_review": [
            {
                "s_no": int(r["s_no"]),
                "crash_date": str(r["crash_date"]),
                "stated_state": str(r["state"]),
                "spatial_state": str(r["spatial_state"]),
                "location": str(r["location"]),
                "keyword": str(r["proxy_location_keyword"]),
                "killed": int(r["killed"]),
            }
            for _, r in proxy_in_base.iterrows()
        ],
        "with_proxy_locations": with_proxy_res,
        "without_proxy_locations": without_proxy_res,
        "caveat": (
            "These are city-level clusters of reported fatal crashes from Times of India articles "
            "(shaped by media coverage, geocoding precision, and possible reporting proxies such as "
            "hospitals or police stations), not a complete map of all road crashes."
        ),
    }


def run_analysis(processed_dir: Path = PROCESSED_DIR) -> dict[str, Any]:
    """Run all Phase 4 analyses and persist JSON + GeoJSON artifacts."""
    primary = analyse_primary(processed_dir)
    national = analyse_national_trends(processed_dir)
    tod = analyse_time_of_day(processed_dir)
    monthly_stl = analyse_monthly_stl(processed_dir)
    choropleth = build_ra2019_choropleth(processed_dir)
    hotspots = analyse_hotspots_dbscan(processed_dir)

    artifacts = {
        "analysis_primary.json": primary,
        "analysis_national_trends.json": national,
        "analysis_time_of_day.json": tod,
        "analysis_monthly_stl.json": monthly_stl,
        "analysis_choropleth_ra2019.json": choropleth,
        "analysis_hotspots.json": hotspots,
    }
    for filename, payload in artifacts.items():
        (processed_dir / filename).write_text(json.dumps(payload, indent=2), encoding="utf-8")

    return {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "phase": "Phase 4 - Statistical, Temporal, Choropleth & City-Level Cluster Analysis",
        "artifacts": list(artifacts.keys()) + ["choropleth_ra2019_2016_2019.geojson"],
        "primary_summary": {
            "headline": primary["headline"],
            "proxy_locations_count": primary["proxy_locations_flagged"]["count"],
            "proxy_keyword_counts": primary["proxy_locations_flagged"]["keyword_counts"],
            "associations": {
                k: {fk: fv for fk, fv in v.items() if fk != "contingency_table"}
                for k, v in primary["associations"].items()
            },
        },
        "national_trends_summary": {
            "years_recorded": national["years_recorded"],
            "chart_rule": national["chart_rule"],
            "missing_2017_note": national["missing_2017_note"],
        },
        "time_of_day_summary": {
            "grand_total_accidents": tod["grand_total_accidents"],
            "day_vs_night": tod["day_vs_night"],
            "band_totals": tod["band_totals"],
        },
        "monthly_stl_summary": {
            "months_in_series": monthly_stl["months_in_series"],
            "trend_strength": monthly_stl["trend_strength"],
            "seasonal_strength": monthly_stl["seasonal_strength"],
            "peak_month_by_mean": monthly_stl["peak_month_by_mean"],
            "trough_month_by_mean": monthly_stl["trough_month_by_mean"],
        },
        "choropleth_summary": {
            "feature_count": choropleth["feature_count"],
            "geojson_file": choropleth["geojson_file"],
            "geojson_size_kb": choropleth["geojson_size_kb"],
            "dnh_dd_combined_counts": choropleth["dnh_dd_combined_counts"],
            "top_5_by_2019_count": choropleth["top_10_by_2019_count"][:5],
            "top_5_by_2019_rate_per_lakh_pop": choropleth["top_10_by_2019_rate_per_lakh_pop"][:5],
        },
        "clusters_summary": {
            "title": hotspots["title"],
            "exclusion_rule": hotspots["exclusion_rule"],
            "scenario_comparison": hotspots["scenario_comparison"],
            "total_crashes": hotspots["total_crashes"],
            "explained_boundary_changes_kept": hotspots["explained_boundary_changes_kept"],
            "excluded_count": hotspots["excluded_count"],
            "excluded_for_manual_check": hotspots["excluded_for_manual_check"],
            "proxy_locations_in_all_rows_count": hotspots["proxy_locations_in_all_rows_count"],
            "proxy_locations_in_base_count": hotspots["proxy_locations_in_base_count"],
            "with_proxy_locations": hotspots["with_proxy_locations"],
            "without_proxy_locations": hotspots["without_proxy_locations"],
        },
    }


def format_markdown_report(report: dict[str, Any]) -> str:
    ps = report["primary_summary"]
    h_all = ps["headline"]["all_rows"]
    h_nodup = ps["headline"]["excluding_extra_duplicates"]
    h_noproxy = ps["headline"]["excluding_proxy_locations"]
    nat = report["national_trends_summary"]
    tod = report["time_of_day_summary"]
    stl = report["monthly_stl_summary"]
    ch = report["choropleth_summary"]
    cs = report["clusters_summary"]
    wp = cs["with_proxy_locations"]
    wop = cs["without_proxy_locations"]

    rt_chi = ps["associations"]["road_type_vs_fatality_band"]
    ct_chi = ps["associations"]["crash_type_top8_vs_fatality_band"]
    mp_chi = ps["associations"]["million_plus_vs_fatality_band"]
    rt_kw = ps["associations"]["road_type_vs_killed_kruskal"]
    dt_mw = ps["associations"]["day_type_vs_killed_mannwhitney"]
    v1_kw = ps["associations"]["vehicle_1_top6_vs_killed_kruskal"]

    lines = [
        "# Phase 4 Analysis Report (CO2 & CO3)",
        "",
        f"- **Generated (UTC):** {report['generated_at_utc']}",
        "- **Rule:** All datasets remain strictly separate. Findings describe statistical **associations, never causes**.",
        "",
        "## 1. Primary Dataset Associations (`News Crashes.xlsx`, 2021-12-30 to 2023-12-30, fatal only)",
        "",
        f"- **All rows:** {h_all['crashes']:,} crashes | {h_all['total_killed']:,} killed | {h_all['total_injured']:,} injured | median killed/crash: **{h_all['median_killed_per_crash']}** (mean {h_all['mean_killed_per_crash']}, IQR {h_all['iqr_killed']}, max {h_all['max_killed_single_crash']})",
        f"- **Excluding 11 extra duplicates:** {h_nodup['crashes']:,} crashes | {h_nodup['total_killed']:,} killed | {h_nodup['total_injured']:,} injured",
        f"- **Flagged proxy locations (`hospital`, `medical college`, `AIIMS`, `police station` — kept, not deleted):** **{ps['proxy_locations_count']}** rows ({ps['proxy_keyword_counts']}). Excluding them leaves {h_noproxy['crashes']:,} crashes / {h_noproxy['total_killed']:,} killed.",
        "",
        "| Test (association only) | Statistic | p-value | Effect / Summary |",
        "|---|---:|---:|---|",
        f"| `road_type` × `fatality_band` (Chi-square) | χ² = {rt_chi['chi2']} (dof={rt_chi['dof']}) | {rt_chi['p_display']} | Cramér's V = **{rt_chi['cramers_v']}** (n={rt_chi['n']:,}) |",
        f"| `crash_type` (top 8) × `fatality_band` (Chi-square) | χ² = {ct_chi['chi2']} (dof={ct_chi['dof']}) | {ct_chi['p_display']} | Cramér's V = **{ct_chi['cramers_v']}** (n={ct_chi['n']:,}) |",
        f"| **Million-plus cities vs all other places** × `fatality_band` (Chi-square) | χ² = {mp_chi['chi2']} (dof={mp_chi['dof']}) | {mp_chi['p_display']} | Cramér's V = **{mp_chi['cramers_v']}** (n={mp_chi['n']:,}) — *possible media/reporting bias* |",
        f"| `road_type` × `killed` (Kruskal-Wallis) | H = {rt_kw['h_stat']} | {rt_kw['p_display']} | Median killed: "
        + ", ".join(f"{g['group']}={g['median']} (mean {g['mean']})" for g in rt_kw["groups"])
        + " |",
        f"| `day_type` × `killed` (Mann-Whitney U) | U = {dt_mw['u_stat']} | {dt_mw['p_display']} | Median killed: "
        + ", ".join(f"{g['group']}={g['median']} (mean {g['mean']})" for g in dt_mw["groups"])
        + " |",
        f"| `vehicle_1` (top 6) × `killed` (Kruskal-Wallis) | H = {v1_kw['h_stat']} | {v1_kw['p_display']} | Top groups compared |",
        "",
        f"> **Note on the city comparison:** {mp_chi['interpretation']}",
        "",
        "## 2. National Trends (`Road_Accidents_India.xls`, 1970, 1980, 1990, 1994–2017)",
        "",
        f"- Recorded years: `{nat['years_recorded']}`.",
        f"- {nat['chart_rule']}",
        f"- {nat['missing_2017_note']}",
        "- Trend charts are sufficient for this series; year-trend correlations are intentionally not highlighted as findings.",
        "",
        "## 3. Time of Day (`only_road_accidents_data3.csv`, 2001–2014, 35 states/UTs, no Telangana)",
        "",
        f"- Grand total: **{tod['grand_total_accidents']:,}** accidents | Day (06–18 hrs): **{tod['day_vs_night']['day_06_18_share_pct']}%** | Night (18–06 hrs): **{tod['day_vs_night']['night_18_06_share_pct']}%**",
        "",
        "| 3-hour band | Accidents | Share (%) |",
        "|---|---:|---:|",
    ]
    for b in tod["band_totals"]:
        lines.append(f"| {b['band']} | {b['accidents']:,} | {b['share_pct']:.2f}% |")

    lines.extend(
        [
            "",
            "## 4. Monthly Seasonality & STL (`only_road_accidents_data_month2.csv`, 2001–2014, 168 months)",
            "",
            f"- Trend strength: **{stl['trend_strength']}** | Seasonal strength: **{stl['seasonal_strength']}**",
            f"- Peak month (mean): **{stl['peak_month_by_mean']['month']}** ({stl['peak_month_by_mean']['mean_accidents']:,}, index {stl['peak_month_by_mean']['seasonal_index']})",
            f"- Trough month (mean): **{stl['trough_month_by_mean']['month']}** ({stl['trough_month_by_mean']['mean_accidents']:,}, index {stl['trough_month_by_mean']['seasonal_index']})",
            "",
            "## 5. Official State-Rate Choropleth (`RA2019_A2.csv`, 2016–2019)",
            "",
            f"- Output GeoJSON: `{ch['geojson_file']}` (**{ch['feature_count']}** polygons, {ch['geojson_size_kb']} KB)",
            "- **Jammu and Kashmir + Ladakh:** combined into `Jammu and Kashmir (incl. Ladakh, 2016-2019)` (single 2016–2019 polygon).",
            f"- **Dadra and Nagar Haveli + Daman and Diu:** combined using counts only (`2016: {ch['dnh_dd_combined_counts']['2016']}`, `2017: {ch['dnh_dd_combined_counts']['2017']}`, `2018: {ch['dnh_dd_combined_counts']['2018']}`, `2019: {ch['dnh_dd_combined_counts']['2019']}`); all rates set to `null` (never summed or averaged).",
            "- **Top 5 by 2019 accident count:** "
            + ", ".join(f"{r['choropleth_name']} ({r['accidents_2019']:,})" for r in ch["top_5_by_2019_count"]),
            "- **Top 5 by 2019 rate per lakh pop (excluding Telangana & combined DNHDD):** "
            + ", ".join(f"{r['choropleth_name']} ({r['rate_per_lakh_pop_2019']})" for r in ch["top_5_by_2019_rate_per_lakh_pop"]),
            "",
            "## 6. City-Level Clusters of Reported Fatal Crashes (DBSCAN, `EPSG:7755` metres)",
            "",
            f"- Total crashes: **{cs['total_crashes']:,}**",
            f"- Explained boundary changes kept (`Jammu and Kashmir` → `Ladakh`): **{cs['explained_boundary_changes_kept']}** (`S. No. 1205 Sasoma`, `S. No. 2547 Kiari`)",
            f"- **Excluded from DBSCAN (other mismatches > 25 km): {cs['excluded_count']}**",
            f"- **Exclusion rule:** {cs['exclusion_rule']}",
            f"- Proxy locations flagged for manual review (`hospital`, `medical college`, `AIIMS`, `police station`): **{cs['proxy_locations_in_all_rows_count']}** total (**{cs['proxy_locations_in_base_count']}** inside the {wp['input_crashes']:,} DBSCAN input rows)",
            "",
            "### Scenario Comparison: Mismatch Exclusion Sensitivity (`eps = 15 km`, `min_samples = 10`)",
            "",
            "| Scenario | Input | Clusters | Clustered | Noise |",
            "|---|---:|---:|---:|---:|",
            f"| A: All rows | {cs['scenario_comparison']['A_all_2898']['input_crashes']:,} | {cs['scenario_comparison']['A_all_2898']['cluster_count']} | {cs['scenario_comparison']['A_all_2898']['clustered_crashes']:,} | {cs['scenario_comparison']['A_all_2898']['noise_crashes']:,} |",
            f"| B: Excl. 6 non-Ladakh >25 km | {cs['scenario_comparison']['B_excl_6_gt25km_non_ladakh']['input_crashes']:,} | {cs['scenario_comparison']['B_excl_6_gt25km_non_ladakh']['cluster_count']} | {cs['scenario_comparison']['B_excl_6_gt25km_non_ladakh']['clustered_crashes']:,} | {cs['scenario_comparison']['B_excl_6_gt25km_non_ladakh']['noise_crashes']:,} |",
            f"| C: Excl. all 17 mismatches | {cs['scenario_comparison']['C_excl_all_17_mismatches']['input_crashes']:,} | {cs['scenario_comparison']['C_excl_all_17_mismatches']['cluster_count']} | {cs['scenario_comparison']['C_excl_all_17_mismatches']['clustered_crashes']:,} | {cs['scenario_comparison']['C_excl_all_17_mismatches']['noise_crashes']:,} |",
            "",
            f"{cs['scenario_comparison']['cluster_level_sensitivity']['note']}",
            "",
            "| Comparison | Cluster | Crashes (Ref → Tgt) | Jaccard | Centroid shift (m) | Mode-label ties | Cascaded non-mismatch `s_no` |",
            "|---|---|---|---:|---:|---|---|",
            *[
                (
                    f"| {label} | {chg['cluster_id']} ({chg['dominant_spatial_state']} / {chg['most_common_location']}) | "
                    f"{chg['ref_crashes']} → {chg['tgt_crashes']} ({chg['delta_crashes']:+d}) | "
                    f"{chg['jaccard']:.4f} | {chg['centroid_shift_m']:.1f} | "
                    f"{', '.join(chg['mode_label_ties']) if chg['mode_label_ties'] else '—'} | "
                    f"{', '.join(str(s) for s in chg['cascaded_non_mismatch_s_nos']) if chg['cascaded_non_mismatch_s_nos'] else '—'} |"
                )
                for label in ("A_vs_B", "B_vs_C", "A_vs_C")
                for chg in cs["scenario_comparison"]["cluster_level_sensitivity"][label]["changed_clusters"]
            ],
            "",
            "### Excluded Crashes for Manual Checking",
            "",
            "| S. No. | Date | Stated `state` | `spatial_state` | Location | Dist to stated (km) |",
            "|---:|---|---|---|---|---:|",
        ]
    )
    for ex in cs["excluded_for_manual_check"]:
        lines.append(
            f"| {ex['s_no']} | {ex['crash_date']} | {ex['stated_state']} | {ex['spatial_state']} | {ex['location']} | {ex['distance_to_stated_state_km']:.2f} |"
        )

    lines.extend(
        [
            "",
            f"### Comparison With vs Without Flagged Proxy Locations (`eps = {DEFAULT_EPS_KM} km`, `min_samples = {DEFAULT_MIN_SAMPLES}`)",
            "",
            "| Metric | With proxy locations | Without proxy locations |",
            "|---|---:|---:|",
            f"| Input crashes | {wp['input_crashes']:,} | {wop['input_crashes']:,} |",
            f"| City-level clusters | {wp['default_cluster_count']} | {wop['default_cluster_count']} |",
            f"| Clustered crashes | {wp['default_clustered_crashes']:,} | {wop['default_clustered_crashes']:,} |",
            f"| Noise crashes | {wp['default_noise_crashes']:,} | {wop['default_noise_crashes']:,} |",
            f"| Largest cluster size | {wp['default_top_15_clusters'][0]['crashes']} ({wp['default_top_15_clusters'][0]['dominant_spatial_state']}) | {wop['default_top_15_clusters'][0]['crashes']} ({wop['default_top_15_clusters'][0]['dominant_spatial_state']}) |",
            "",
            "### Top 10 City-Level Clusters (With Proxy Locations, `eps = 15 km`, `min_samples = 10`)",
            "",
            "| Cluster | Crashes | Killed | Proxy rows | Dominant state | Most common location | Centroid (lat, lon) |",
            "|---:|---:|---:|---:|---|---|---|",
        ]
    )
    for c in wp["default_top_15_clusters"][:10]:
        lines.append(
            f"| {c['cluster_id']} | {c['crashes']} | {c['killed']} | {c['proxy_locations_in_cluster']} | {c['dominant_spatial_state']} | {c['most_common_location']} | {c['centroid_lat']}, {c['centroid_lon']} |"
        )

    lines.extend(
        [
            "",
            "### Sensitivity Grid (With Proxy Locations, 20 configs)",
            "",
            "| `eps` (km) | `min_samples` | Clusters | Clustered (%) | Noise (%) | Largest cluster (%) |",
            "|---:|---:|---:|---:|---:|---:|",
        ]
    )
    for row in wp["sensitivity_grid"]:
        lines.append(
            f"| {row['eps_km']} | {row['min_samples']} | {row['n_clusters']} | "
            f"{row['clustered_crashes']} ({row['clustered_pct']}%) | "
            f"{row['noise_crashes']} ({row['noise_pct']}%) | "
            f"{row['largest_cluster_size']} ({row['largest_cluster_pct_of_input']}%) |"
        )
    lines.append("")
    return "\n".join(lines)


def main() -> None:
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report = run_analysis(PROCESSED_DIR)

    json_path = REPORTS_DIR / "phase4_analysis_report.json"
    md_path = REPORTS_DIR / "phase4_analysis_report.md"

    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    md_path.write_text(format_markdown_report(report), encoding="utf-8")

    cs = report["clusters_summary"]
    print(
        f"Phase 4 complete: {cs['with_proxy_locations']['default_cluster_count']} city-level clusters "
        f"(with proxy) vs {cs['without_proxy_locations']['default_cluster_count']} (without proxy); "
        f"{cs['proxy_locations_in_all_rows_count']} proxy locations flagged."
    )
    print(f"Saved: {json_path.relative_to(PROJECT_ROOT)}")
    print(f"Saved: {md_path.relative_to(PROJECT_ROOT)}")


if __name__ == "__main__":
    main()
