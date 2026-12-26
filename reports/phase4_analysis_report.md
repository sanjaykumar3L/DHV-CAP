# Phase 4 Analysis Report (CO2 & CO3)

- **Generated (UTC):** 2026-12-26T17:44:00.802274+00:00
- **Rule:** All datasets remain strictly separate. Findings describe statistical **associations, never causes**.

## 1. Primary Dataset Associations (`News Crashes.xlsx`, 2021-12-30 to 2023-12-30, fatal only)

- **All rows:** 2,898 crashes | 6,584 killed | 7,812 injured | median killed/crash: **2.0** (mean 2.27, IQR 2.0, max 39)
- **Excluding 11 extra duplicates:** 2,887 crashes | 6,551 killed | 7,731 injured
- **Flagged proxy locations (`hospital`, `medical college`, `AIIMS`, `police station` — kept, not deleted):** **29** rows ({'police station': 14, 'hospital': 14, 'aiims': 1}). Excluding them leaves 2,869 crashes / 6,545 killed.

| Test (association only) | Statistic | p-value | Effect / Summary |
|---|---:|---:|---|
| `road_type` × `fatality_band` (Chi-square) | χ² = 49.961 (dof=4) | p < 0.001 | Cramér's V = **0.0928** (n=2,898) |
| `crash_type` (top 8) × `fatality_band` (Chi-square) | χ² = 276.345 (dof=14) | p < 0.001 | Cramér's V = **0.2218** (n=2,809) |
| **Million-plus cities vs all other places** × `fatality_band` (Chi-square) | χ² = 401.066 (dof=2) | p < 0.001 | Cramér's V = **0.372** (n=2,898) — *possible media/reporting bias* |
| `road_type` × `killed` (Kruskal-Wallis) | H = 47.284 | p < 0.001 | Median killed: OR=1.0 (mean 2.06), NH=2.0 (mean 2.48), SH=2.0 (mean 2.5) |
| `day_type` × `killed` (Mann-Whitney U) | U = 954725.0 | p = 0.075 | Median killed: Weekday=2.0 (mean 2.31), Weekend=1.0 (mean 2.18) |
| `vehicle_1` (top 6) × `killed` (Kruskal-Wallis) | H = 596.531 | p < 0.001 | Top groups compared |

> **Note on the city comparison:** Compares million-plus cities with all other places across fatality bands (1, 2-3, 4+). Describes association only, not causation; reporting bias is a possible explanation.

## 2. National Trends (`Road_Accidents_India.xls`, 1970, 1980, 1990, 1994–2017)

- Recorded years: `[1970, 1980, 1990, 1994, 1995, 1996, 1997, 1998, 1999, 2000, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017]`.
- Do NOT interpolate missing years (1971-1979, 1981-1989, 1991-1993) or space years evenly.
- Registered vehicles, road length, and per-vehicle/per-km rates are not available for 2017.
- Trend charts are sufficient for this series; year-trend correlations are intentionally not highlighted as findings.

## 3. Time of Day (`only_road_accidents_data3.csv`, 2001–2014, 35 states/UTs, no Telangana)

- Grand total: **5,602,906** accidents | Day (06–18 hrs): **58.22%** | Night (18–06 hrs): **41.78%**

| 3-hour band | Accidents | Share (%) |
|---|---:|---:|
| 0-3 hrs. (Night) | 390,197 | 6.96% |
| 3-6 hrs. (Night) | 474,926 | 8.48% |
| 6-9 hrs (Day) | 671,864 | 11.99% |
| 9-12 hrs (Day) | 859,444 | 15.34% |
| 12-15 hrs (Day) | 824,089 | 14.71% |
| 15-18 hrs (Day) | 906,639 | 16.18% |
| 18-21 hrs (Night) | 873,630 | 15.59% |
| 21-24 hrs (Night) | 602,117 | 10.75% |

## 4. Monthly Seasonality & STL (`only_road_accidents_data_month2.csv`, 2001–2014, 168 months)

- Trend strength: **0.9347** | Seasonal strength: **0.7997**
- Peak month (mean): **May** (37,254.5, index 1.1171)
- Trough month (mean): **September** (31,093.0, index 0.9323)

## 5. Official State-Rate Choropleth (`RA2019_A2.csv`, 2016–2019)

