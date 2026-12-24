# India Road Safety Analytics System

**Subject:** Data Handling and Visualization (DHV) Capstone  
**Scope:** India, historical data only (no live tracking, no login, no cloud database).

## Current Status
- **Phase 0 (Setup):** Complete — FastAPI backend health check and React + TypeScript + Vite + Tailwind CSS frontend shell (`vitest` pinned to `5.1.2`, `0` `npm audit` vulnerabilities).
- **Phase 1 (Data Audit):** Complete — `6 / 8` Section 7 files extracted into `data/raw/` and audited (`indian_roads_dataset.csv` skipped; `accident_prediction_india.csv` excluded). Reports: `reports/phase1_audit.{md,json}`.
- **Phase 2 (Cleaning & Quality Report):** Complete — Cleaned Parquet tables written to `data/processed/` without touching `data/raw/` (SHA-256 verified). Flags 2021 crashes and 11 possible duplicate groups, derives month/weekday from `Crash Date`, preserves honest gaps in `Road_Accidents_India.xls`, and standardizes `D&N Haveli` and `Delhi Ut` in `only_road_accidents_data_month2.csv`. Reports: `reports/phase2_quality_report.{md,json}`.
- **Phase 3 (Spatial Integration):** Complete — Official-outline Survey of India state/UT boundaries (separate `Ladakh` and `Jammu and Kashmir`, merged `Dadra and Nagar Haveli and Daman and Diu`; pinned commit `90b700cf`, `2022-09-08`). Storage in `EPSG:4326`, metric distances/areas in `EPSG:7755`. Flags all 17 state mismatches without overwriting `state` or `orig_state`. OSM road matching skipped. Reports: `reports/phase3_spatial_report.{md,json}`.
- **Phase 4 (Analysis — CO2 & CO3):** Complete — Precomputed distributions, Chi-square/Cramér's V and Kruskal-Wallis/Mann-Whitney associations (`p < 0.001` formatting, million-plus cities vs all other places reporting-bias note, associations never causes), proxy-location flagging (`hospital`, `medical college`, `AIIMS`, `police station` — kept, not deleted), non-uniform national trend series (`1970, 1980, 1990, 1994–2017`), 2001–2014 time-of-day bands and monthly STL decomposition, combined 2016–2019 choropleth GeoJSON (old J&K incl. Ladakh combined; DNH+DD combined using counts only), and DBSCAN city-level clusters of reported fatal crashes in `EPSG:7755` (excludes 6 non-Ladakh mismatches > 25 km, keeps 2 J&K→Ladakh boundary-change rows, compares with/without proxy locations). Reports: `reports/phase4_analysis_report.{md,json}`.

> **Note:** Raw datasets and generated `data/processed/` files are excluded from git via `.gitignore`. Copy the Section 7 files into `data/raw/` and run the pipeline scripts below to reproduce all outputs.

## Folder Structure
```text
DHV-CAP/
  data/
    raw/            # Raw Section 7 files (never modified)
    processed/      # Cleaned Parquet/GeoParquet, GeoJSON, and precomputed analysis JSON
  pipeline/
    audit.py        # Phase 1: audit data/raw/ against Section 7
    clean.py        # Phase 2: clean, flag, and write quality report
    integrate.py    # Phase 3: spatial join (EPSG:4326 storage, EPSG:7755 distances)
    analyse.py      # Phase 4: stats, STL, choropleth, DBSCAN sensitivity
  backend/          # FastAPI app (main.py, routers/, services/, schemas/)
  frontend/src/     # React + TypeScript + Vite + Tailwind CSS shell
  tests/            # pytest verification suite (Phases 0-4)
  reports/          # Markdown & JSON reports for Phases 1-4
  requirements.txt  # Pinned Python dependencies
```

## Setup & Run (Local)

### 1. Python Environment & Pipeline
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

python -m pipeline.audit      # Phase 1
python -m pipeline.clean      # Phase 2
python -m pipeline.integrate  # Phase 3 (caches boundaries under data/processed/boundaries/)
python -m pipeline.analyse    # Phase 4
```

### 2. Backend (FastAPI)
```bash
source .venv/bin/activate
uvicorn backend.main:app --reload --port 8000
```
Health check: `http://127.0.0.1:8000/api/health`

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
source .venv/bin/activate
pytest -v

cd frontend
npm run build
npx vitest run --passWithNoTests
```

## Rules Followed
1. Work one phase at a time; stop after each for review.
2. Never invent data, column names, or coordinates.
3. Missing parameters are reported as **not available**.
4. Never merge rows from different datasets into a single trend.
5. Describe associations, never causes.
6. Never modify `data/raw/`; keep code simple and student-explainable.
