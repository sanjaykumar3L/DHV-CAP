# Phase 1 Data Audit Report

- **Generated (UTC):** 2026-12-24T10:33:03.685842+00:00
- **Scanned folder:** `data/raw/`
- **Expected files found:** 6 / 8
- **Missing files (not available):** 2

## 1. File Inventory (Section 7)

| Group | Filename | Status | Role |
|---|---|---|---|
| A - Primary | `News Crashes.xlsx` | found | Primary fatal crash dataset (Times of India reports) |
| A - Primary | `Data Dictionary.xlsx` | found | Data dictionary describing News Crashes.xlsx |
| B - Supporting | `RA2019_A2.csv` | found | State accidents and rates, 2016-2019 (choropleth, rankings) |
| B - Supporting | `Road_Accidents_India.xls` | found | National totals, 1970-2017 (long-term trend) |
| B - Supporting | `only_road_accidents_data3.csv` | found | State x year x 3-hour band, 2001-2014 (time of day) |
| B - Supporting | `only_road_accidents_data_month2.csv` | found | State x year x month, 2001-2014 (seasonality, STL) |
| C - Optional Demo Only | `indian_roads_dataset.csv` | Not available (missing) | Synthetic-looking demo dataset (do not mix with real findings) |
| D - Excluded | `accident_prediction_india.csv` | Not available (missing) | EXCLUDED due to inconsistent severity labels vs fatality counts |

## 2. Detailed Checks

### `News Crashes.xlsx` (A - Primary)

```json
{
  "sheet_names": [
    "Sheet1"
  ],
  "rows": 2898,
  "columns_count": 17,
  "raw_columns": [
    "S. No.",
    "Month ",
    "Crash Date",
    "Crash Day",
    "Article Date ",
    "Location",
    "Million Plus City",
    "State",
    "LatLong",
    "Vehicle 1",
    "Vehicle/Object 2",
    "Killed",
    "Injured",
    "Age",
    "Gender",
    "Road Type",
    "Crash Type"
  ],
  "columns_with_stray_spaces": [
    "Month ",
    "Article Date "
  ],
  "missing_values_by_column": {
    "S. No.": 0,
    "Month": 0,
    "Crash Date": 0,
    "Crash Day": 0,
    "Article Date": 0,
    "Location": 0,
    "Million Plus City": 0,
    "State": 0,
    "LatLong": 0,
    "Vehicle 1": 0,
    "Vehicle/Object 2": 0,
    "Killed": 0,
    "Injured": 0,
    "Age": 728,
    "Gender": 263,
    "Road Type": 0,
    "Crash Type": 0
  },
  "latlong": {
    "total_rows": 2898,
    "parsed_count": 2898,
    "unparseable_count": 0,
    "within_india_bbox": 2898,
    "outside_india_bbox": 0,
    "note": "Coordinate precision is not verified."
  },
  "crash_date": {
    "parsed_count": 2898,
    "unparseable_count": 0,
    "min_date": "2021-12-30",
    "max_date": "2023-12-30",
    "year_counts": {
      "2021": 10,
      "2022": 1549,
      "2023": 1339
    },
    "crashes_in_2021": 10,
    "month_mismatch_count": 164,
    "weekday_mismatch_count": 2
  },
  "possible_duplicates": {
    "key_columns": [
      "Crash Date",
      "State",
      "Location",
      "Killed"
    ],
    "rows_in_duplicate_groups": 22,
    "duplicate_group_count": 11
  },
  "states": {
    "unique_trimmed_count": 30,
    "values": [
      "Andhra Pradesh",
      "Assam",
      "Bihar",
      "Chandigarh",
      "Chhatisgarh",
      "Chhattisgarh",
      "Delhi",
      "Goa",
      "Gujarat",
      "Haryana",
      "Himachal Pradesh",
      "Jammu",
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
      "Uttar Pradesh",
      "Uttarakhand",
      "West Bengal"
    ]
  },
  "age": {
    "missing_count": 728,
    "multi_value_rows": 903
  },
  "killed": {
    "non_numeric_count": 0,
    "min": 1.0,
    "max": 39.0,
    "zero_killed_rows": 0,
    "total_killed": 6584
  },
  "road_type_counts": {
    "OR": 1457,
    "NH": 961,
    "SH": 480
  }
}
```

