# Phase 3 Spatial Integration Report

- **Generated (UTC):** 2026-12-26T17:30:48.177388+00:00
- **Storage CRS:** `EPSG:4326` (lon/lat)
- **Metric CRS (distances & areas):** `EPSG:7755` — WGS 84 / India NSF LCC (units: metres)
- **Original `state` / `orig_state` overwritten:** `False`

## 1. Boundary Source & Provenance

- **Dataset:** India State Boundary Shapefile (Survey of India outline, post-2019 J&K/Ladakh split & 2020 DNHDD merger)
- **Repository:** https://github.com/AnujTiwari/India-State-and-Country-Shapefile-Updated-Jan-2020
- **Pinned commit SHA:** `90b700cf2459be79b66f677a6e2c8dd2eff17c30`
- **Commit date (UTC):** `2022-09-08T07:10:07Z`
- **Original CRS:** `EPSG:3857` → reprojected to `EPSG:4326`
- **License note:** No formal SPDX license file in repository; README permits personal/academic use with attribution.
- **Features:** 37 raw → 36 dissolved unique states/UTs
- **Invalid geometries fixed (`make_valid`):** ['Assam'] (remaining invalid: 0)
- **Ladakh separate from Jammu and Kashmir:** **`True`**
  - `Jammu and Kashmir` bbox (EPSG:4326 `[minx, miny, maxx, maxy]`): `[73.3961, 32.2753, 76.8093, 35.155]`
  - `Ladakh` bbox (EPSG:4326 `[minx, miny, maxx, maxy]`): `[72.5128, 32.3375, 80.3421, 37.097]`
- **Simplified web GeoJSON:** `data/processed/india_states_boundaries.geojson` (1445.5 KB, 500 m topology-preserving simplification)

## 2. Crash-to-Boundary Spatial Join Summary

| Metric | Value |
|---|---:|
| Total crashes | 2,898 |
| Strictly within polygon | 2,894 |
| Nearest-polygon fallback (outside edge/coast) | 4 (max 0.29 km) |
| Stated `state` matches `spatial_state` | 2,881 |
| **State mismatches (different polygon, NOT overwritten)** | **17** |
| Strictly outside stated state polygon (17 mismatched + 4 coastal fallback) | 21 |
| Overlapping state polygons flagged | 1 |
| Spatial count inside `Ladakh` | 2 |
| Spatial count inside `Jammu and Kashmir` | 38 |

### Overlapping Polygon Resolutions

| S. No. | Stated `state` | Assigned `spatial_state` | Overlapping Polygons | Location |
|---:|---|---|---|---|
| 213 | Andhra Pradesh | Andhra Pradesh | Andhra Pradesh, Puducherry | Yanam-Yedurlanka Bridge |

### Possible Duplicate Groups with Large Coordinate Separation (> 25 km)

| Group | S. Nos | State | Location | Max Distance (km) |
|---:|---|---|---|---:|
| 3 | [1282, 1287] | Chhattisgarh | Kotmi | 150.17 |
| 7 | [1938, 1945] | Maharashtra | Malad | 210.92 |

## 3. State Mismatch Summary Pairs

| Stated `state` (kept unchanged) | Spatial polygon (`spatial_state`) | Count |
|---|---|---:|
| Punjab | Chandigarh | 3 |
| Jammu and Kashmir | Ladakh | 2 |
| Chandigarh | Punjab | 2 |
| Madhya Pradesh | Uttar Pradesh | 2 |
| Uttar Pradesh | Haryana | 2 |
| Gujarat | Madhya Pradesh | 1 |
| Bihar | Uttar Pradesh | 1 |
| Jharkhand | Chhattisgarh | 1 |
| Punjab | Haryana | 1 |
| Tamil Nadu | Kerala | 1 |
| Uttar Pradesh | Uttarakhand | 1 |

## 4. Full List of Mismatched Crashes (sorted by distance from stated state)

| S. No. | Date | Stated `state` | `spatial_state` | Location | Lat, Lon | Dist to stated (km) | Method |
|---:|---|---|---|---|---|---:|---|
| 175 | 2022-02-11 | Gujarat | Madhya Pradesh | Sihora | 23.488213, 80.107694 | 569.54 | within |
| 2856 | 2023-12-10 | Jharkhand | Chhattisgarh | Mulmula | 21.924685, 82.353687 | 179.65 | within |
| 1205 | 2022-10-19 | Jammu and Kashmir | Ladakh | Sasoma | 34.900883, 77.482245 | 161.57 | within |
| 2547 | 2023-08-19 | Jammu and Kashmir | Ladakh | Kiari | 33.478381, 78.129423 | 124.85 | within |
| 1336 | 2022-11-16 | Madhya Pradesh | Uttar Pradesh | Gajner | 26.284292, 80.066023 | 91.04 | within |
| 101 | 2022-01-23 | Bihar | Uttar Pradesh | Bahadurpur | 25.192411, 82.827055 | 51.68 | within |
| 2121 | 2023-05-14 | Uttar Pradesh | Haryana | Sector 106 | 28.49618, 77.002533 | 29.36 | within |
| 2363 | 2023-07-05 | Uttar Pradesh | Haryana | Jharsa | 28.446435, 77.05158 | 26.90 | within |
| 1248 | 2022-10-29 | Punjab | Chandigarh | Sector 28 | 30.716841, 76.804586 | 4.08 | within |
| 1441 | 2022-12-10 | Uttar Pradesh | Uttarakhand | Gadarpur | 29.039287, 79.251906 | 3.15 | within |
| 2286 | 2023-06-17 | Punjab | Chandigarh | Light Point | 30.691489, 76.802766 | 2.12 | within |
| 764 | 2022-06-28 | Chandigarh | Punjab | Nayagaon | 30.776449, 76.791677 | 0.56 | within |
| 2019 | 2023-04-22 | Punjab | Chandigarh | Dhanas | 30.766653, 76.748279 | 0.53 | within |
| 1757 | 2023-02-16 | Madhya Pradesh | Uttar Pradesh | Chitrakoot | 25.183602, 80.868484 | 0.40 | within |
| 1461 | 2022-12-14 | Punjab | Haryana | Baddi Rd | 30.810867, 76.851712 | 0.38 | within |
| 2298 | 2023-06-20 | Chandigarh | Punjab | Phase 3 | 30.701207, 76.738115 | 0.11 | within |
| 886 | 2022-07-30 | Tamil Nadu | Kerala | Chinnar Bridge | 10.353408, 77.219645 | 0.05 | within |

## 5. `RA2019_A2.csv` vs Post-2020 Boundary Alignment

- Exact name matches: **34** (RA2019 count: 36, Boundaries count: 36)
- Only in `RA2019_A2.csv`: `['Dadra and Nagar Haveli', 'Daman and Diu']`
- Only in boundaries: `['Dadra and Nagar Haveli and Daman and Diu', 'Ladakh']`
- Note: RA2019_A2.csv reflects 2019 administrative units (unified Jammu and Kashmir; separate Dadra and Nagar Haveli and Daman and Diu). Post-2020 boundaries have separate Ladakh + J&K and merged Dadra and Nagar Haveli and Daman and Diu. Keep historical 2019 figures unsplit and document this boundary vintage difference on the choropleth map.

## 6. Deferred / Skipped External Steps

- **OSM road matching:** Skipped per user instruction.
- **Open-Meteo weather:** Not fetched in Phase 3 (optional estimate; no unrequested bulk external calls made).
