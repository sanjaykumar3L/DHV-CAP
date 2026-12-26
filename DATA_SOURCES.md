# Data Sources & Licensing

This repository commits **only** raw datasets whose original source page explicitly states a licence permitting redistribution. Files with missing or unverified source-page reuse terms stay ignored in `.gitignore` and must be placed manually in `data/raw/` before running the pipeline.

## Committed Raw Files (`data/raw/`)

| Filename | Source Link | Licence | Redistribution | SHA-256 | Required Credit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `News Crashes.xlsx` | [Mendeley Data V7](https://data.mendeley.com/datasets/bc5sv6wnd9/7) (`doi:10.17632/bc5sv6wnd9.7`, published 27 Jan 2025; companion article: [Data in Brief 2025, 60:111578](https://pmc.ncbi.nlm.nih.gov/articles/PMC12098169/)) | **CC BY 4.0** (verified on Mendeley Data source page) | **Allowed** (committed unmodified) | `02ece51f1c04ea44fe3ccbafac150e4c937be79b1d5c1216dc68ab32c66a4228` | Ashutosh, Ashutosh; Chand, Sai (2025), “Media Reported Road Traffic Crash Data”, Mendeley Data, V7, doi: `10.17632/bc5sv6wnd9.7` (CC BY 4.0). Underlying articles reported by *The Times of India* (2022–2023). |
| `Data Dictionary.xlsx` | [Mendeley Data V7](https://data.mendeley.com/datasets/bc5sv6wnd9/7) (`doi:10.17632/bc5sv6wnd9.7`, published 27 Jan 2025) | **CC BY 4.0** (verified on Mendeley Data source page) | **Allowed** (committed unmodified) | `60d5e5e0e7850b5edc2157b229fec6cbeee037985782599a3bdda7efb1d51770` | Ashutosh, Ashutosh; Chand, Sai (2025), “Media Reported Road Traffic Crash Data”, Mendeley Data, V7, doi: `10.17632/bc5sv6wnd9.7` (CC BY 4.0). |

## Not Committed (Place Manually in `data/raw/`)

These four supporting files are **not** committed because their exact upload/source-page licence terms could not be directly verified on the source page:

| Filename | Likely / Matched Source | Licence Status | Why Not Committed |
| :--- | :--- | :--- | :--- |
| `RA2019_A2.csv` | Kaggle upload matching zip timestamp `2023-08-12`: [`fiq423ubf/total-number-of-road-accidents-in-india`](https://www.kaggle.com/datasets/fiq423ubf/total-number-of-road-accidents-in-india). Underlying figures correspond to MoRTH *Road Accidents in India 2019* (published on `data.gov.in` under [GODL-India](https://data.gov.in/sites/default/files/Gazette_Notification_OGDL.pdf)). | **Unverified on source page** | Kaggle dataset page failed to render statically during licence review, so the uploader's stated licence and exact original `data.gov.in` resource URL could not be confirmed directly. |
| `Road_Accidents_India.xls` | Exact upstream page not found (zip timestamp `2019-11-07`). No publisher metadata embedded in the `.xls` binary; structure matches MoRTH national summary table (1970, 1980, 1990, 1994–2017). | **Missing / unverified** | No exact source URL or licence statement could be confirmed for this specific `.xls` file. |
| `only_road_accidents_data3.csv` | Exact original Kaggle/`data.gov.in` page not found (zip timestamp `2019-09-29`; seen re-uploaded in third-party GitHub repos). | **Missing / unclear** | Exact provenance and licence could not be verified. Totals for all 14 years (2001–2014) are systematically **7.87%–20.19% lower** than `Road_Accidents_India.xls` (+38,502 to +81,917); cause cannot be established from repository evidence — never treat them as directly comparable. |
| `only_road_accidents_data_month2.csv` | Same archive and provenance as `only_road_accidents_data3.csv` (zip timestamp `2019-09-29`). | **Missing / unclear** | Exact provenance and licence could not be verified; yearly totals match `data3` identically across 2001–2014 and share the same unexplained gap vs `Road_Accidents_India.xls`. |

> **Attribution note for manual supporting files:** Official Ministry of Road Transport and Highways (MoRTH) publications on `data.gov.in` are released under the **Government Open Data License – India (GODL-India)**, which permits reuse with attribution to MoRTH / OGD Platform India (`data.gov.in`) and non-endorsement notice. If you later obtain the exact `data.gov.in` resource pages or verify the licences directly, record them here before considering committing them.

## Excluded / Skipped Datasets (Never Committed)
- `indian_roads_dataset.csv` — skipped (synthetic-looking demo dataset; not used in findings).
- `accident_prediction_india.csv` — excluded (inconsistent severity labels vs fatality counts).

## Local / Generated Files (Never Committed)
- All files under `data/processed/` are generated locally by the pipeline and stay ignored by `.gitignore`.
- `data/processed/evaluations.csv` stores local participant responses from the Evaluation Lab and is never committed or seeded with test data.

## External Boundaries Used at Pipeline Time
- **India State/UT Boundaries:** `AnujTiwari/India-State-and-Country-Shapefile-Updated-Jan-2020`, pinned commit `90b700cf2459be79b66f677a6e2c8dd2eff17c30` (`2022-09-08`, Survey of India official outline; separate `Ladakh` and `Jammu and Kashmir`), cached under `data/processed/boundaries/` during `python -m pipeline.integrate`. See `reports/phase3_spatial_report.md` for details.
