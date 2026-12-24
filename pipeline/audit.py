"""Phase 1 Data Audit Script.

Audits files inside data/raw/ against Section 7 of PROJECT_SPEC_(1).md.
Follows project rules:
- Never invents data, column names, or coordinates.
- Reports missing files/parameters as "not available".
- Does not modify raw files and does not load excluded files for analysis.
- Keeps datasets strictly separate.

Usage:
    python -m pipeline.audit
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = PROJECT_ROOT / "data" / "raw"
REPORTS_DIR = PROJECT_ROOT / "reports"

# Approximate geographic bounding box for India (used only for sanity checking).
INDIA_LAT_MIN, INDIA_LAT_MAX = 6.5, 37.6
INDIA_LON_MIN, INDIA_LON_MAX = 68.0, 97.5

EXPECTED_FILES: list[dict[str, str]] = [
    {
        "filename": "News Crashes.xlsx",
        "group": "A - Primary",
        "role": "Primary fatal crash dataset (Times of India reports)",
    },
    {
        "filename": "Data Dictionary.xlsx",
        "group": "A - Primary",
        "role": "Data dictionary describing News Crashes.xlsx",
    },
    {
        "filename": "RA2019_A2.csv",
        "group": "B - Supporting",
        "role": "State accidents and rates, 2016-2019 (choropleth, rankings)",
    },
    {
        "filename": "Road_Accidents_India.xls",
        "group": "B - Supporting",
        "role": "National totals, 1970-2017 (long-term trend)",
    },
    {
        "filename": "only_road_accidents_data3.csv",
        "group": "B - Supporting",
        "role": "State x year x 3-hour band, 2001-2014 (time of day)",
    },
    {
        "filename": "only_road_accidents_data_month2.csv",
        "group": "B - Supporting",
        "role": "State x year x month, 2001-2014 (seasonality, STL)",
    },
    {
        "filename": "indian_roads_dataset.csv",
        "group": "C - Optional Demo Only",
        "role": "Synthetic-looking demo dataset (do not mix with real findings)",
    },
    {
        "filename": "accident_prediction_india.csv",
        "group": "D - Excluded",
        "role": "EXCLUDED due to inconsistent severity labels vs fatality counts",
    },
]

PARAMETER_AVAILABILITY: list[dict[str, str]] = [
    {"parameter": "Accident ID", "status": "S. No. (in primary file)"},
    {"parameter": "Date", "status": "Available"},
    {"parameter": "Time of day", "status": "Not available (use 2001-2014 state-level bands)"},
    {"parameter": "Location, coordinates", "status": "Available (precision not verified)"},
    {"parameter": "Road type", "status": "Available (NH / SH / OR)"},
    {"parameter": "Junction type", "status": "Not available"},
    {"parameter": "Lighting", "status": "Not available"},
    {"parameter": "Weather", "status": "Not recorded (optional daily estimate via Open-Meteo)"},
    {"parameter": "Vehicle category", "status": "Available"},
    {"parameter": "Severity class", "status": "Not available (every crash is fatal)"},
    {"parameter": "Casualties", "status": "Available (Killed, Injured)"},
    {"parameter": "Day type", "status": "Derive weekday/weekend; holidays need cited list"},
    {"parameter": "Hotspot count", "status": "To be computed in Phase 4 (DBSCAN)"},
]


def _parse_latlong_pair(value: Any) -> tuple[float, float] | None:
    """Parse a single 'lat, lon' string into floats, or return None if invalid."""
    if pd.isna(value):
        return None
    text = str(value).strip()
    parts = [p.strip() for p in text.split(",")]
    if len(parts) != 2:
        return None
    try:
        return float(parts[0]), float(parts[1])
    except ValueError:
        return None


def _audit_primary_crashes(path: Path) -> dict[str, Any]:
    """Run Section 7A checks on News Crashes.xlsx."""
    excel = pd.ExcelFile(path)
    df = pd.read_excel(path, sheet_name=excel.sheet_names[0])
    raw_cols = [str(c) for c in df.columns]
    cols_with_spaces = [c for c in raw_cols if c != c.strip()]

    # Work on a copy with stripped column names for inspection only.
    df_stripped = df.copy()
    df_stripped.columns = [str(c).strip() for c in df_stripped.columns]

    missing_by_col = {
        str(col): int(df_stripped[col].isna().sum()) for col in df_stripped.columns
    }

    checks: dict[str, Any] = {
        "sheet_names": excel.sheet_names,
        "rows": int(len(df_stripped)),
        "columns_count": int(len(raw_cols)),
        "raw_columns": raw_cols,
        "columns_with_stray_spaces": cols_with_spaces,
        "missing_values_by_column": missing_by_col,
    }

    # LatLong parsing & India bounding box check
    if "LatLong" in df_stripped.columns:
        parsed = df_stripped["LatLong"].apply(_parse_latlong_pair)
        valid_pairs = [p for p in parsed if p is not None]
        in_india = [
            p
            for p in valid_pairs
            if INDIA_LAT_MIN <= p[0] <= INDIA_LAT_MAX
            and INDIA_LON_MIN <= p[1] <= INDIA_LON_MAX
        ]
        checks["latlong"] = {
            "total_rows": int(len(df_stripped)),
            "parsed_count": len(valid_pairs),
            "unparseable_count": int(len(df_stripped) - len(valid_pairs)),
            "within_india_bbox": len(in_india),
            "outside_india_bbox": len(valid_pairs) - len(in_india),
            "note": "Coordinate precision is not verified.",
        }
    else:
        checks["latlong"] = "not available"

    # Crash Date vs Month / Crash Day checks + 2021 flag
    if "Crash Date" in df_stripped.columns:
        dates = pd.to_datetime(df_stripped["Crash Date"], errors="coerce")
        valid_dates = dates.dropna()
        year_counts = {
            str(int(k)): int(v)
            for k, v in valid_dates.dt.year.value_counts().sort_index().items()
        }
        date_info: dict[str, Any] = {
            "parsed_count": int(len(valid_dates)),
            "unparseable_count": int(dates.isna().sum()),
            "min_date": str(valid_dates.min().date()) if not valid_dates.empty else None,
            "max_date": str(valid_dates.max().date()) if not valid_dates.empty else None,
            "year_counts": year_counts,
            "crashes_in_2021": int((valid_dates.dt.year == 2021).sum()),
        }

        if "Month" in df_stripped.columns:
            derived_month = dates.dt.strftime("%B").str.lower()
            raw_month = df_stripped["Month"].astype("string").str.strip().str.lower()
            both_present = derived_month.notna() & raw_month.notna()
            # Match full month name or 3-letter prefix (e.g., "Jan" vs "January")
            matches = (derived_month == raw_month) | (
                derived_month.str[:3] == raw_month.str[:3]
            )
            date_info["month_mismatch_count"] = int((both_present & ~matches).sum())

        if "Crash Day" in df_stripped.columns:
            derived_day = dates.dt.strftime("%A").str.lower()
            raw_day = df_stripped["Crash Day"].astype("string").str.strip().str.lower()
            both_present = derived_day.notna() & raw_day.notna()
            matches = (derived_day == raw_day) | (derived_day.str[:3] == raw_day.str[:3])
            date_info["weekday_mismatch_count"] = int((both_present & ~matches).sum())

        checks["crash_date"] = date_info
    else:
        checks["crash_date"] = "not available"

    # Possible duplicates: same Crash Date, State, Location, Killed
    dup_cols = [c for c in ["Crash Date", "State", "Location", "Killed"] if c in df_stripped.columns]
    if len(dup_cols) == 4:
        dup_mask = df_stripped.duplicated(subset=dup_cols, keep=False)
        checks["possible_duplicates"] = {
            "key_columns": dup_cols,
            "rows_in_duplicate_groups": int(dup_mask.sum()),
            "duplicate_group_count": int(
                df_stripped[dup_mask].groupby(dup_cols, dropna=False).ngroups
            )
            if dup_mask.any()
            else 0,
        }
    else:
        checks["possible_duplicates"] = "not available"

    # Unique State values (to spot spelling variants)
    if "State" in df_stripped.columns:
        raw_states = sorted(
            {str(s).strip() for s in df_stripped["State"].dropna().unique()}
        )
        checks["states"] = {
            "unique_trimmed_count": len(raw_states),
            "values": raw_states,
        }
    else:
        checks["states"] = "not available"

    # Age missing and multi-value check
    if "Age" in df_stripped.columns:
        age_series = df_stripped["Age"]
        missing_age = int(age_series.isna().sum())
        multi_value = int(
            age_series.dropna()
            .astype(str)
            .apply(lambda s: len(re.findall(r"\d+", s)) > 1)
            .sum()
        )
        checks["age"] = {
            "missing_count": missing_age,
            "multi_value_rows": multi_value,
        }
    else:
        checks["age"] = "not available"

    # Killed check (confirm fatal-only expectation)
    if "Killed" in df_stripped.columns:
        killed_num = pd.to_numeric(df_stripped["Killed"], errors="coerce")
        checks["killed"] = {
            "non_numeric_count": int(killed_num.isna().sum() - df_stripped["Killed"].isna().sum()),
            "min": float(killed_num.min()) if killed_num.notna().any() else None,
            "max": float(killed_num.max()) if killed_num.notna().any() else None,
            "zero_killed_rows": int((killed_num == 0).sum()),
            "total_killed": int(killed_num.sum()) if killed_num.notna().any() else None,
        }
    else:
        checks["killed"] = "not available"

    # Road Type value counts
    if "Road Type" in df_stripped.columns:
        rt_counts = (
            df_stripped["Road Type"]
            .astype("string")
            .str.strip()
            .fillna("(missing)")
            .value_counts()
        )
        checks["road_type_counts"] = {str(k): int(v) for k, v in rt_counts.items()}

    return checks


def _audit_data_dictionary(path: Path) -> dict[str, Any]:
    """Inspect sheet names and dimensions of Data Dictionary.xlsx."""
    excel = pd.ExcelFile(path)
    sheets = {}
    for name in excel.sheet_names:
        df = pd.read_excel(path, sheet_name=name)
        sheets[name] = {
            "rows": int(len(df)),
            "columns": [str(c) for c in df.columns],
        }
    return {"sheet_names": excel.sheet_names, "sheets": sheets}


def _audit_tabular_supporting(filename: str, path: Path) -> dict[str, Any]:
    """Inspect a supporting CSV or XLS file without modifying or merging it."""
    if path.suffix.lower() == ".csv":
        df = pd.read_csv(path)
        sheet_names = None
    else:
        excel = pd.ExcelFile(path)
        sheet_names = excel.sheet_names
        df = pd.read_excel(path, sheet_name=sheet_names[0])

    raw_cols = [str(c) for c in df.columns]
    cols_with_spaces = [c for c in raw_cols if c != c.strip()]
    missing_by_col = {str(col): int(df[col].isna().sum()) for col in df.columns}

    info: dict[str, Any] = {
        "rows": int(len(df)),
        "columns_count": int(len(raw_cols)),
        "columns": raw_cols,
        "columns_with_stray_spaces": cols_with_spaces,
        "missing_values_by_column": missing_by_col,
    }
    if sheet_names is not None:
        info["sheet_names"] = sheet_names

    # Detect Total rows in RA2019_A2.csv
    if filename == "RA2019_A2.csv" and len(df.columns) > 0:
        first_col = df.columns[0]
        total_rows = int(
            df[first_col].astype("string").str.strip().str.lower().eq("total").sum()
        )
        info["total_row_count"] = total_rows

    # Check Telangana presence in 2001-2014 state files
    if filename in ("only_road_accidents_data3.csv", "only_road_accidents_data_month2.csv"):
        state_cols = [c for c in df.columns if "state" in str(c).lower()]
        if state_cols:
            state_vals = (
                df[state_cols[0]].astype("string").str.strip().str.lower().unique()
            )
            info["has_telangana"] = any("telangana" in str(s) for s in state_vals if pd.notna(s))
        else:
            info["has_telangana"] = "not available"

    return info


def run_audit(raw_dir: Path = RAW_DIR) -> dict[str, Any]:
    """Run the full Phase 1 audit against Section 7 and return a structured dict."""
    results: list[dict[str, Any]] = []
    present_files = (
        sorted(
            p.name for p in raw_dir.iterdir() if p.is_file() and p.name != ".gitkeep"
        )
        if raw_dir.exists()
        else []
    )
    expected_names = {entry["filename"] for entry in EXPECTED_FILES}
    unexpected_files = [name for name in present_files if name not in expected_names]

    for spec in EXPECTED_FILES:
        filename = spec["filename"]
        path = raw_dir / filename
        entry: dict[str, Any] = {
            **spec,
            "present": path.is_file(),
            "status": "not available" if not path.is_file() else "found",
            "details": None,
        }

        if path.is_file():
            try:
                if filename == "accident_prediction_india.csv":
                    # Rule from Section 7D: do not use this file for analysis.
                    entry["status"] = "excluded (present — do not use)"
                    entry["details"] = {
                        "note": (
                            "File is present in data/raw/ but intentionally NOT loaded "
                            "because severity labels contradict fatality counts (Section 7D)."
                        )
                    }
                elif filename == "indian_roads_dataset.csv":
                    entry["status"] = "optional demo only (requires guide approval)"
                    df_demo = pd.read_csv(path, nrows=0)
                    entry["details"] = {
                        "columns": [str(c) for c in df_demo.columns],
                        "note": (
                            "Appears synthetic. Do not merge with real datasets; "
                            "only use on a separate demo page if approved."
                        ),
                    }
                elif filename == "News Crashes.xlsx":
                    entry["details"] = _audit_primary_crashes(path)
                elif filename == "Data Dictionary.xlsx":
                    entry["details"] = _audit_data_dictionary(path)
                else:
                    entry["details"] = _audit_tabular_supporting(filename, path)
            except Exception as exc:  # Keep audit resilient and transparent
                entry["status"] = f"error reading file: {exc}"

        results.append(entry)

    found_count = sum(1 for r in results if r["present"])
    return {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "raw_data_dir": str(raw_dir.relative_to(PROJECT_ROOT))
        if raw_dir.is_relative_to(PROJECT_ROOT)
        else str(raw_dir),
        "expected_files_count": len(EXPECTED_FILES),
        "found_files_count": found_count,
        "missing_files_count": len(EXPECTED_FILES) - found_count,
        "unexpected_files": unexpected_files,
        "files": results,
        "parameter_availability_spec": PARAMETER_AVAILABILITY,
    }


def format_markdown_report(report: dict[str, Any]) -> str:
    """Format the audit dictionary as a clear, student-readable Markdown report."""
    lines = [
        "# Phase 1 Data Audit Report",
        "",
        f"- **Generated (UTC):** {report['generated_at_utc']}",
        f"- **Scanned folder:** `{report['raw_data_dir']}/`",
        f"- **Expected files found:** {report['found_files_count']} / {report['expected_files_count']}",
        f"- **Missing files (not available):** {report['missing_files_count']}",
        "",
        "## 1. File Inventory (Section 7)",
        "",
        "| Group | Filename | Status | Role |",
        "|---|---|---|---|",
    ]

    for item in report["files"]:
        status_label = "Not available (missing)" if not item["present"] else item["status"]
        lines.append(
            f"| {item['group']} | `{item['filename']}` | {status_label} | {item['role']} |"
        )

    if report["unexpected_files"]:
        lines.extend(
            [
                "",
                "### Unexpected files in `data/raw/`",
                "",
                *[f"- `{name}`" for name in report["unexpected_files"]],
            ]
        )

    lines.extend(["", "## 2. Detailed Checks", ""])

    if report["found_files_count"] == 0:
        lines.extend(
            [
                "No expected dataset files are currently present in `data/raw/`.",
                "",
                "Following project rules, no data, column names, coordinates, or sample figures were invented.",
                "To run the full audit checks, copy the Section 7 files into `data/raw/` and re-run:",
                "",
                "```bash",
                "source .venv/bin/activate",
                "python -m pipeline.audit",
                "```",
            ]
        )
    else:
        for item in report["files"]:
            if not item["present"]:
                continue
            lines.append(f"### `{item['filename']}` ({item['group']})")
            lines.append("")
            lines.append("```json")
            lines.append(json.dumps(item["details"], indent=2))
            lines.append("```")
            lines.append("")

    lines.extend(
        [
            "",
            "## 3. Parameter Availability in Primary Data (Section 8)",
            "",
            "| Parameter | Status |",
            "|---|---|",
        ]
    )
    for param in report["parameter_availability_spec"]:
        lines.append(f"| {param['parameter']} | {param['status']} |")

    lines.extend(
        [
            "",
            "## 4. Reminders & Known Limitations",
            "",
            "- Never merge rows from different datasets into a single trend.",
            "- The 2001–2014 state files (`only_road_accidents_data3.csv`, `only_road_accidents_data_month2.csv`) have lower totals than the national file in some years and have no separate Telangana; keep them separate.",
            "- Primary file (`News Crashes.xlsx`) contains **fatal crashes only** and is shaped by media coverage.",
            "- `accident_prediction_india.csv` is **excluded** and must not be used.",
            "- Describe associations, never causes.",
            "",
        ]
    )
    return "\n".join(lines)


def main() -> None:
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report = run_audit(RAW_DIR)

    json_path = REPORTS_DIR / "phase1_audit.json"
    md_path = REPORTS_DIR / "phase1_audit.md"

    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    md_path.write_text(format_markdown_report(report), encoding="utf-8")

    print(
        f"Phase 1 audit complete: {report['found_files_count']}/{report['expected_files_count']} "
        f"expected files found in {report['raw_data_dir']}/."
    )
    print(f"Saved: {json_path.relative_to(PROJECT_ROOT)}")
    print(f"Saved: {md_path.relative_to(PROJECT_ROOT)}")


if __name__ == "__main__":
    main()
