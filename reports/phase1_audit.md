# Phase 1 Data Audit Report

- **Generated (UTC):** 2026-12-24T09:57:10.588700+00:00
- **Scanned folder:** `data/raw/`
- **Expected files found:** 0 / 8
- **Missing files (not available):** 8

## 1. File Inventory (Section 7)

| Group | Filename | Status | Role |
|---|---|---|---|
| A - Primary | `News Crashes.xlsx` | Not available (missing) | Primary fatal crash dataset (Times of India reports) |
| A - Primary | `Data Dictionary.xlsx` | Not available (missing) | Data dictionary describing News Crashes.xlsx |
| B - Supporting | `RA2019_A2.csv` | Not available (missing) | State accidents and rates, 2016-2019 (choropleth, rankings) |
| B - Supporting | `Road_Accidents_India.xls` | Not available (missing) | National totals, 1970-2017 (long-term trend) |
| B - Supporting | `only_road_accidents_data3.csv` | Not available (missing) | State x year x 3-hour band, 2001-2014 (time of day) |
| B - Supporting | `only_road_accidents_data_month2.csv` | Not available (missing) | State x year x month, 2001-2014 (seasonality, STL) |
| C - Optional Demo Only | `indian_roads_dataset.csv` | Not available (missing) | Synthetic-looking demo dataset (do not mix with real findings) |
| D - Excluded | `accident_prediction_india.csv` | Not available (missing) | EXCLUDED due to inconsistent severity labels vs fatality counts |

## 2. Detailed Checks

No expected dataset files are currently present in `data/raw/`.

Following project rules, no data, column names, coordinates, or sample figures were invented.
To run the full audit checks, copy the Section 7 files into `data/raw/` and re-run:

```bash
source .venv/bin/activate
python -m pipeline.audit
```

## 3. Parameter Availability in Primary Data (Section 8)

| Parameter | Status |
|---|---|
| Accident ID | S. No. (in primary file) |
| Date | Available |
| Time of day | Not available (use 2001-2014 state-level bands) |
| Location, coordinates | Available (precision not verified) |
| Road type | Available (NH / SH / OR) |
| Junction type | Not available |
| Lighting | Not available |
| Weather | Not recorded (optional daily estimate via Open-Meteo) |
| Vehicle category | Available |
| Severity class | Not available (every crash is fatal) |
| Casualties | Available (Killed, Injured) |
| Day type | Derive weekday/weekend; holidays need cited list |
| Hotspot count | To be computed in Phase 4 (DBSCAN) |

## 4. Reminders & Known Limitations

- Never merge rows from different datasets into a single trend.
- The 2001–2014 state files (`only_road_accidents_data3.csv`, `only_road_accidents_data_month2.csv`) have lower totals than the national file in some years and have no separate Telangana; keep them separate.
- Primary file (`News Crashes.xlsx`) contains **fatal crashes only** and is shaped by media coverage.
- `accident_prediction_india.csv` is **excluded** and must not be used.
- Describe associations, never causes.