- Output GeoJSON: `data/processed/choropleth_ra2019_2016_2019.geojson` (**35** polygons, 1459.1 KB)
- **Jammu and Kashmir + Ladakh:** combined into `Jammu and Kashmir (incl. Ladakh, 2016-2019)` (single 2016–2019 polygon).
- **Dadra and Nagar Haveli + Daman and Diu:** combined using counts only (`2016: 141`, `2017: 146`, `2018: 156`, `2019: 137`); all rates set to `null` (never summed or averaged).
- **Top 5 by 2019 accident count:** Tamil Nadu (57,228), Madhya Pradesh (50,669), Uttar Pradesh (42,572), Kerala (41,111), Karnataka (40,658)
- **Top 5 by 2019 rate per lakh pop (excluding Telangana & combined DNHDD):** Goa (162.49), Kerala (113.44), Tamil Nadu (81.35), Puducherry (74.52), Karnataka (63.59)

## 6. City-Level Clusters of Reported Fatal Crashes (DBSCAN, `EPSG:7755` metres)

- Total crashes: **2,898**
- Explained boundary changes kept (`Jammu and Kashmir` → `Ladakh`): **2** (`S. No. 1205 Sasoma`, `S. No. 2547 Kiari`)
- **Excluded from DBSCAN (other mismatches > 25 km): 6**
- **Exclusion rule:** Exclude spatial mismatches > 25 km from stated state, EXCEPT Jammu and Kashmir -> Ladakh (explained post-2019 boundary change). Note: 25 km is a post-hoc, exploratory observed-gap threshold selected after reviewing Phase 3's 17 mismatch distances (border-corridor mismatches are 0.05-4.08 km; next is 26.90 km). All three scenarios (A: all 2,898 rows, B: excluding 6 >25 km, C: excluding all 17) yield identical cluster counts (27 at eps=15 km, min_samples=10), but identical cluster counts do NOT imply identical cluster membership (see scenario_comparison.cluster_level_sensitivity). Original `state` values are never changed. Flagged proxy locations (hospital, medical college, AIIMS, police station) are kept in the primary dataset and compared both with and without them below.
- Proxy locations flagged for manual review (`hospital`, `medical college`, `AIIMS`, `police station`): **29** total (**29** inside the 2,892 DBSCAN input rows)

### Scenario Comparison: Mismatch Exclusion Sensitivity (`eps = 15 km`, `min_samples = 10`)

| Scenario | Input | Clusters | Clustered | Noise |
|---|---:|---:|---:|---:|
| A: All rows | 2,898 | 27 | 1,274 | 1,624 |
| B: Excl. 6 non-Ladakh >25 km | 2,892 | 27 | 1,272 | 1,620 |
| C: Excl. all 17 mismatches | 2,881 | 27 | 1,265 | 1,616 |

25 of 27 clusters remain identical across A, B, and C; identical cluster counts do not imply identical membership. s_no=1155 (Haryana/Nawanagar) is NOT a state mismatch, yet drops into noise in C because removing neighbouring mismatch records (s_no=1461 and s_no=764) breaks DBSCAN reachability within 15 km. Cluster location labels use pandas alphabetical .mode() tie-breaking when top location names tie.

| Comparison | Cluster | Crashes (Ref → Tgt) | Jaccard | Centroid shift (m) | Mode-label ties | Cascaded non-mismatch `s_no` |
|---|---|---|---:|---:|---|---|
| A_vs_B | 12 (Delhi / Alipur) | 179 → 177 (-2) | 0.9888 | 224.3 | Alipur, Masuri, Rohini | — |
| B_vs_C | 18 (Punjab / Lalru) | 64 → 57 (-7) | 0.8906 | 1184.1 | Lalru, Mohali | 1155 |
| A_vs_C | 12 (Delhi / Alipur) | 179 → 177 (-2) | 0.9888 | 224.3 | Alipur, Masuri, Rohini | — |
| A_vs_C | 18 (Punjab / Lalru) | 64 → 57 (-7) | 0.8906 | 1184.1 | Lalru, Mohali | 1155 |

### Excluded Crashes for Manual Checking

| S. No. | Date | Stated `state` | `spatial_state` | Location | Dist to stated (km) |
|---:|---|---|---|---|---:|
| 175 | 2022-02-11 | Gujarat | Madhya Pradesh | Sihora | 569.54 |
| 2856 | 2023-12-10 | Jharkhand | Chhattisgarh | Mulmula | 179.65 |
| 1336 | 2022-11-16 | Madhya Pradesh | Uttar Pradesh | Gajner | 91.04 |
| 101 | 2022-01-23 | Bihar | Uttar Pradesh | Bahadurpur | 51.68 |
| 2121 | 2023-05-14 | Uttar Pradesh | Haryana | Sector 106 | 29.36 |
| 2363 | 2023-07-05 | Uttar Pradesh | Haryana | Jharsa | 26.90 |

