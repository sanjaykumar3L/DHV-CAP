# Phase 2 Cleaning & Quality Report (Before / After)

- **Generated (UTC):** 2026-12-26T17:43:55.681881+00:00
- **`data/raw/` untouched (SHA-256 verified):** `True`
- **Optional demo:** indian_roads_dataset.csv (skipped by user decision)
- **Excluded:** accident_prediction_india.csv (excluded per Section 7D)

## 1. Primary Dataset — `News Crashes.xlsx` → `news_crashes_clean.parquet`

| Check | Before | After |
|---|---|---|
| Rows | 2898 | 2898 (0 dropped; flags added) |
| Columns | 17 | 42 (derived + audit flags) |
| Column headers with stray spaces | 2 (`Month , Article Date `) | 0 |
| Cells trimmed (`Crash Type`, `Million Plus City`) | {'Location': 126, 'Million Plus City': 1, 'Crash Type': 642} | 0 |
| Unique states | 30 | 29 (`Chhatisgarh`→`Chhattisgarh`, `Jammu`→`Jammu and Kashmir`) |
| Month mismatch vs `Crash Date` | 164 | Derived from `Crash Date` (`orig_month` kept) |
| Weekday mismatch vs `Crash Date` | 2 | Derived from `Crash Date` (`orig_crash_day` kept) |
| `LatLong` split & India bbox check | Single text field | 2898 parsed, 2898 in India bbox |
| 2021-dated crashes | Unflagged | 10 flagged (`is_2021_crash=True`) & kept |
| Possible duplicate groups | Unflagged | 11 groups / 22 rows flagged & kept |
| Missing `Age` / `Gender` | 728 / 263 | Retained as missing (0 values filled) |
| Multi-value `Age` rows | 903 | Flagged (`age_is_multi_value=True`), raw kept |

### Impact of Possible Duplicates on Main Totals

Rule: *Keep earliest article_date (tie-break: lowest s_no) within each (crash_date, state, location, killed) group.*

| Metric | With duplicates (all rows) | Without extra duplicates | Difference |
|---|---|---|---|
| Crashes | 2,898 | 2,887 | -11 |
| Total killed | 6,584 | 6,551 | -33 |
| Total injured | 7,812 | 7,731 | -81 |

Phase 3 coordinate-distance cross-reference: two exact-key possible duplicate groups have > 25 km separation (`Group 3`, `Kotmi`, `s_no=[1282, 1287]`: `150.17 km`; `Group 7`, `Malad`, `s_no=[1938, 1945]`: `210.92 km`). Retained as flagged possible duplicates (not confirmed duplicates); flags and rows are unchanged.

**By Crash Year:**

| Year | Crashes (with / without) | Killed (with / without) | Injured (with / without) |
|---|---|---|---|
| 2021 | 10 / 10 | 27 / 27 | 33 / 33 |
| 2022 | 1,549 / 1,543 | 3,496 / 3,474 | 4,145 / 4,118 |
| 2023 | 1,339 / 1,334 | 3,061 / 3,050 | 3,634 / 3,580 |

**By Road Type:**

| Road Type | Crashes (with / without) | Killed (with / without) | Injured (with / without) |
|---|---|---|---|
| NH | 961 / 955 | 2,379 / 2,359 | 3,038 / 3,013 |
| OR | 1,457 / 1,454 | 3,006 / 3,001 | 3,434 / 3,390 |
| SH | 480 / 478 | 1,199 / 1,191 | 1,340 / 1,328 |

**By Fatality Band (magnitude, not severity class):**

| Fatality Band | With duplicates | Without extra duplicates |
|---|---|---|
| 1 | 1,442 | 1,438 |
| 2-3 | 937 | 934 |
| 4+ | 519 | 515 |

## 2. Supporting Datasets (Kept Strictly Separate)

### `RA2019_A2.csv` → `ra2019_state_rates_clean.parquet`
- Rows: **37 → 36** (removed 1 `'Total '` summary row; state sums match removed totals: `{'2016_matches_total': True, '2017_matches_total': True, '2018_matches_total': True, '2019_matches_total': True}`).
- Headers cleaned (double/edge spaces removed): 7.
- Missing values retained honestly (0 filled): `{'Total Number of Accidents Per Lakh Population - 2016': ['Telangana'], 'Total Number of Accidents Per Lakh Population - 2017': ['Telangana'], 'Total Number of Accidents Per Lakh Population - 2018': ['Telangana'], 'Total Number of Accidents Per Lakh Population - 2019': ['Telangana'], 'Total Number of Road Accidents per 10,000 Vehicles - 2018': ['Daman and Diu'], 'Total Number of Road Accidents per 10,000 Vehicles - 2019': ['Daman and Diu']}`.

