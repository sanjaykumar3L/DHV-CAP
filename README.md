# India Road Safety Analytics System

**Subject:** Data Handling and Visualization (DHV) Capstone  
**Scope:** India, historical data only (no live tracking, no login, no cloud database).

## Project Summary
An interactive, local-first road safety analytics platform combining official Indian road-accident statistics, multi-year historical trends, Survey of India official-outline state/UT boundaries, DBSCAN city-level clustering, and a counterbalanced Perception-Aware Evaluation Lab.

> **Note:** Only the two CC BY 4.0 files (`News Crashes.xlsx` and `Data Dictionary.xlsx`) are committed in `data/raw/`. The remaining 4 supporting files stay ignored until their source-page licences are verified — copy them into `data/raw/` by hand before running the pipeline (see [`DATA_SOURCES.md`](DATA_SOURCES.md)). All `data/processed/` outputs (including `evaluations.csv`) are generated locally and stay ignored.

## Current Status (Phases 0–9 Complete)
- **Phase 0 (Setup):** FastAPI backend health check and React + TypeScript + Vite + Tailwind CSS shell (`vitest` pinned to `5.1.2`, `0` `npm audit` vulnerabilities).
- **Phase 1 (Data Audit):** `6 / 8` Section 7 files audited in `data/raw/` (`indian_roads_dataset.csv` skipped; `accident_prediction_india.csv` excluded). Reports: `reports/phase1_audit.{md,json}`.
- **Phase 2 (Cleaning & Quality Report):** Cleaned Parquet tables in `data/processed/` without editing `data/raw/` (SHA-256 verified). Flags 2021 crashes, 11 possible duplicate groups, 2 inverted `Article Date < Crash Date` rows (`s_no=1554, 1578`), and 4 same-day/location differing-`killed` candidates (`s_no=1604, 1605, 1883, 1884`); normalizes `'WIth Parked Vehicle'` → `'With Parked Vehicle'` (`orig_crash_type` kept); derives month/weekday from `Crash Date`; preserves honest gaps in `Road_Accidents_India.xls`; and standardizes `D&N Haveli` and `Delhi Ut` in `only_road_accidents_data_month2.csv`. Note: 2001–2014 totals in `data3`/`month2` are systematically 7.87%–20.19% below `Road_Accidents_India.xls` (unexplained from repository evidence; kept strictly separate). Reports: `reports/phase2_quality_report.{md,json}`.
- **Phase 3 (Spatial Integration):** Official-outline Survey of India state/UT boundaries (separate `Ladakh` and `Jammu and Kashmir`; merged `Dadra and Nagar Haveli and Daman and Diu`; pinned commit `90b700cf2459be79b66f677a6e2c8dd2eff17c30`, `2022-09-08`). Storage in `EPSG:4326`, metric distances/areas in `EPSG:7755`. Flags 21 points strictly outside their stated state polygon (`17` assigned to a different state polygon without overwriting `state`/`orig_state`, plus `4` coastal/bridge `nearest_fallback` points), `1` overlapping-polygon enclave (`s_no=213`, `Yanam-Yedurlanka Bridge`), and possible duplicate groups with large coordinate separation (> 25 km) (`grp 3` `Kotmi` 150.17 km, `grp 7` `Malad` 210.92 km). OSM road matching skipped. Reports: `reports/phase3_spatial_report.{md,json}`.
- **Phase 4 (Analysis — CO2 & CO3):** Distributions, Chi-square/Cramér's V and Kruskal-Wallis/Mann-Whitney associations with effect sizes (`ε²`, `rank_biserial_r`; `p < 0.001` formatting, noting small `road_type` effect `V = 0.0928` and non-significant `day_type` `p = 0.075`, million-plus reporting-bias note, associations never causes), proxy-location flags (`29` core keywords kept, plus `7` secondary `Thana`/`PS`/`Chowki` review candidates), non-uniform national trends (`1970, 1980, 1990, 1994–2017`), 2001–2014 time-of-day and monthly STL decomposition, combined 2016–2019 choropleth GeoJSON (old J&K incl. Ladakh combined; DNH+DD combined using counts only), and DBSCAN city-level clusters of reported fatal crashes in `EPSG:7755` (`25 km` post-hoc observed-gap threshold; `A: 2,898`, `B: 2,892`, and `C: 2,881` all yield `27` clusters; compares with/without proxy locations). Reports: `reports/phase4_analysis_report.{md,json}`.
- **Phase 5 (Backend API):** Read-only DuckDB + FastAPI REST API under `/api` with thread-safe cursors, parameter validation, clear error responses, and CSV export.
- **Phase 6 (Frontend Shell & Overview):** Theme switcher (Light / Dark / System), URL-synced global filters, Overview KPIs & core charts, source/years/record-count labels, and DuckDB concurrency regression test.
- **Phase 7 (Analytical Pages):** Time (separate 1970–2017 national series & 2001–2014 state/monthly series), Map (Points, City-level clusters of reported fatal crashes, 2016–2019 Choropleth), Conditions, Explore, and Data and Methods pages.
- **Phase 8 (Evaluation Lab — CO4):** Data-verified fair paired tasks (`pipeline/eval_pairs.py` → `data/processed/evaluation_pairs.json`, served via `GET /api/evaluation/pairs`). Every pair enforces different correct answers, `≥ 15%` 1st-to-2nd gap, and matched difficulty (`|gap_1 - gap_2| ≤ 5 pp`). Intro reveals no categories, states, or gap percentages; answers and gaps appear only in the final debrief. Uses anonymous IDs, alternating counterbalancing, deferred feedback, and local export via `GET /api/evaluation/export`. **No real user-study participants have been tested yet; `data/processed/evaluations.csv` contains no synthetic/test rows.**
- **Phase 9 (Final Polish & Verification):** Vite vendor chunk splitting (`plotly`, `maplibre`), automated Playwright E2E test suite (`tests/e2e_playwright.py`), CO1–CO5 evidence table, and fresh-clone reproduction check.