### Comparison With vs Without Flagged Proxy Locations (`eps = 15 km`, `min_samples = 10`)

| Metric | With proxy locations | Without proxy locations |
|---|---:|---:|
| Input crashes | 2,892 | 2,863 |
| City-level clusters | 27 | 27 |
| Clustered crashes | 1,272 | 1,248 |
| Noise crashes | 1,620 | 1,615 |
| Largest cluster size | 177 (Delhi) | 174 (Delhi) |

### Top 10 City-Level Clusters (With Proxy Locations, `eps = 15 km`, `min_samples = 10`)

| Cluster | Crashes | Killed | Proxy rows | Dominant state | Most common location | Centroid (lat, lon) |
|---:|---:|---:|---:|---|---|---|
| 12 | 177 | 267 | 3 | Delhi | Alipur | 28.5664, 77.2056 |
| 7 | 98 | 140 | 1 | Maharashtra | Bhosari | 18.5545, 73.8517 |
| 11 | 96 | 134 | 1 | Maharashtra | Mumbai Naka | 19.9869, 73.7932 |
| 6 | 84 | 116 | 1 | Karnataka | Bellandur | 12.9941, 77.5878 |
| 13 | 82 | 104 | 4 | West Bengal | SSKM Hospital | 22.5635, 88.3727 |
| 9 | 80 | 110 | 4 | Madhya Pradesh | Manpur | 22.6785, 75.8501 |
| 1 | 78 | 112 | 1 | Tamil Nadu | Sholavaram | 12.9878, 80.1498 |
| 5 | 72 | 107 | 0 | Maharashtra | Marol | 19.1295, 72.9529 |
| 18 | 64 | 80 | 2 | Punjab | Lalru | 30.6866, 76.7534 |
| 15 | 57 | 87 | 1 | Madhya Pradesh | Gunga | 23.2605, 77.424 |

### Sensitivity Grid (With Proxy Locations, 20 configs)

| `eps` (km) | `min_samples` | Clusters | Clustered (%) | Noise (%) | Largest cluster (%) |
|---:|---:|---:|---:|---:|---:|
| 5 | 5 | 51 | 948 (32.78%) | 1944 (67.22%) | 82 (2.84%) |
| 5 | 10 | 16 | 536 (18.53%) | 2356 (81.47%) | 81 (2.8%) |
| 5 | 15 | 9 | 329 (11.38%) | 2563 (88.62%) | 80 (2.77%) |
| 5 | 20 | 5 | 228 (7.88%) | 2664 (92.12%) | 76 (2.63%) |
| 10 | 5 | 46 | 1285 (44.43%) | 1607 (55.57%) | 164 (5.67%) |
| 10 | 10 | 23 | 1042 (36.03%) | 1850 (63.97%) | 152 (5.26%) |
| 10 | 15 | 15 | 872 (30.15%) | 2020 (69.85%) | 140 (4.84%) |
| 10 | 20 | 14 | 795 (27.49%) | 2097 (72.51%) | 135 (4.67%) |
| 15 | 5 | 60 | 1562 (54.01%) | 1330 (45.99%) | 191 (6.6%) |
| 15 | 10 | 27 | 1272 (43.98%) | 1620 (56.02%) | 177 (6.12%) |
| 15 | 15 | 20 | 1142 (39.49%) | 1750 (60.51%) | 167 (5.77%) |
| 15 | 20 | 15 | 1012 (34.99%) | 1880 (65.01%) | 164 (5.67%) |
| 25 | 5 | 72 | 1995 (68.98%) | 897 (31.02%) | 206 (7.12%) |
| 25 | 10 | 29 | 1550 (53.6%) | 1342 (46.4%) | 203 (7.02%) |
| 25 | 15 | 24 | 1420 (49.1%) | 1472 (50.9%) | 195 (6.74%) |
| 25 | 20 | 20 | 1307 (45.19%) | 1585 (54.81%) | 188 (6.5%) |
| 50 | 5 | 42 | 2654 (91.77%) | 238 (8.23%) | 765 (26.45%) |
| 50 | 10 | 34 | 2347 (81.15%) | 545 (18.85%) | 587 (20.3%) |
| 50 | 15 | 26 | 2062 (71.3%) | 830 (28.7%) | 470 (16.25%) |
| 50 | 20 | 23 | 1847 (63.87%) | 1045 (36.13%) | 318 (11.0%) |