### `Data Dictionary.xlsx` (A - Primary)

```json
{
  "sheet_names": [
    "Sheet1"
  ],
  "sheets": {
    "Sheet1": {
      "rows": 17,
      "columns": [
        "S. No.",
        "Variable Name",
        "Data Type",
        "Description"
      ]
    }
  }
}
```

### `RA2019_A2.csv` (B - Supporting)

```json
{
  "rows": 37,
  "columns_count": 21,
  "columns": [
    "States/UTs",
    "State/UT-Wise Total Number of Road Accidents during 2016",
    "State/UT-Wise Total Number of Road Accidents during 2017",
    "State/UT-Wise Total Number of Road Accidents during 2018",
    "State/UT-Wise Total Number of Road Accidents during 2019 - Numbers",
    "State/UT-Wise Total Number of Road Accidents during 2019 - Rank",
    "Share of States/UTs in Total Number of Road Accidents - 2016",
    "Share of States/UTs in Total Number of Road Accidents - 2017",
    "Share of States/UTs in Total Number of Road Accidents - 2018",
    "Share of States/UTs in Total Number of Road Accidents - 2019",
    "Total Number of Accidents Per Lakh Population - 2016",
    "Total Number of Accidents Per Lakh Population - 2017",
    "Total Number of Accidents Per Lakh Population - 2018",
    "Total Number of Accidents Per Lakh Population - 2019",
    "Total Number of  Road Accidents per 10,000 Vehicles - 2016",
    "Total Number of  Road Accidents per 10,000 Vehicles - 2017",
    "Total Number of  Road Accidents per 10,000 Vehicles - 2018",
    "Total Number of  Road Accidents per 10,000 Vehicles - 2019",
    "Total Number of  Road Accidents per 10,000 Km of Roads - 2016",
    "Total Number of  Road Accidents per 10,000 Km of Roads - 2017",
    "Total Number of  Road Accidents per 10,000 Km of Roads - 2018(P)"
  ],
  "columns_with_stray_spaces": [],
  "missing_values_by_column": {
    "States/UTs": 0,
    "State/UT-Wise Total Number of Road Accidents during 2016": 0,
    "State/UT-Wise Total Number of Road Accidents during 2017": 0,
    "State/UT-Wise Total Number of Road Accidents during 2018": 0,
    "State/UT-Wise Total Number of Road Accidents during 2019 - Numbers": 0,
    "State/UT-Wise Total Number of Road Accidents during 2019 - Rank": 1,
    "Share of States/UTs in Total Number of Road Accidents - 2016": 0,
    "Share of States/UTs in Total Number of Road Accidents - 2017": 0,
    "Share of States/UTs in Total Number of Road Accidents - 2018": 0,
    "Share of States/UTs in Total Number of Road Accidents - 2019": 0,
    "Total Number of Accidents Per Lakh Population - 2016": 1,
    "Total Number of Accidents Per Lakh Population - 2017": 1,
    "Total Number of Accidents Per Lakh Population - 2018": 1,
    "Total Number of Accidents Per Lakh Population - 2019": 1,
    "Total Number of  Road Accidents per 10,000 Vehicles - 2016": 0,
    "Total Number of  Road Accidents per 10,000 Vehicles - 2017": 0,
    "Total Number of  Road Accidents per 10,000 Vehicles - 2018": 1,
    "Total Number of  Road Accidents per 10,000 Vehicles - 2019": 1,
    "Total Number of  Road Accidents per 10,000 Km of Roads - 2016": 0,
    "Total Number of  Road Accidents per 10,000 Km of Roads - 2017": 0,
    "Total Number of  Road Accidents per 10,000 Km of Roads - 2018(P)": 0
  },
  "total_row_count": 1
}
```

### `Road_Accidents_India.xls` (B - Supporting)