## Required Raw Datasets (`data/raw/`)

### Already Included in This Repository
1. `News Crashes.xlsx` (primary fatal crash dataset, Times of India, 2021-12-30 to 2023-12-30; Mendeley Data V7, **CC BY 4.0**)
2. `Data Dictionary.xlsx` (variable descriptions for `News Crashes.xlsx`; Mendeley Data V7, **CC BY 4.0**)
3. `data/raw/morth_2025/*.csv` — 6 compact tables extracted from official MoRTH ***Road Accidents in India 2025*** (published 11 Dec 2026; verified totals, kept strictly separate; see [`DATA_SOURCES.md`](DATA_SOURCES.md))

### Must Be Added by Hand to `data/raw/`
These 4 supporting files are **not** committed because their exact source-page licences are missing or could not be verified directly (see [`DATA_SOURCES.md`](DATA_SOURCES.md)):
1. `RA2019_A2.csv` (state accidents and rates, 2016–2019)
2. `Road_Accidents_India.xls` (national totals: 1970, 1980, 1990, 1994–2017)
3. `only_road_accidents_data3.csv` (2001–2014 time-of-day bands)
4. `only_road_accidents_data_month2.csv` (2001–2014 monthly totals)

Do **not** add or use `indian_roads_dataset.csv` (skipped) or `accident_prediction_india.csv` (excluded).

## Quick Start on Windows

### Requirements
- **Git** (for cloning the repository)
- **Python 3.11+** (with *Add python.exe to PATH* checked during install)
- **Node.js LTS** (includes `npm`)

### Run
1. Clone this repository:
   ```bat
   git clone https://github.com/sanjaykumar3L/DHV-CAP.git
   ```