### `Road_Accidents_India.xls` → `national_trends_clean.parquet`
- Rows: **27 → 27** (0 interpolated or added).
- Recorded years: `[1970, 1980, 1990, 1994, 1995, 1996, 1997, 1998, 1999, 2000, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017]`.
- Gaps flagged explicitly (`has_gap_from_previous=True`): `[{'from_year': 1970, 'to_year': 1980, 'gap_years': 10}, {'from_year': 1980, 'to_year': 1990, 'gap_years': 10}, {'from_year': 1990, 'to_year': 1994, 'gap_years': 4}]`.
- Missing columns in 2017 retained honestly (8 columns): `Total Number of Registered Motor Vehicles (in thousands), Road Length (in kms), Number of Accidents per Ten Thousand Vehicles, Number of Accidents per Ten Thousand Kms of Roads, Number of Persons Killed Per Ten Thousand Vehicles, Number of Persons Killed per Ten Thousand Kms of Roads, Number of Persons Injured Per Ten Thousand Vehicles, Number of Persons Injured Per Ten Thousand Kms of Roads`.
- Chart rule: Display recorded points honestly with explicit breaks/markers; never interpolate or space years evenly.

### `only_road_accidents_data3.csv` → `time_of_day_2001_2014_clean.parquet`
- Rows: **490 → 490**, unique states: **35** (`has_telangana=False`).
- Row sum mismatches vs `Total`: **0**.

### `only_road_accidents_data_month2.csv` → `monthly_2001_2014_clean.parquet`
- Rows: **490 → 490**, unique states: **37 → 35**.
- Standardized labels: `{'D&N Haveli': {'new_value': 'D & N Haveli', 'rows_changed': 1, 'years_affected': [2014]}, 'Delhi Ut': {'new_value': 'Delhi (Ut)', 'rows_changed': 1, 'years_affected': [2014]}}`.
- Matches `data3` state set exactly: **`True`**.
- Row sum mismatches vs `TOTAL`: **0**.
- Yearly totals match `data3` (`2001–2014`): **`True`** (still kept separate; lower than `Road_Accidents_India.xls` in some years).

## 3. Notes & Limitations

- All crashes are fatal; fatality_band (1, 2-3, 4+) measures crash magnitude, not severity class.
- Coordinate precision is not verified (raw LatLong strings contain 10-14 decimal places typical of pin-drop geocoding, not GPS surveys).
- 2021-dated crashes (10 rows, 2021-12-30 and 2021-12-31) are flagged and retained.
- Capitalization typo 'WIth Parked Vehicle' (s_no=2665) standardized to 'With Parked Vehicle' with orig_crash_type retained.
- 2 rows with Article Date < Crash Date (s_no=1554, 1578) are flagged (is_article_before_crash=True) and retained.
- 4 rows matching (crash_date, state, location) with differing killed counts (s_no=1604, 1605, 1883, 1884) are flagged for review.
- Phase 3 coordinate-distance cross-reference: possible duplicate groups > 25 km apart — Group 3 (Kotmi, s_no=[1282, 1287]): 150.17 km; Group 7 (Malad, s_no=[1938, 1945]): 210.92 km. Neither is treated as a confirmed duplicate; flags and rows are unchanged.
- Near-duplicate spellings observed outside exact-key matching (e.g., Godari/Ghodari and Semartal/Seemartal) are NOT auto-merged.
- State 'Jammu' was standardized to 'Jammu and Kashmir'; note that a few locations in that label (e.g., Kiari, Sasoma) are in Ladakh after the 2019 boundary change.
- data3 and month2 remain separate tables; their totals match each other for 2001-2014 but are systematically lower than Road_Accidents_India.xls in all 14 years (e.g., 2001: 323,720 vs 405,637, +20.19%; 2014: 450,898 vs 489,400, +7.87%). Original upstream publication URLs/definitions are unverified in this repository, so this divergence cannot be definitively attributed — never merge or compare them directly.
