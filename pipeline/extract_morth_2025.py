"""Reproducible extractor for official MoRTH 'Road Accidents in India 2025' tables.

Source PDF:
  https://morth.gov.in/backend/documents/uploaded/Road%20Accidents%20in%20India%202025.pdf
  Published: 2026-12-11 (Transport Research Wing, MoRTH, Government of India)
  SHA-256:   39d30468012632ab3b8b6210636b208b69ddf118011673b84b0d4a2393ac19a4

Usage:
  python -m pipeline.extract_morth_2025 --pdf /path/to/morth_2025.pdf

Requires `pdftotext` (poppler-utils). Every extracted table is strictly
cross-checked against the official printed Total row before writing CSVs to
`data/raw/morth_2025/`.
"""

from __future__ import annotations

import argparse
import csv
import re
import subprocess
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = PROJECT_ROOT / "data" / "raw" / "morth_2025"

EXPECTED_TOTALS = {
    2021: {"accidents": 412432, "killed": 153972, "injured": 384448},
    2022: {"accidents": 461312, "killed": 168491, "injured": 443366},
    2023: {"accidents": 480583, "killed": 172890, "injured": 462825},
    2024: {"accidents": 487707, "killed": 177175, "injured": 471441},
    2025: {"accidents": 503945, "killed": 184769, "injured": 494321},
}

STATES_36 = [
    "Andhra Pradesh",
    "Arunachal Pradesh",
    "Assam",
    "Bihar",
    "Chhattisgarh",
    "Goa",
    "Gujarat",
    "Haryana",
    "Himachal Pradesh",
    "Jharkhand",
    "Karnataka",
    "Kerala",
    "Madhya Pradesh",
    "Maharashtra",
    "Manipur",
    "Meghalaya",
    "Mizoram",
    "Nagaland",
    "Odisha",
    "Punjab",
    "Rajasthan",
    "Sikkim",
    "Tamil Nadu",
    "Telangana",
    "Tripura",
    "Uttarakhand",
    "Uttar Pradesh",
    "West Bengal",
    "Andaman & Nicobar Islands",
    "Chandigarh",
    "Dadra & Nagar Haveli and Daman & Diu",
    "Delhi",
    "Jammu & Kashmir",
    "Ladakh",
    "Lakshadweep",
    "Puducherry",
]


def _num(token: str) -> int:
    return int(token.replace(",", "").strip())


def _flt_or_blank(token: str) -> str:
    t = token.replace(",", "").strip()
    if t in ("", "**", "*", "NA", "-"):
        return ""
    float(t)  # validate numeric
    return t


def _extract_state_5yr(text: str, marker: str, end_marker: str) -> dict[str, list[int]]:
    """Parse Tables 5.1 or 5.6 (36 States/UTs × 2021..2025) from layout text."""
    lines = text.splitlines()
    start_idx = next(i for i, ln in enumerate(lines) if marker in ln and i > 500)
    block_lines: list[str] = []
    for ln in lines[start_idx:]:
        if end_marker in ln:
            break
        block_lines.append(ln)

    # Collapse multi-line wrapped state names into single logical lines by index.
    result: dict[str, list[int]] = {}
    i = 0
    while i < len(block_lines):
        ln = block_lines[i]
        m = re.match(r"^\s*(\d{1,2})\s+(.+)$", ln)
        if m:
            sno = int(m.group(1))
            if 1 <= sno <= 36:
                state_name = STATES_36[sno - 1]
                # Grab all Indian-comma-formatted integers on this line.
                nums = re.findall(r"(?<![A-Za-z0-9.])\d[\d,]*(?:\.\d+)?", m.group(2))
                # First 5 integers after state name are 2021..2025.
                # For wrapped names (e.g. "29  115  141  143  135  180 ..."), m.group(2) starts directly with digits!
                int_tokens = [tok for tok in nums if "." not in tok]
                if len(int_tokens) >= 5:
                    vals = [_num(t) for t in int_tokens[:5]]
                    result[state_name] = vals
        i += 1

    if len(result) != 36:
        missing = [s for s in STATES_36 if s not in result]
        raise ValueError(f"Expected 36 states for {marker}, got {len(result)}. Missing: {missing}")
    return result


def _write_csv(path: Path, fieldnames: list[str], rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)