2. Copy the 4 manual supporting files listed above (`RA2019_A2.csv`, `Road_Accidents_India.xls`, `only_road_accidents_data3.csv`, `only_road_accidents_data_month2.csv`) into `DHV-CAP\data\raw\`. (`News Crashes.xlsx` and `Data Dictionary.xlsx` are already there.)
3. Double-click **`run.bat`** in the repo root.
   - On first run, it creates `.venv`, installs `requirements.txt`, checks that all 6 raw files exist, runs the full pipeline (`audit`, `clean`, `integrate`, `analyse`, `eval_pairs`), installs `frontend\node_modules`, starts the FastAPI backend on port `8000` in a separate window, and opens the React app in your browser via `npm run dev -- --open`.
   - On later runs, it skips setup and pipeline steps once `.venv\ready` and `data\processed\evaluation_pairs.json` exist.

## Folder Structure
```text
DHV-CAP/
  data/
    raw/            # 2 CC BY 4.0 files + morth_2025/ CSVs committed; add 4 supporting files manually
    processed/      # Generated Parquet, GeoJSON, analysis JSON, morth_2025.json, evaluation_pairs.json
  pipeline/
    audit.py              # Phase 1: audit data/raw/ against Section 7
    clean.py              # Phase 2: clean, flag, and write quality report
    integrate.py          # Phase 3: spatial join (EPSG:4326 storage, EPSG:7755 distances)
    analyse.py            # Phase 4: stats, STL, choropleth, DBSCAN sensitivity
    eval_pairs.py         # Phase 8: compute & verify fair Evaluation Lab pairs
    extract_morth_2025.py # Reproducible PDF -> CSV extractor for MoRTH 2025 (requires pdftotext)
    morth_2025.py         # Validates MoRTH 2025 CSVs & writes data/processed/morth_2025.json
  backend/          # FastAPI app (main.py, routers/, services/, schemas/)
  frontend/         # React + TypeScript + Vite + Tailwind CSS + Plotly + MapLibre
  tests/            # pytest suite (Phases 0-8 + MoRTH 2025) + e2e_playwright.py (Phase 9)
  reports/          # Markdown & JSON reports for Phases 1-4
  DATA_SOURCES.md   # Source links, licences, checksums, and credits
  run.bat           # Windows one-click launcher (CRLF)
  requirements.txt  # Pinned Python dependencies
```

## Setup & Run (Manual / macOS / Linux)

### 1. Clone, Python Environment & Pipeline
```bash
git clone https://github.com/sanjaykumar3L/DHV-CAP.git
cd DHV-CAP

python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Copy the 4 manual supporting files into data/raw/ first, then run:
python -m pipeline.audit       # Phase 1
python -m pipeline.clean       # Phase 2
python -m pipeline.integrate   # Phase 3 (caches official-outline boundaries)
python -m pipeline.analyse     # Phase 4
python -m pipeline.eval_pairs  # Phase 8 (writes data/processed/evaluation_pairs.json)
python -m pipeline.morth_2025  # Official MoRTH 2025 (writes data/processed/morth_2025.json)
```

### 2. Backend (FastAPI)
```bash
source .venv/bin/activate
uvicorn backend.main:app --reload --port 8000
```
Health check: `http://127.0.0.1:8000/api/health`  
Evaluation pairs: `http://127.0.0.1:8000/api/evaluation/pairs`

### 3. Frontend (React + Vite + Tailwind CSS)
In a second terminal:
```bash
cd frontend
npm install
npm run dev
```
Open: `http://localhost:5173` (Vite proxies `/api` requests to `http://127.0.0.1:8000`).

### 4. Tests & Build
```bash
# Backend + pipeline tests (from repo root, venv activated)
pytest -v

# Frontend build & unit tests
cd frontend
npm run build
npx vitest run
```

To run the optional Playwright end-to-end verification (with both servers running and `playwright` + Chromium installed):
```bash
python3 tests/e2e_playwright.py
```

## CO1–CO5 Evidence Mapping