```json
{
  "rows": 27,
  "columns_count": 16,
  "columns": [
    "Years",
    "Total Number of Road Accidents (in numbers)",
    "Total Number of Persons Killed (in numbers)",
    "Total Number of Persons Injured (in numbers)",
    "Population of India (in thousands)",
    "Total Number of Registered Motor Vehicles (in thousands)",
    "Road Length (in kms)",
    "Number of Accidents per Lakh Population",
    "Number of Accidents per Ten Thousand Vehicles",
    "Number of Accidents per Ten Thousand Kms of Roads",
    "Number of Persons Killed Per Lakh Population",
    "Number of Persons Killed Per Ten Thousand Vehicles",
    "Number of Persons Killed per Ten Thousand Kms of Roads",
    "Number of Persons Injured per Lakh Population",
    "Number of Persons Injured Per Ten Thousand Vehicles",
    "Number of Persons Injured Per Ten Thousand Kms of Roads"
  ],
  "columns_with_stray_spaces": [],
  "missing_values_by_column": {
    "Years": 0,
    "Total Number of Road Accidents (in numbers)": 0,
    "Total Number of Persons Killed (in numbers)": 0,
    "Total Number of Persons Injured (in numbers)": 0,
    "Population of India (in thousands)": 0,
    "Total Number of Registered Motor Vehicles (in thousands)": 1,
    "Road Length (in kms)": 1,
    "Number of Accidents per Lakh Population": 0,
    "Number of Accidents per Ten Thousand Vehicles": 1,
    "Number of Accidents per Ten Thousand Kms of Roads": 1,
    "Number of Persons Killed Per Lakh Population": 0,
    "Number of Persons Killed Per Ten Thousand Vehicles": 1,
    "Number of Persons Killed per Ten Thousand Kms of Roads": 1,
    "Number of Persons Injured per Lakh Population": 0,
    "Number of Persons Injured Per Ten Thousand Vehicles": 1,
    "Number of Persons Injured Per Ten Thousand Kms of Roads": 1
  },
  "sheet_names": [
    "Worksheet"
  ]
}
```

### `only_road_accidents_data3.csv` (B - Supporting)

```json
{
  "rows": 490,
  "columns_count": 11,
  "columns": [
    "STATE/UT",
    "YEAR",
    "0-3 hrs. (Night)",
    "3-6 hrs. (Night)",
    "6-9 hrs (Day)",
    "9-12 hrs (Day)",
    "12-15 hrs (Day)",
    "15-18 hrs (Day)",
    "18-21 hrs (Night)",
    "21-24 hrs (Night)",
    "Total"
  ],
  "columns_with_stray_spaces": [],
  "missing_values_by_column": {
    "STATE/UT": 0,
    "YEAR": 0,
    "0-3 hrs. (Night)": 0,
    "3-6 hrs. (Night)": 0,
    "6-9 hrs (Day)": 0,
    "9-12 hrs (Day)": 0,
    "12-15 hrs (Day)": 0,
    "15-18 hrs (Day)": 0,
    "18-21 hrs (Night)": 0,
    "21-24 hrs (Night)": 0,
    "Total": 0
  },
  "has_telangana": false
}
```

### `only_road_accidents_data_month2.csv` (B - Supporting)

```json
{
  "rows": 490,
  "columns_count": 15,
  "columns": [
    "STATE/UT",
    "YEAR",
    "JANUARY",
    "FEBRUARY",
    "MARCH",
    "APRIL",
    "MAY",
    "JUNE",
    "JULY",
    "AUGUST",
    "SEPTEMBER",
    "OCTOBER",
    "NOVEMBER",
    "DECEMBER",
    "TOTAL"
  ],
  "columns_with_stray_spaces": [],
  "missing_values_by_column": {
    "STATE/UT": 0,
    "YEAR": 0,
    "JANUARY": 0,
    "FEBRUARY": 0,
    "MARCH": 0,
    "APRIL": 0,
    "MAY": 0,
    "JUNE": 0,
    "JULY": 0,
    "AUGUST": 0,
    "SEPTEMBER": 0,
    "OCTOBER": 0,
    "NOVEMBER": 0,
    "DECEMBER": 0,
    "TOTAL": 0
  },
  "has_telangana": false
}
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