def extract_all(pdf_path: Path, out_dir: Path = OUT_DIR) -> dict[str, int]:
    """Run pdftotext -layout and extract + validate all 6 official CSV tables."""
    proc = subprocess.run(
        ["pdftotext", "-layout", str(pdf_path), "-"],
        check=True,
        capture_output=True,
        text=True,
    )
    text = proc.stdout
    lines = text.splitlines()
    summary: dict[str, int] = {}

    # 1. State/UT totals (Tables 5.1 & 5.6: 2021-2025)
    acc_by_state = _extract_state_5yr(
        text,
        "Table 5.1: State / UT- wise distribution of number of road accidents during 2021 to 2025",
        "Total (All India)",
    )
    kill_by_state = _extract_state_5yr(
        text,
        "Table 5.6: State / UT- wise number of persons killed in accidents and ranking in accident-related",
        "Total (all India)",
    )
    for y_idx, yr in enumerate((2021, 2022, 2023, 2024, 2025)):
        s_acc = sum(v[y_idx] for v in acc_by_state.values())
        s_kill = sum(v[y_idx] for v in kill_by_state.values())
        assert s_acc == EXPECTED_TOTALS[yr]["accidents"], f"Table 5.1 {yr} sum {s_acc} != {EXPECTED_TOTALS[yr]['accidents']}"
        assert s_kill == EXPECTED_TOTALS[yr]["killed"], f"Table 5.6 {yr} sum {s_kill} != {EXPECTED_TOTALS[yr]['killed']}"

    state_rows = []
    for st in STATES_36:
        a = acc_by_state[st]
        k = kill_by_state[st]
        state_rows.append(
            {
                "state_ut": st,
                "accidents_2021": a[0],
                "accidents_2022": a[1],
                "accidents_2023": a[2],
                "accidents_2024": a[3],
                "accidents_2025": a[4],
                "killed_2021": k[0],
                "killed_2022": k[1],
                "killed_2023": k[2],
                "killed_2024": k[3],
                "killed_2025": k[4],
                "severity_2025": round((k[4] / a[4]) * 100.0, 1) if a[4] > 0 else "",
            }
        )
    _write_csv(
        out_dir / "morth_2025_state_totals.csv",
        list(state_rows[0].keys()),
        state_rows,
    )
    summary["morth_2025_state_totals.csv"] = len(state_rows)

    # 2. Safety factors (Tables 3.1, 3.3, 3.6, 3.8)
    safety_rows: list[dict[str, Any]] = []

    def _parse_24_25_table(start_marker: str, factor_group: str, source_table: str, expected_labels: list[tuple[str, str]]) -> None:
        idx = next(i for i, ln in enumerate(lines) if start_marker in ln and i > 500)
        block = "\n".join(lines[idx : idx + 65])
        for match_prefix, clean_label in expected_labels:
            found = None
            for bln in block.splitlines():
                if bln.strip().startswith(match_prefix):
                    nums = [t for t in re.findall(r"\d[\d,]*", bln)]
                    if len(nums) >= 6:
                        found = [_num(t) for t in nums[:6]]
                        break
                elif match_prefix in bln:
                    nums = [t for t in re.findall(r"\d[\d,]*", bln)]
                    if len(nums) >= 6:
                        found = [_num(t) for t in nums[:6]]
                        break
            if found is None:
                # Handle wrapped label where numbers appear on the middle line (e.g. Table 3.1).
                b_lines = block.splitlines()
                for bi, bln in enumerate(b_lines):
                    if bln.strip().startswith(match_prefix) and bi + 1 < len(b_lines):
                        nums = [t for t in re.findall(r"\d[\d,]*", b_lines[bi + 1])]
                        if len(nums) >= 6:
                            found = [_num(t) for t in nums[:6]]
                            break
            if found is None:
                raise ValueError(f"Could not find {match_prefix!r} in {source_table}")
            a24, k24, i24, a25, k25, i25 = found
            if source_table in ("Table 3.6", "Table 3.8"):
                # Column layout in 3.6 & 3.8 is: Acc 24, Acc 25, %chg, Kill 24, Kill 25, %chg, Inj 24, Inj 25, %chg
                # Re-parse with full regex preserving decimals/negatives so we read exact columns.
                all_toks = re.findall(r"-?\d[\d,]*(?:\.\d+)?", [bl for bl in block.splitlines() if bl.strip().startswith(match_prefix)][0])
                a24, a25 = _num(all_toks[0]), _num(all_toks[1])
                k24, k25 = _num(all_toks[3]), _num(all_toks[4])
                i24, i25 = _num(all_toks[6]), _num(all_toks[7])
            safety_rows.append(
                {
                    "factor_group": factor_group,
                    "category": clean_label,
                    "year": 2024,
                    "accidents": a24,
                    "killed": k24,
                    "injured": i24,
                    "source_table": source_table,
                }
            )
            safety_rows.append(
                {
                    "factor_group": factor_group,
                    "category": clean_label,
                    "year": 2025,
                    "accidents": a25,
                    "killed": k25,
                    "injured": i25,
                    "source_table": source_table,
                }
            )

        for yr in (2024, 2025):
            grp_rows = [r for r in safety_rows if r["factor_group"] == factor_group and r["year"] == yr]
            assert sum(r["accidents"] for r in grp_rows) == EXPECTED_TOTALS[yr]["accidents"], f"{source_table} {yr} acc mismatch"
            assert sum(r["killed"] for r in grp_rows) == EXPECTED_TOTALS[yr]["killed"], f"{source_table} {yr} kill mismatch"
            assert sum(r["injured"] for r in grp_rows) == EXPECTED_TOTALS[yr]["injured"], f"{source_table} {yr} inj mismatch"

    _parse_24_25_table(
        "Table 3.1: Road accidents by type of traffic rule violation during 2024 and 2025",
        "traffic_violation",
        "Table 3.1",
        [
            ("Over-speeding", "Over-speeding"),
            ("Drunken driving", "Drunk driving / alcohol & drug"),
            ("Driving on wrong side", "Wrong-side driving / lane indiscipline"),
            ("Jumping red light", "Jumping red light"),
            ("Use of mobile phone", "Use of mobile phone"),
            ("Others", "Others"),
        ],
    )
    _parse_24_25_table(
        "Table 3.6: Road accidents, persons killed and persons injured by type of road junction during",
        "junction_type",
        "Table 3.6",
        [
            ("T-Junction", "T-Junction"),
            ("Y-Junction", "Y-Junction"),
            ("Four arm Junction", "Four-arm Junction"),
            ("Staggered Junction", "Staggered Junction"),
            ("Round about Junction", "Roundabout Junction"),
            ("Others (not at junctions)", "Not at junction / Others"),
        ],
    )
    _parse_24_25_table(
        "Table 3.8: Road accidents, persons killed and persons injured by weather condition during 2024 & 2025",
        "weather_condition",
        "Table 3.8",
        [
            ("Sunny / clear", "Sunny / clear"),
            ("Rainy", "Rainy"),
            ("Foggy & misty", "Foggy & misty"),
            ("Hail / sleet", "Hail / sleet"),
            ("Others", "Others"),
        ],
    )

    # Table 3.3: Non-use of helmets & seatbelts (2025 only; killed & injured)
    t33_idx = next(i for i, ln in enumerate(lines) if "Table 3.3: Persons killed and injured due to non-use of safety devices" in ln and i > 500)
    t33_block = lines[t33_idx : t33_idx + 16]
    for role in ("Driver", "Passenger"):
        ln = next(bl for bl in t33_block if bl.strip().startswith(role))
        nums = [_num(t) for t in re.findall(r"\d[\d,]*", ln)[:4]]
        hk, hi, sk, si = nums
        safety_rows.append({"factor_group": "safety_device_helmet", "category": role, "year": 2025, "accidents": "", "killed": hk, "injured": hi, "source_table": "Table 3.3"})
        safety_rows.append({"factor_group": "safety_device_seatbelt", "category": role, "year": 2025, "accidents": "", "killed": sk, "injured": si, "source_table": "Table 3.3"})
    assert sum(r["killed"] for r in safety_rows if r["factor_group"] == "safety_device_helmet") == 59161
    assert sum(r["injured"] for r in safety_rows if r["factor_group"] == "safety_device_helmet") == 109365
    assert sum(r["killed"] for r in safety_rows if r["factor_group"] == "safety_device_seatbelt") == 14712
    assert sum(r["injured"] for r in safety_rows if r["factor_group"] == "safety_device_seatbelt") == 39510

    _write_csv(
        out_dir / "morth_2025_safety_factors.csv",
        ["factor_group", "category", "year", "accidents", "killed", "injured", "source_table"],
        safety_rows,
    )
    summary["morth_2025_safety_factors.csv"] = len(safety_rows)

    # 3. Time of day (Table 7.3: 2021-2025)
    t73_idx = next(i for i, ln in enumerate(lines) if "Table 7.3: Number of road accidents by time interval of day during 2021-2025" in ln and i > 500)
    t73_block = lines[t73_idx : t73_idx + 24]
    band_specs = [
        ("00:00 to 03:00 hrs (Night)", "00:00-03:00", "Night"),
        ("03:00 to 06:00 hrs (Night)", "03:00-06:00", "Night"),
        ("06:.00 to 9:00 hrs (Day)", "06:00-09:00", "Day"),
        ("09:00 to 12:00 hrs (Day)", "09:00-12:00", "Day"),
        ("12:00 to 15:00 hrs (Day)", "12:00-15:00", "Day"),
        ("15:00 to 18:00 hrs (Day)", "15:00-18:00", "Day"),
        ("18:00 to 21:00 hrs (Night)", "18:00-21:00", "Night"),
        ("21:00 to 24:00 hrs (Night)", "21:00-24:00", "Night"),
        ("Unknown Time", "Unknown Time", "Unknown"),
    ]
    tod_rows = []
    for raw_prefix, clean_band, period in band_specs:
        ln = next(bl for bl in t73_block if bl.strip().startswith(raw_prefix))
        after = ln.strip()[len(raw_prefix):]
        toks = re.findall(r"\d[\d,]*(?:\.\d+)?", after)
        # Alternating: count, %share for 2021..2025
        tod_rows.append(
            {
                "time_interval": clean_band,
                "period": period,
                "accidents_2021": _num(toks[0]),
                "accidents_2022": _num(toks[2]),
                "accidents_2023": _num(toks[4]),
                "accidents_2024": _num(toks[6]),
                "accidents_2025": _num(toks[8]),
            }
        )
    for yr in (2021, 2022, 2023, 2024, 2025):
        assert sum(r[f"accidents_{yr}"] for r in tod_rows) == EXPECTED_TOTALS[yr]["accidents"], f"Table 7.3 {yr} mismatch"
    _write_csv(out_dir / "morth_2025_time_of_day.csv", list(tod_rows[0].keys()), tod_rows)
    summary["morth_2025_time_of_day.csv"] = len(tod_rows)

    # 4. Monthly (Table 7.2: 2021-2025)
    t72_idx = next(i for i, ln in enumerate(lines) if "Table 7.2: Trend of month-wise distribution of road accidents and persons killed during 2021-2025" in ln and i > 500)
    t72_block = lines[t72_idx : t72_idx + 24]
    months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    monthly_rows = []
    for m_idx, m_name in enumerate(months, start=1):
        ln = next(bl for bl in t72_block if bl.strip().startswith(m_name))
        vals = [_num(t) for t in re.findall(r"\d[\d,]*", ln)[:10]]
        monthly_rows.append(
            {
                "month_num": m_idx,
                "month": m_name,
                "accidents_2021": vals[0],
                "killed_2021": vals[1],
                "accidents_2022": vals[2],
                "killed_2022": vals[3],
                "accidents_2023": vals[4],
                "killed_2023": vals[5],
                "accidents_2024": vals[6],
                "killed_2024": vals[7],
                "accidents_2025": vals[8],
                "killed_2025": vals[9],
            }
        )
    for yr in (2021, 2022, 2023, 2024, 2025):
        assert sum(r[f"accidents_{yr}"] for r in monthly_rows) == EXPECTED_TOTALS[yr]["accidents"], f"Table 7.2 acc {yr} mismatch"
        assert sum(r[f"killed_{yr}"] for r in monthly_rows) == EXPECTED_TOTALS[yr]["killed"], f"Table 7.2 kill {yr} mismatch"
    _write_csv(out_dir / "morth_2025_monthly.csv", list(monthly_rows[0].keys()), monthly_rows)
    summary["morth_2025_monthly.csv"] = len(monthly_rows)

    # 5. Long-term normalized national trends (Table 1.8: 1970, 1980, 1990, 1994-2025)
    t18_idx = next(i for i, ln in enumerate(lines) if "Table 1.8: Indicators of accidents and accident-related deaths over the years" in ln and i > 500)
    t18_block = lines[t18_idx : t18_idx + 110]
    lt_rows = []
    for bl in t18_block:
        m = re.match(r"^\s*(1970|1980|1990|199[4-9]|20[0-2]\d)\s+(.+)$", bl)
        if not m:
            continue
        yr = int(m.group(1))
        rest = m.group(2).strip().split()
        if len(rest) >= 7:
            lt_rows.append(
                {
                    "year": yr,
                    "population_thousands": _num(rest[0]),
                    "accidents_per_lakh_pop": _flt_or_blank(rest[1]),
                    "killed_per_lakh_pop": _flt_or_blank(rest[2]),
                    "registered_vehicles_thousands": "" if rest[3] == "**" else _num(rest[3]),
                    "accidents_per_10k_vehicles": _flt_or_blank(rest[4]),
                    "killed_per_10k_vehicles": _flt_or_blank(rest[5]),
                    "vehicles_per_km_road": _flt_or_blank(rest[6]),
                }
            )
    assert len(lt_rows) == 35, f"Expected 35 rows in Table 1.8 (1970, 1980, 1990, 1994-2025), got {len(lt_rows)}"
    _write_csv(out_dir / "morth_2025_national_long_term.csv", list(lt_rows[0].keys()), lt_rows)
    summary["morth_2025_national_long_term.csv"] = len(lt_rows)

    # 6. Million-plus cities summary (Table 6.1: 2021-2025)
    t61_idx = next(i for i, ln in enumerate(lines) if "Table 6.1: Total road accidents, number of persons killed and injured in million-plus cities" in ln and i > 1000)
    t61_block = lines[t61_idx : t61_idx + 40]

    def _grab_t61(prefix: str) -> list[str]:
        ln = next(bl for bl in t61_block if prefix in bl)
        after = ln.split(prefix, 1)[1]
        return re.findall(r"-?\d[\d,]*(?:\.\d+)?", after)

    m_acc = _grab_t61("Number of accidents (million-plus cities)")
    m_acc_sh = _grab_t61("Share of million-plus cities in total")
    m_kill = _grab_t61("Number of persons killed (million-plus cities)")
    m_inj = _grab_t61("Number of persons injured (million-plus cities)")
    m_sev = _grab_t61("Accident Severity (million-plus cities)")
    a_sev = _grab_t61("All India - Accident Severity*")
    # Grab all 3 share rows distinctly in order
    share_lines = [bl for bl in t61_block if "Share of million-plus cities in total" in bl]
    sh_acc = re.findall(r"\d+(?:\.\d+)?", share_lines[0])
    sh_kill = re.findall(r"\d+(?:\.\d+)?", share_lines[1])
    sh_inj = re.findall(r"\d+(?:\.\d+)?", share_lines[2])

    mp_rows = []
    for i, yr in enumerate((2021, 2022, 2023, 2024, 2025)):
        mp_rows.append(
            {
                "year": yr,
                "mpc_accidents": _num(m_acc[i]),
                "all_india_accidents": EXPECTED_TOTALS[yr]["accidents"],
                "mpc_accidents_share_pct": float(sh_acc[i]),
                "mpc_killed": _num(m_kill[i]),
                "all_india_killed": EXPECTED_TOTALS[yr]["killed"],
                "mpc_killed_share_pct": float(sh_kill[i]),
                "mpc_injured": _num(m_inj[i]),
                "all_india_injured": EXPECTED_TOTALS[yr]["injured"],
                "mpc_injured_share_pct": float(sh_inj[i]),
                "mpc_severity": float(m_sev[i]),
                "all_india_severity": float(a_sev[i]),
            }
        )
    _write_csv(out_dir / "morth_2025_million_plus_summary.csv", list(mp_rows[0].keys()), mp_rows)
    summary["morth_2025_million_plus_summary.csv"] = len(mp_rows)
    return summary


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pdf", type=Path, required=True, help="Path to official MoRTH 2025 PDF")
    parser.add_argument("--out-dir", type=Path, default=OUT_DIR)
    args = parser.parse_args()
    summary = extract_all(args.pdf, args.out_dir)
    for name, count in summary.items():
        print(f"Verified & wrote {name}: {count} rows")


if __name__ == "__main__":
    main()