| Course Outcome | Implementation & Verified Evidence | Artifacts / Paths |
| :--- | :--- | :--- |
| **CO1: Visualization Fundamentals** | Consistent accessible Light/Dark/System themes, colorblind-safe Okabe-Ito palettes, source/year/count labels on every chart, zero-baseline bar charts, explicit non-uniform time gaps (`1970, 1980, 1990, 1994–2017`), separate dataset views (never merged). | `frontend/src/pages/{Overview,Time,Conditions,Explore}Page.tsx`, `frontend/src/charts/PlotlyChart.tsx`, `frontend/src/components/ThemeSelect.tsx` |
| **CO2: Accident Severity & Spatial Distributions** | Fatality-band and crash-type distributions, interactive India point map, official 2016–2019 state choropleth (combined old J&K incl. Ladakh; DNH+DD combined by counts only, rates left null), and DBSCAN city-level clusters of reported fatal crashes in `EPSG:7755` (`27` clusters with and without proxy locations). | `pipeline/analyse.py`, `frontend/src/pages/MapPage.tsx`, `reports/phase4_analysis_report.md` |
| **CO3: Risk Pattern & Trend Analysis** | Chi-square / Cramér's V and Kruskal-Wallis / Mann-Whitney associations reported with `p < 0.001` formatting, million-plus city reporting-bias caveat, and association-not-causation framing; 2001–2014 monthly STL decomposition (`trend = 0.9347`, `seasonal = 0.7997`). | `pipeline/analyse.py`, `frontend/src/pages/{Time,Conditions}Page.tsx`, `reports/phase4_analysis_report.{md,json}` |
| **CO4: Perception-Aware Visual Evaluation** | Implemented counterbalanced 6-trial Evaluation Lab comparing Pie vs Bar, Rainbow vs Viridis, and Point vs Density Map. Pairs are computed from real data via `pipeline/eval_pairs.py`, served by `GET /api/evaluation/pairs`, and verified to have different answers, `≥ 15%` 1st-to-2nd gaps, and matched difficulty (`≤ 5 pp` diff). Intro hides categories, states, and gap %. **User-study status: Not yet run with real participants — no participant performance claims are made.** `data/processed/evaluations.csv` has no synthetic/test rows. | `pipeline/eval_pairs.py`, `backend/routers/analytics.py`, `frontend/src/pages/EvaluationLabPage.tsx`, `frontend/src/utils/evaluation.ts`, `tests/test_phase8_evaluation.py` |
| **CO5: Advanced Geospatial Data Wrangling** | Audited `6 / 8` Section 7 files, SHA-256 preserved `data/raw/`, flagged 2021 crashes, 11 duplicate groups, and 29 proxy locations (`hospital`, `medical college`, `AIIMS`, `police station`), standardized state names (`D&N Haveli`, `Delhi Ut`), derived month/weekday from `Crash Date`, integrated official-outline India boundaries (separate Ladakh) in `EPSG:4326`/`EPSG:7755`, and flagged 17 spatial state mismatches without overwriting `state`. | `pipeline/{audit,clean,integrate}.py`, `reports/phase{1,2,3}_*.{md,json}`, `frontend/src/pages/DataMethodsPage.tsx` |

### Note on Evaluation Lab Fairness Caveat
In the `Rainbow vs Viridis` heatmap pair, the `Hit From Back` row has a unique 1st place (`Wednesday`: `68`) that sits `16.18%` ahead of a tied 2nd place (`Saturday`: `57` and `Sunday`: `57`). Both the unique winner rule and the `≥ 15%` gap rule hold.

## Rules Followed
1. Work one phase at a time; stop after each for review.
2. Never invent data, column names, or coordinates.
3. Missing parameters are reported as **not available**.
4. Never merge rows from different datasets into a single trend.
5. Describe associations, never causes.
6. Never modify `data/raw/`; keep code simple and student-explainable.
7. Never write synthetic or test rows to `data/processed/evaluations.csv`.
